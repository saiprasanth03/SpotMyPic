import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type { StorageUsageSummary } from '@spotmypic/shared-types';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { MediaUsageRecordModel } from '../../models/mediaUsageRecord.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import { UploadSessionModel } from '../../models/uploadSession.model.js';
import { AppError } from '../../utils/errors.js';

export class StorageQuotaService {
  /**
   * Computes conservative integer byte reservation (upload payload + max ~15% derivative headroom).
   */
  calculateReservationBytes(
    declaredSizeBytes: number,
    mediaType: 'photo' | 'video'
  ): number {
    const derivativeReserve =
      mediaType === 'photo'
        ? Math.min(4 * 1024 * 1024, Math.max(128 * 1024, Math.ceil(declaredSizeBytes * 0.15)))
        : 512 * 1024;
    return declaredSizeBytes + derivativeReserve;
  }

  async reconcileExpiredReservations(studioId?: string): Promise<number> {
    const filter: Record<string, unknown> = {
      status: mongoose.trusted({ $in: ['initialized', 'uploading'] }),
      expiresAt: mongoose.trusted({ $lte: new Date() }),
    };
    if (studioId) filter.studioId = studioId;

    const expired = await UploadSessionModel.find(filter).limit(100);
    let reclaimedCount = 0;

    for (const sess of expired) {
      const updated = await UploadSessionModel.findOneAndUpdate(
        {
          _id: sess._id,
          status: mongoose.trusted({ $in: ['initialized', 'uploading'] }),
        },
        { $set: { status: 'expired' } },
        { new: true }
      );
      if (updated && updated.reservedStorageBytes > 0) {
        await this.releaseReservation({
          studioId: String(updated.studioId),
          eventId: String(updated.eventId),
          mediaId: String(updated.mediaId),
          bytes: updated.reservedStorageBytes,
          idempotencyReference: `expire-${String(updated._id)}`,
        });
        reclaimedCount++;
      }
    }

    return reclaimedCount;
  }

