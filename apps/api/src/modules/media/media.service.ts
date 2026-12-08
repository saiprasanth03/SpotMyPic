import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type {
  AuthenticatedActor,
  BulkMediaActionResult,
  EventMediaSummary,
  MediaAccessGrantDto,
  MediaItemSummary,
  MediaVariantSummary,
} from '@spotmypic/shared-types';
import type {
  BulkMediaActionInput,
  ListEventMediaQuery,
  MediaAccessRequestInput,
  UpdateMediaMetadataInput,
} from '@spotmypic/validation';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { MediaModel, type MediaDocument } from '../../models/media.model.js';
import { MediaVariantModel, type MediaVariantDocument } from '../../models/mediaVariant.model.js';
import { ProcessingJobModel } from '../../models/processingJob.model.js';
import { SubEventModel } from '../../models/subEvent.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAudit } from '../../utils/audit.js';
import { AppError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { EventAccessPolicyService } from '../events/eventAccess.service.js';
import { MediaDeletionService } from './mediaDeletion.service.js';
import { sanitizeOriginalFilename } from './mediaValidation.service.js';
import { StorageQuotaService } from './storageQuota.service.js';

export function toMediaVariantSummary(v: MediaVariantDocument): MediaVariantSummary {
  return {
    id: String(v._id),
    mediaId: String(v.mediaId),
    variantType: v.variantType,
    storageProvider: v.storageProvider,
    mimeType: v.mimeType,
    fileSizeBytes: v.fileSizeBytes,
    width: v.width,
    height: v.height,
    durationSec: v.durationSec,
    checksumSha256: v.checksumSha256,
    posterSource: v.posterSource,
    status: v.status,
    expiresAt: v.expiresAt.toISOString(),
    deletedAt: v.deletedAt?.toISOString(),
    createdAt: v.createdAt.toISOString(),
  };
}

export class MediaService {
  private readonly env: ApiEnvConfig;
  private readonly storage: IStorageProvider;
  private readonly accessPolicy = new EventAccessPolicyService();
  private readonly quotaService = new StorageQuotaService();
  private readonly deletionService: MediaDeletionService;

  constructor(env: ApiEnvConfig, storage: IStorageProvider) {
    this.env = env;
    this.storage = storage;
    this.deletionService = new MediaDeletionService(storage);
  }

  private async hydrateMediaItems(
    studioId: string,
    docs: MediaDocument[]
  ): Promise<MediaItemSummary[]> {
    if (docs.length === 0) return [];

    const mediaIds = docs.map((d) => d._id);
    const subIds = [
      ...new Set(docs.map((d) => (d.subEventId ? String(d.subEventId) : null)).filter(Boolean)),
    ] as string[];
    const userIds = [...new Set(docs.map((d) => String(d.uploadedByUserId)))];

    const [variants, subs, users] = await Promise.all([
      MediaVariantModel.find({
        studioId,
        mediaId: mongoose.trusted({ $in: mediaIds }),
        status: mongoose.trusted({ $ne: 'deleted' }),
      }),
      subIds.length === 0
        ? []
        : SubEventModel.find({ studioId, _id: mongoose.trusted({ $in: subIds }) })
            .select('_id title')
            .lean(),
      UserModel.find({ _id: mongoose.trusted({ $in: userIds }) })
        .select('_id name')
        .lean(),
    ]);

    const subMap = new Map(subs.map((s) => [String(s._id), s.title]));
    const userMap = new Map(users.map((u) => [String(u._id), u.name]));
    const variantsByMedia = new Map<string, MediaVariantDocument[]>();
    for (const v of variants) {
      const k = String(v.mediaId);
      const list = variantsByMedia.get(k) ?? [];
      list.push(v);
      variantsByMedia.set(k, list);
    }

    const now = new Date();
    const items: MediaItemSummary[] = [];
    for (const doc of docs) {
      const mVars = variantsByMedia.get(String(doc._id)) ?? [];
      const isExpired = doc.expiresAt <= now;

      let thumbnailAccessUrl: string | undefined;
      let previewAccessUrl: string | undefined;

      if (!isExpired) {
        const thumbVar =
          mVars.find((v) => v.variantType === 'thumbnail' && v.status === 'ready') ??
          mVars.find((v) => v.variantType === 'video_poster' && v.status === 'ready');
        const previewVar =
          mVars.find((v) => v.variantType === 'optimized_preview' && v.status === 'ready') ??
          mVars.find((v) => v.variantType === 'video_poster' && v.status === 'ready');

        if (thumbVar && thumbVar.expiresAt > now) {
          thumbnailAccessUrl = await this.storage.createViewUrl({
            key: thumbVar.storageObjectKey,
            mediaId: String(doc._id),
            studioId,
            variantType: thumbVar.variantType,
            filename: doc.originalFilename,
            contentType: thumbVar.mimeType,
            expiresInSeconds: this.env.MEDIA_URL_TTL_SECONDS,
          });
        }
        if (previewVar && previewVar.expiresAt > now) {
          previewAccessUrl = await this.storage.createViewUrl({
            key: previewVar.storageObjectKey,
            mediaId: String(doc._id),
            studioId,
            variantType: previewVar.variantType,
            filename: doc.originalFilename,
            contentType: previewVar.mimeType,
            expiresInSeconds: this.env.MEDIA_URL_TTL_SECONDS,
          });
        }
      }

      items.push({
        id: String(doc._id),
        studioId: String(doc.studioId),
        eventId: String(doc.eventId),
        subEventId: doc.subEventId ? String(doc.subEventId) : undefined,
        subEventTitle: doc.subEventId ? subMap.get(String(doc.subEventId)) : undefined,
        uploadedByMembershipId: String(doc.uploadedByMembershipId),
        uploadedByName: userMap.get(String(doc.uploadedByUserId)),
        deviceId: doc.deviceId,
        uploadSource: doc.uploadSource,
        mediaType: doc.mediaType,
        originalFilename: doc.originalFilename,
        detectedMimeType: doc.detectedMimeType,
        fileExtension: doc.fileExtension,
        fileSizeBytes: doc.fileSizeBytes,
        sha256Checksum: doc.sha256Checksum,
        capturedAt: doc.capturedAt?.toISOString(),
        uploadedAt: doc.uploadedAt?.toISOString(),
        width: doc.width,
        height: doc.height,
        durationSec: doc.durationSec,
        frameRate: doc.frameRate,
        videoCodec: doc.videoCodec,
        audioCodec: doc.audioCodec,
        browserPlayable: doc.browserPlayable,
        requiresProxyTranscode: doc.requiresProxyTranscode,
        orientation: doc.orientation,
        uploadStatus: doc.uploadStatus,
        processingStatus: doc.processingStatus,
        publicationStatus: isExpired ? 'expired' : doc.publicationStatus,
        aiStatus: doc.aiStatus,
        duplicateOfMediaId: doc.duplicateOfMediaId ? String(doc.duplicateOfMediaId) : undefined,
        processingErrorCode: doc.processingErrorCode,
        processingErrorMessage: doc.processingErrorMessage,
        expiresAt: doc.expiresAt.toISOString(),
        variants: mVars.map(toMediaVariantSummary),
        thumbnailAccessUrl,
        previewAccessUrl,
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
      });
    }

    return items;
  }

  async getEventMediaSummary(
    actor: AuthenticatedActor,
    eventId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<EventMediaSummary> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.MEDIA_READ,
      { requestId, ipAddress, auditAction: 'media.summary' }
    );
    const studioId = actor.studioId!;
    const studioObjectId = new mongoose.Types.ObjectId(studioId);
    const now = new Date();

    const [grouped, usage] = await Promise.all([
      MediaModel.aggregate<{
        _id: { mediaType: string; processingStatus: string; publicationStatus: string; expired: boolean };
        count: number;
      }>([
        {
          $match: {
            studioId: studioObjectId,
            eventId: event._id,
            deletedAt: { $exists: false },
            uploadStatus: { $ne: 'cancelled' },
          },
        },
        {
          $group: {
            _id: {
              mediaType: '$mediaType',
              processingStatus: '$processingStatus',
              publicationStatus: '$publicationStatus',
              expired: { $lte: ['$expiresAt', now] },
            },
            count: { $sum: 1 },
          },
        },
      ]),
      this.quotaService.getStudioStorageUsage(studioId, this.storage),
    ]);

    let totalMedia = 0;
    let totalPhotographs = 0;
    let totalVideos = 0;
    let processingCount = 0;
    let readyCount = 0;
    let failedCount = 0;
    let unpublishedCount = 0;
    let expiredCount = 0;

    for (const row of grouped) {
      totalMedia += row.count;
      if (row._id.mediaType === 'photo') totalPhotographs += row.count;
      else if (row._id.mediaType === 'video') totalVideos += row.count;

      if (['pending', 'validating', 'processing'].includes(row._id.processingStatus)) {
        processingCount += row.count;
      } else if (['ready', 'partially_ready'].includes(row._id.processingStatus)) {
        readyCount += row.count;
      } else if (['failed', 'unsupported'].includes(row._id.processingStatus)) {
        failedCount += row.count;
      }

      if (row._id.publicationStatus === 'unpublished') unpublishedCount += row.count;
      if (row._id.expired) expiredCount += row.count;
    }

    return {
      totalMedia,
      totalPhotographs,
      totalVideos,
      uploadedCount: totalMedia,
      processingCount,
      readyCount,
      failedCount,
      unpublishedCount,
      expiredCount,
      usedStorageBytes: usage.usedStorageBytes,
      reservedStorageBytes: usage.reservedStorageBytes,
      maxStorageBytes: usage.maxStorageBytes,
      availableStorageBytes: usage.availableStorageBytes,
    };
  }

  async listEventMedia(
    actor: AuthenticatedActor,
    eventId: string,
    query: ListEventMediaQuery,
    requestId?: string,
    ipAddress?: string
  ): Promise<{
    items: MediaItemSummary[];
    nextCursor?: string;
    hasMore: boolean;
    summary: EventMediaSummary;
  }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.MEDIA_READ,
      {
        subEventId: query.subEventId,
        requestId,
        ipAddress,
        auditAction: 'media.list',
      }
    );
    const studioId = actor.studioId!;
    const now = new Date();

    const filter: Record<string, unknown> = {
      studioId: new mongoose.Types.ObjectId(studioId),
      eventId: event._id,
      deletedAt: mongoose.trusted({ $exists: false }),
      uploadStatus: mongoose.trusted({ $ne: 'cancelled' }),
    };

    if (query.tab === 'photos') filter.mediaType = 'photo';
    else if (query.tab === 'videos') filter.mediaType = 'video';
    else if (query.tab === 'processing') {
      filter.processingStatus = mongoose.trusted({ $in: ['pending', 'validating', 'processing'] });
    } else if (query.tab === 'failed') {
      filter.processingStatus = mongoose.trusted({ $in: ['failed', 'unsupported'] });
    } else if (query.tab === 'unpublished') {
      filter.publicationStatus = 'unpublished';
    } else if (query.tab === 'expired') {
      filter.expiresAt = mongoose.trusted({ $lte: now });
    }

    if (query.mediaType) filter.mediaType = String(query.mediaType);
    if (query.subEventId && mongoose.isValidObjectId(query.subEventId)) {
      filter.subEventId = new mongoose.Types.ObjectId(query.subEventId);
    }
    if (query.uploadedByMembershipId && mongoose.isValidObjectId(query.uploadedByMembershipId)) {
      filter.uploadedByMembershipId = new mongoose.Types.ObjectId(query.uploadedByMembershipId);
    }
    if (query.processingStatus) filter.processingStatus = String(query.processingStatus);
    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.originalFilename = new RegExp(escaped, 'i');
    }

    if (query.cursor && mongoose.isValidObjectId(query.cursor)) {
      filter._id = mongoose.trusted(
        query.sortDir === 'asc'
          ? { $gt: new mongoose.Types.ObjectId(query.cursor) }
          : { $lt: new mongoose.Types.ObjectId(query.cursor) }
      );
    }

    const sortDir = query.sortDir === 'asc' ? 1 : -1;
    const sortSpec: Record<string, 1 | -1> =
      query.sortBy === 'capturedAt' ? { capturedAt: sortDir, _id: sortDir } : { _id: sortDir };

    const [docsPlusOne, summary] = await Promise.all([
      MediaModel.find(filter)
        .sort(sortSpec)
        .limit(query.limit + 1),
      this.getEventMediaSummary(actor, eventId),
    ]);

    const hasMore = docsPlusOne.length > query.limit;
    const docs = hasMore ? docsPlusOne.slice(0, query.limit) : docsPlusOne;
    const nextCursor = hasMore ? String(docs[docs.length - 1]!._id) : undefined;

    const items = await this.hydrateMediaItems(studioId, docs);
    return { items, nextCursor, hasMore, summary };
  }

  async getMediaItem(
    actor: AuthenticatedActor,
    eventId: string,
    mediaId: string
  ): Promise<{ media: MediaItemSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.MEDIA_READ
    );
    const studioId = actor.studioId!;
    if (!mongoose.isValidObjectId(mediaId)) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    const doc = await MediaModel.findOne({
      _id: mediaId,
      studioId,
      eventId: event._id,
      deletedAt: mongoose.trusted({ $exists: false }),
    });
    if (!doc) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }
    if (doc.subEventId && actor.requiresEventAssignment) {
      await this.accessPolicy.assertCanAccessEvent(actor, eventId, STUDIO_PERMISSIONS.MEDIA_READ, {
        subEventId: String(doc.subEventId),
      });
    }
    const [item] = await this.hydrateMediaItems(studioId, [doc]);
    return { media: item! };
  }

  async updateMediaItem(
    actor: AuthenticatedActor,
    eventId: string,
    mediaId: string,
    input: UpdateMediaMetadataInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ media: MediaItemSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.MEDIA_READ,
      { requestId, ipAddress }
    );
    const studioId = actor.studioId!;
    if (!mongoose.isValidObjectId(mediaId)) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    const media = await MediaModel.findOne({
      _id: mediaId,
      studioId,
      eventId: event._id,
      deletedAt: mongoose.trusted({ $exists: false }),
    });
    if (!media) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    if (input.subEventId !== undefined) {
      if (input.subEventId === null) {
        media.subEventId = null;
      } else {
        if (!mongoose.isValidObjectId(input.subEventId)) {
          throw new NotFoundError('Sub-event not found', 'SUBEVENT_NOT_FOUND');
        }
        const sub = await SubEventModel.findOne({
          _id: input.subEventId,
          studioId,
          eventId: event._id,
        }).lean();
        if (!sub) {
          throw new NotFoundError('Sub-event not found in this event', 'SUBEVENT_NOT_FOUND');
        }
        if (actor.requiresEventAssignment) {
          await this.accessPolicy.assertCanAccessEvent(
            actor,
            eventId,
            STUDIO_PERMISSIONS.MEDIA_READ,
            { subEventId: String(sub._id) }
          );
        }
        media.subEventId = sub._id;
      }
    }

    if (input.originalFilename !== undefined) {
      media.originalFilename = sanitizeOriginalFilename(input.originalFilename);
    }

    await media.save();

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'media.metadata.update',
      resourceType: 'media',
      resourceId: String(media._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: {
        eventId: String(event._id),
        subEventId: media.subEventId ? String(media.subEventId) : null,
      },
    });

    const [item] = await this.hydrateMediaItems(studioId, [media]);
    return { media: item! };
  }

  async retryProcessing(
    actor: AuthenticatedActor,
    eventId: string,
    mediaId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ media: MediaItemSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.MEDIA_READ,
      { requestId, ipAddress }
    );
    const studioId = actor.studioId!;
    if (!mongoose.isValidObjectId(mediaId)) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    const media = await MediaModel.findOne({
      _id: mediaId,
      studioId,
      eventId: event._id,
      deletedAt: mongoose.trusted({ $exists: false }),
    });
    if (!media) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    media.processingStatus = 'pending';
    media.processingErrorCode = undefined;
    media.processingErrorMessage = undefined;
    await media.save();

    await ProcessingJobModel.create({
      studioId: media.studioId,
      eventId: media.eventId,
      mediaId: media._id,
      jobType: media.mediaType === 'video' ? 'process_video' : 'process_image',
      idempotencyKey: `retry-${String(media._id)}-${crypto.randomUUID().slice(0, 8)}`,
      status: 'queued',
      maxAttempts: 3,
    });

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'media.processing.retry',
      resourceType: 'media',
      resourceId: String(media._id),
      outcome: 'success',
      requestId,
      ipAddress,
    });

    const [item] = await this.hydrateMediaItems(studioId, [media]);
    return { media: item! };
  }

  async unpublishMediaItem(
    actor: AuthenticatedActor,
    eventId: string,
    mediaId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ media: MediaItemSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.MEDIA_UNPUBLISH,
      { requestId, ipAddress }
    );
    const studioId = actor.studioId!;
    if (!mongoose.isValidObjectId(mediaId)) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    const media = await MediaModel.findOneAndUpdate(
      {
        _id: mediaId,
        studioId,
        eventId: event._id,
        deletedAt: mongoose.trusted({ $exists: false }),
      },
      { $set: { publicationStatus: 'unpublished' } },
      { new: true }
    );
    if (!media) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'media.unpublish',
      resourceType: 'media',
      resourceId: String(media._id),
      outcome: 'success',
      requestId,
      ipAddress,
    });

    const [item] = await this.hydrateMediaItems(studioId, [media]);
    return { media: item! };
  }

  async bulkAction(
    actor: AuthenticatedActor,
    eventId: string,
    input: BulkMediaActionInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<BulkMediaActionResult> {
    let processedCount = 0;
    const failedIds: string[] = [];
    let freedBytes = 0;

    for (const mediaId of input.mediaIds) {
      try {
        if (input.action === 'move_sub_event') {
          await this.updateMediaItem(
            actor,
            eventId,
            mediaId,
            { subEventId: input.subEventId },
            requestId,
            ipAddress
          );
          processedCount++;
        } else if (input.action === 'retry_processing') {
          await this.retryProcessing(actor, eventId, mediaId, requestId, ipAddress);
          processedCount++;
        } else if (input.action === 'unpublish') {
          await this.unpublishMediaItem(actor, eventId, mediaId, requestId, ipAddress);
          processedCount++;
        } else if (input.action === 'delete_copy') {
          const del = await this.deletionService.deletePlatformMediaCopy(
            actor,
            eventId,
            mediaId,
            requestId,
            ipAddress
          );
          freedBytes += del.freedBytes;
          processedCount++;
        }
      } catch {
        failedIds.push(mediaId);
      }
    }

    return {
      action: input.action,
      processedCount,
      failedIds,
      freedBytes,
    };
  }

  async requestMediaAccess(
    actor: AuthenticatedActor,
    mediaId: string,
    input: MediaAccessRequestInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<MediaAccessGrantDto> {
    const studioId = actor.studioId;
    if (!studioId || !mongoose.isValidObjectId(mediaId)) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    const media = await MediaModel.findOne({
      _id: mediaId,
      studioId,
      deletedAt: mongoose.trusted({ $exists: false }),
    }).lean();
    if (!media) {
      throw new NotFoundError('Media item not found', 'MEDIA_NOT_FOUND');
    }

    await this.accessPolicy.assertCanAccessEvent(
      actor,
      String(media.eventId),
      STUDIO_PERMISSIONS.MEDIA_READ,
      {
        subEventId: media.subEventId ? String(media.subEventId) : undefined,
        requestId,
        ipAddress,
        auditAction: 'media.access.request',
      }
    );

    const now = new Date();
    if (media.expiresAt <= now) {
      throw new AppError(410, 'MEDIA_EXPIRED', 'Media has exceeded its retention period.');
    }

    const variants = await MediaVariantModel.find({
      studioId,
      mediaId: media._id,
      status: 'ready',
    }).lean();

    const chosen =
      variants.find((v) => v.variantType === input.variantType) ??
      variants.find((v) => v.variantType === 'optimized_preview') ??
      variants.find((v) => v.variantType === 'video_poster') ??
      variants.find((v) => v.variantType === 'source_copy') ??
      variants.find((v) => v.variantType === 'thumbnail');

    if (!chosen) {
      throw new ConflictError('No ready media variant available yet', 'VARIANT_NOT_READY');
    }
    if (chosen.expiresAt <= now) {
      throw new AppError(410, 'MEDIA_EXPIRED', 'Requested media variant has expired.');
    }

    const ttl = this.env.MEDIA_URL_TTL_SECONDS;
      const url =
        input.disposition === 'attachment'
          ? await this.storage.createDownloadUrl({
              key: chosen.storageObjectKey,
              mediaId: String(media._id),
              studioId,
              userId: actor.id,
              variantType: chosen.variantType,
              filename: media.originalFilename,
              contentType: chosen.mimeType,
              expiresInSeconds: ttl,
            })
          : await this.storage.createViewUrl({
              key: chosen.storageObjectKey,
              mediaId: String(media._id),
              studioId,
              userId: actor.id,
              variantType: chosen.variantType,
              filename: media.originalFilename,
              contentType: chosen.mimeType,
              expiresInSeconds: ttl,
            });

    return {
      mediaId: String(media._id),
      variantType: chosen.variantType,
      url,
      mimeType: chosen.mimeType,
      fileSizeBytes: chosen.fileSizeBytes,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      supportsRange: chosen.mimeType.startsWith('video/'),
    };
  }
}
