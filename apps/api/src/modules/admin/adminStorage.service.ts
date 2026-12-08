import mongoose from 'mongoose';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import type { AdminStorageStudioRow, AdminStorageSummary } from '@spotmypic/shared-types';
import type { AdminStorageQuery } from '@spotmypic/validation';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { MediaModel } from '../../models/media.model.js';
import { ProcessingJobModel } from '../../models/processingJob.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import { UploadSessionModel } from '../../models/uploadSession.model.js';
import { detectVideoBinaries } from '../media/videoProcessor.service.js';

export class AdminStorageService {
  private readonly env: ApiEnvConfig;
  private readonly storage: IStorageProvider;

  constructor(env: ApiEnvConfig, storage: IStorageProvider) {
    this.env = env;
    this.storage = storage;
  }

  async getSummary(): Promise<AdminStorageSummary> {
    const [
      quotaSums,
      totalMediaCount,
      totalFailedUploads,
      queuedProcessingJobs,
      failedProcessingJobs,
      storageHealth,
      bins,
    ] = await Promise.all([
      StudioQuotaModel.aggregate<{
        used: number;
        reserved: number;
      }>([
        {
          $group: {
            _id: null,
            used: { $sum: '$usedStorageBytes' },
            reserved: { $sum: '$reservedStorageBytes' },
          },
        },
      ]),
      MediaModel.countDocuments({
        deletedAt: mongoose.trusted({ $exists: false }),
        uploadStatus: mongoose.trusted({ $ne: 'cancelled' }),
      }),
      UploadSessionModel.countDocuments({ status: 'failed' }),
      ProcessingJobModel.countDocuments({
        status: mongoose.trusted({ $in: ['queued', 'leased'] }),
      }),
      ProcessingJobModel.countDocuments({
        status: mongoose.trusted({ $in: ['failed', 'dead_letter'] }),
      }),
      this.storage.healthCheck(),
      detectVideoBinaries(this.env),
    ]);

    return {
      storageProvider: this.storage.name,
      localRootConfigured: storageHealth.healthy && this.storage.name === 'local',
      s3Configured: Boolean(this.env.AWS_S3_BUCKET),
      sqsConfigured: Boolean(this.env.AWS_SQS_QUEUE_URL),
      ffprobeAvailable: bins.ffprobeAvailable,
      totalUsedBytes: quotaSums[0]?.used ?? 0,
      totalReservedBytes: quotaSums[0]?.reserved ?? 0,
      totalMediaCount,
      totalFailedUploads,
      queuedProcessingJobs,
      failedProcessingJobs,
      cloudExpenditureInr: 0, // Zero billable cloud services active in Phase 5 local dev
    };
  }

  async listStudiosStorage(query: AdminStorageQuery): Promise<{
    items: AdminStorageStudioRow[];
    total: number;
    page: number;
    limit: number;
  }> {
    const filter: Record<string, unknown> = {};
    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = mongoose.trusted([{ name: regex }, { slug: regex }]);
    }

    const skip = (query.page - 1) * query.limit;
    const [studios, total] = await Promise.all([
      StudioModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
      StudioModel.countDocuments(filter),
    ]);

    if (studios.length === 0) {
      return { items: [], total, page: query.page, limit: query.limit };
    }

    const studioIds = studios.map((s) => s._id);
    const [quotas, mediaCounts, failedUploads, jobCounts] = await Promise.all([
      StudioQuotaModel.find({ studioId: mongoose.trusted({ $in: studioIds }) }).lean(),
      MediaModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        {
          $match: {
            studioId: { $in: studioIds },
            deletedAt: { $exists: false },
            uploadStatus: { $ne: 'cancelled' },
          },
        },
        { $group: { _id: '$studioId', count: { $sum: 1 } } },
      ]),
      UploadSessionModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { studioId: { $in: studioIds }, status: 'failed' } },
        { $group: { _id: '$studioId', count: { $sum: 1 } } },
      ]),
      ProcessingJobModel.aggregate<{
        _id: { studioId: mongoose.Types.ObjectId; status: string };
        count: number;
      }>([
        { $match: { studioId: { $in: studioIds } } },
        { $group: { _id: { studioId: '$studioId', status: '$status' }, count: { $sum: 1 } } },
      ]),
    ]);

    const quotaMap = new Map(quotas.map((q) => [String(q.studioId), q]));
    const mediaMap = new Map(mediaCounts.map((c) => [String(c._id), c.count]));
    const failMap = new Map(failedUploads.map((c) => [String(c._id), c.count]));

    const queuedMap = new Map<string, number>();
    const failedJobMap = new Map<string, number>();
    for (const row of jobCounts) {
      const sid = String(row._id.studioId);
      if (['queued', 'leased'].includes(row._id.status)) {
        queuedMap.set(sid, (queuedMap.get(sid) ?? 0) + row.count);
      } else if (['failed', 'dead_letter'].includes(row._id.status)) {
        failedJobMap.set(sid, (failedJobMap.get(sid) ?? 0) + row.count);
      }
    }

    const items: AdminStorageStudioRow[] = studios.map((s) => {
      const sid = String(s._id);
      const q = quotaMap.get(sid);
      const maxStorageBytes = q?.maxStorageBytes ?? 10 * 1024 * 1024 * 1024;
      const usedStorageBytes = Math.max(0, q?.usedStorageBytes ?? 0);
      const reservedStorageBytes = Math.max(0, q?.reservedStorageBytes ?? 0);
      return {
        studioId: sid,
        studioName: s.name,
        studioSlug: s.slug,
        studioStatus: s.status,
        maxStorageBytes,
        usedStorageBytes,
        reservedStorageBytes,
        availableStorageBytes: Math.max(0, maxStorageBytes - usedStorageBytes - reservedStorageBytes),
        mediaCount: mediaMap.get(sid) ?? 0,
        failedUploadSessions: failMap.get(sid) ?? 0,
        queuedJobs: queuedMap.get(sid) ?? 0,
        failedJobs: failedJobMap.get(sid) ?? 0,
      };
    });

    return { items, total, page: query.page, limit: query.limit };
  }
}