  async reserveUploadBytes(params: {
    studioId: string;
    eventId: string;
    mediaId: string;
    reserveBytes: number;
    idempotencyReference: string;
  }): Promise<void> {
    await this.reconcileExpiredReservations(params.studioId);

    const reserved = await StudioQuotaModel.findOneAndUpdate(
      {
        studioId: params.studioId,
        $expr: mongoose.trusted({
          $lte: [
            { $add: ['$usedStorageBytes', '$reservedStorageBytes', params.reserveBytes] },
            '$maxStorageBytes',
          ],
        }),
      },
      { $inc: { reservedStorageBytes: params.reserveBytes } },
      { new: true }
    );

    if (!reserved) {
      throw new AppError(
        403,
        'STORAGE_QUOTA_EXCEEDED',
        'Studio storage quota exceeded. Delete platform copies or request a quota increase from Platform Admin.'
      );
    }

    try {
      await MediaUsageRecordModel.create({
        studioId: params.studioId,
        eventId: params.eventId,
        mediaId: params.mediaId,
        operationType: 'upload_reserve',
        reservedBytesDelta: params.reserveBytes,
        actualStoredBytesDelta: 0,
        idempotencyReference: params.idempotencyReference,
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code !== 11000) {
        throw err;
      }
    }
  }

  async settleUploadBytes(params: {
    studioId: string;
    eventId: string;
    mediaId: string;
    reservedBytesToRelease: number;
    actualBytesAdded: number;
    bucketField: 'sourceCopyBytes' | 'previewBytes' | 'videoBytes';
    idempotencyReference: string;
  }): Promise<void> {
    const existingLedger = await MediaUsageRecordModel.findOne({
      idempotencyReference: params.idempotencyReference,
    }).lean();
    if (existingLedger) {
      return;
    }

    const incFields: Record<string, number> = {
      usedStorageBytes: params.actualBytesAdded,
      reservedStorageBytes: -Math.max(0, params.reservedBytesToRelease),
      [params.bucketField]: params.actualBytesAdded,
    };

    await StudioQuotaModel.updateOne(
      { studioId: params.studioId },
      { $inc: incFields }
    );
    await StudioQuotaModel.updateOne(
      { studioId: params.studioId, reservedStorageBytes: mongoose.trusted({ $lt: 0 }) },
      { $set: { reservedStorageBytes: 0 } }
    );

    try {
      await MediaUsageRecordModel.create({
        studioId: params.studioId,
        eventId: params.eventId,
        mediaId: params.mediaId,
        operationType: 'upload_settle',
        reservedBytesDelta: -params.reservedBytesToRelease,
        actualStoredBytesDelta: params.actualBytesAdded,
        idempotencyReference: params.idempotencyReference,
      });
    } catch {
      // Idempotency safety
    }
  }

  async commitDerivativeBytes(params: {
    studioId: string;
    eventId: string;
    mediaId: string;
    thumbnailBytes: number;
    previewBytes: number;
    idempotencyReference: string;
  }): Promise<void> {
    const totalAdded = params.thumbnailBytes + params.previewBytes;
    if (totalAdded <= 0) return;

    const existing = await MediaUsageRecordModel.findOne({
      idempotencyReference: params.idempotencyReference,
    }).lean();
    if (existing) return;

    await StudioQuotaModel.updateOne(
      { studioId: params.studioId },
      {
        $inc: {
          usedStorageBytes: totalAdded,
          thumbnailBytes: params.thumbnailBytes,
          previewBytes: params.previewBytes,
        },
      }
    );

    try {
      await MediaUsageRecordModel.create({
        studioId: params.studioId,
        eventId: params.eventId,
        mediaId: params.mediaId,
        operationType: 'derivatives_commit',
        reservedBytesDelta: 0,
        actualStoredBytesDelta: totalAdded,
        idempotencyReference: params.idempotencyReference,
      });
    } catch {
      // Idempotent duplicate protection
    }
  }

  async releaseReservation(params: {
    studioId: string;
    eventId: string;
    mediaId: string;
    bytes: number;
    idempotencyReference: string;
  }): Promise<void> {
    if (params.bytes <= 0) return;
    const existing = await MediaUsageRecordModel.findOne({
      idempotencyReference: params.idempotencyReference,
    }).lean();
    if (existing) return;

    await StudioQuotaModel.updateOne(
      { studioId: params.studioId },
      { $inc: { reservedStorageBytes: -params.bytes } }
    );
    await StudioQuotaModel.updateOne(
      { studioId: params.studioId, reservedStorageBytes: mongoose.trusted({ $lt: 0 }) },
      { $set: { reservedStorageBytes: 0 } }
    );

    try {
      await MediaUsageRecordModel.create({
        studioId: params.studioId,
        eventId: params.eventId,
        mediaId: params.mediaId,
        operationType: 'upload_release',
        reservedBytesDelta: -params.bytes,
        actualStoredBytesDelta: 0,
        idempotencyReference: params.idempotencyReference,
      });
    } catch {
      // Idempotent guard
    }
  }

  async releaseDeletedMediaBytes(params: {
    studioId: string;
    eventId: string;
    mediaId: string;
    sourceCopyBytes: number;
    previewBytes: number;
    thumbnailBytes: number;
    videoBytes: number;
    totalFreedBytes: number;
    idempotencyReference?: string;
  }): Promise<void> {
    if (params.totalFreedBytes <= 0) return;
    const idemp =
      params.idempotencyReference ||
      `del-${params.mediaId}-${crypto.randomUUID().slice(0, 8)}`;

    await StudioQuotaModel.updateOne(
      { studioId: params.studioId },
      {
        $inc: {
          usedStorageBytes: -params.totalFreedBytes,
          sourceCopyBytes: -params.sourceCopyBytes,
          previewBytes: -params.previewBytes,
          thumbnailBytes: -params.thumbnailBytes,
          videoBytes: -params.videoBytes,
        },
      }
    );

    // Prevent negative counters on edge rounding/reconciliation
    await StudioQuotaModel.updateOne(
      { studioId: params.studioId, usedStorageBytes: mongoose.trusted({ $lt: 0 }) },
      { $set: { usedStorageBytes: 0 } }
    );

    await MediaUsageRecordModel.create({
      studioId: params.studioId,
      eventId: params.eventId,
      mediaId: params.mediaId,
      operationType: 'media_delete',
      reservedBytesDelta: 0,
      actualStoredBytesDelta: -params.totalFreedBytes,
      idempotencyReference: idemp,
    }).catch(() => {});
  }

  async getStudioStorageUsage(
    studioId: string,
    storageProvider: IStorageProvider
  ): Promise<StorageUsageSummary> {
    await this.reconcileExpiredReservations(studioId);
    const quota = await StudioQuotaModel.findOne({ studioId }).lean();
    const maxStorageBytes = quota?.maxStorageBytes ?? 10 * 1024 * 1024 * 1024;
    const usedStorageBytes = Math.max(0, quota?.usedStorageBytes ?? 0);
    const reservedStorageBytes = Math.max(0, quota?.reservedStorageBytes ?? 0);

    return {
      storageProvider: storageProvider.name,
      maxStorageBytes,
      usedStorageBytes,
      reservedStorageBytes,
      availableStorageBytes: Math.max(0, maxStorageBytes - usedStorageBytes - reservedStorageBytes),
      sourceCopyBytes: Math.max(0, quota?.sourceCopyBytes ?? 0),
      previewBytes: Math.max(0, quota?.previewBytes ?? 0),
      thumbnailBytes: Math.max(0, quota?.thumbnailBytes ?? 0),
      videoBytes: Math.max(0, quota?.videoBytes ?? 0),
      processingTempBytes: Math.max(0, quota?.processingTempBytes ?? 0),
    };
  }
}
