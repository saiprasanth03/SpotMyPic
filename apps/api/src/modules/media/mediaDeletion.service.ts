import mongoose from 'mongoose';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { AuthenticatedActor } from '@spotmypic/shared-types';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { MediaModel } from '../../models/media.model.js';
import { MediaVariantModel } from '../../models/mediaVariant.model.js';
import { ProcessingJobModel } from '../../models/processingJob.model.js';
import { recordAudit } from '../../utils/audit.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { EventAccessPolicyService } from '../events/eventAccess.service.js';
import { StorageQuotaService } from './storageQuota.service.js';

export class MediaDeletionService {
  private readonly accessPolicy = new EventAccessPolicyService();
  private readonly quotaService = new StorageQuotaService();
  private readonly storage: IStorageProvider;

  constructor(storage: IStorageProvider) {
    this.storage = storage;
  }

  /**
   * Deletes ONLY platform-owned cloud/local media copies and variants.
   * Never issues commands against photographer source folders or external backups.
   */
  async deletePlatformMediaCopy(
    actor: AuthenticatedActor,
    eventId: string,
    mediaId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ deleted: boolean; freedBytes: number; partialFailures: number }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.MEDIA_DELETE_COPY,
      { requestId, ipAddress, auditAction: 'media.delete.copy' }
    );
    const studioId = actor.studioId!;

    if (!mongoose.isValidObjectId(mediaId)) {
      throw new NotFoundError('Media record not found', 'MEDIA_NOT_FOUND');
    }

    const media = await MediaModel.findOne({
      _id: mediaId,
      studioId,
      eventId: event._id,
      deletedAt: mongoose.trusted({ $exists: false }),
    });
    if (!media) {
      throw new NotFoundError('Media record not found', 'MEDIA_NOT_FOUND');
    }

    if (media.subEventId && actor.requiresEventAssignment) {
      await this.accessPolicy.assertCanAccessEvent(
        actor,
        eventId,
        STUDIO_PERMISSIONS.MEDIA_DELETE_COPY,
        {
          subEventId: String(media.subEventId),
          requestId,
          ipAddress,
          auditAction: 'media.delete.copy',
        }
      );
    }

    const expectedPrefix = `studios/${studioId}/events/${String(event._id)}/`;
    const variants = await MediaVariantModel.find({
      studioId,
      eventId: event._id,
      mediaId: media._id,
      status: mongoose.trusted({ $ne: 'deleted' }),
    });

    // Verify all keys strictly belong to this tenant/event platform directory before marking pending deletion
    for (const v of variants) {
      if (!v.storageObjectKey.startsWith(expectedPrefix)) {
        throw new ForbiddenError(
          'Storage object ownership mismatch rejected',
          'STORAGE_OWNERSHIP_VIOLATION'
        );
      }
      if (v.storageProvider !== this.storage.name) {
        throw new ConflictError(
          `Cannot delete object managed by provider "${v.storageProvider}" from "${this.storage.name}" runtime`,
          'STORAGE_PROVIDER_MISMATCH'
        );
      }
    }

    await MediaVariantModel.updateMany(
      { _id: mongoose.trusted({ $in: variants.map((v) => v._id) }) },
      { $set: { status: 'pending_deletion' } }
    );

    let freedBytes = 0;
    let sourceCopyBytes = 0;
    let previewBytes = 0;
    let thumbnailBytes = 0;
    let videoBytes = 0;
    let partialFailures = 0;

    for (const variant of variants) {
      try {
        await this.storage.deleteObject(variant.storageObjectKey);
        variant.status = 'deleted';
        variant.deletedAt = new Date();
        await variant.save();

        freedBytes += variant.fileSizeBytes;
        if (variant.variantType === 'thumbnail' || variant.variantType === 'video_poster') {
          thumbnailBytes += variant.fileSizeBytes;
        } else if (variant.variantType === 'optimized_preview') {
          previewBytes += variant.fileSizeBytes;
        } else if (media.mediaType === 'video' && variant.variantType === 'source_copy') {
          videoBytes += variant.fileSizeBytes;
        } else {
          sourceCopyBytes += variant.fileSizeBytes;
        }
      } catch {
        partialFailures++;
      }
    }

    // Cancel any queued jobs for this media
    await ProcessingJobModel.updateMany(
      {
        studioId,
        mediaId: media._id,
        status: mongoose.trusted({ $in: ['queued', 'leased'] }),
      },
      { $set: { status: 'cancelled' } }
    );

    // Only mark parent media completely deleted once no non-deleted variants remain
    if (partialFailures === 0) {
      media.deletedAt = new Date();
      media.publicationStatus = 'unpublished';
      await media.save();
    }

    // Release storage quota strictly AFTER confirming physical object deletion
    if (freedBytes > 0) {
      await this.quotaService.releaseDeletedMediaBytes({
        studioId,
        eventId: String(event._id),
        mediaId: String(media._id),
        sourceCopyBytes,
        previewBytes,
        thumbnailBytes,
        videoBytes,
        totalFreedBytes: freedBytes,
      });
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'media.delete.copy',
      resourceType: 'media',
      resourceId: String(media._id),
      outcome: partialFailures > 0 ? 'error' : 'success',
      requestId,
      ipAddress,
      metadata: {
        eventId: String(event._id),
        variantsDeleted: variants.length - partialFailures,
        partialFailures,
        freedBytes,
      },
    });

    if (partialFailures > 0) {
      throw new ConflictError(
        `Partially deleted media copies (${partialFailures} failed); retry deletion to finish releasing storage.`,
        'PARTIAL_DELETION_RETRY_REQUIRED'
      );
    }

    return { deleted: true, freedBytes, partialFailures };
  }
}
