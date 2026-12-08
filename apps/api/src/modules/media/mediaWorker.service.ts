import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type { Logger } from 'pino';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { MediaModel } from '../../models/media.model.js';
import { MediaVariantModel } from '../../models/mediaVariant.model.js';
import { ProcessingJobModel, type ProcessingJobDocument } from '../../models/processingJob.model.js';
import { recordAudit } from '../../utils/audit.js';
import { ImageProcessingError, ImageProcessorService } from './imageProcessor.service.js';
import { inspectMediaSignature } from './mediaValidation.service.js';
import { StorageQuotaService } from './storageQuota.service.js';
import { VideoProcessorService } from './videoProcessor.service.js';

export class MediaWorkerService {
  private readonly env: ApiEnvConfig;
  private readonly storage: IStorageProvider;
  private readonly logger: Logger;
  private readonly imageProcessor: ImageProcessorService;
  private readonly videoProcessor: VideoProcessorService;
  private readonly quotaService = new StorageQuotaService();
  private readonly workerId = `worker-${crypto.randomUUID().slice(0, 8)}`;

  private timer: NodeJS.Timeout | null = null;
  private activeCount = 0;
  private stopped = true;

  constructor(env: ApiEnvConfig, storage: IStorageProvider, logger: Logger) {
    this.env = env;
    this.storage = storage;
    this.logger = logger;
    this.imageProcessor = new ImageProcessorService(env);
    this.videoProcessor = new VideoProcessorService(env);
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.voidRecoverStaleLeases();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.env.MEDIA_WORKER_POLL_MS);
    this.timer.unref?.();
    this.logger.info(
      { workerId: this.workerId, concurrency: this.env.MEDIA_WORKER_CONCURRENCY },
      'Background media processing worker started'
    );
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    while (this.activeCount > 0) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  private voidRecoverStaleLeases(): void {
    void this.recoverExpiredLeases().catch(() => {});
  }

  async recoverExpiredLeases(): Promise<number> {
    const now = new Date();
    const expired = await ProcessingJobModel.find({
      status: 'leased',
      leaseExpiresAt: mongoose.trusted({ $lte: now }),
    });

    let recovered = 0;
    for (const job of expired) {
      if (job.attemptCount >= job.maxAttempts) {
        await ProcessingJobModel.updateOne(
          { _id: job._id, status: 'leased' },
          {
            $set: {
              status: 'dead_letter',
              sanitizedErrorCode: 'MAX_ATTEMPTS_EXCEEDED',
              sanitizedErrorMessage: 'Job failed after exhausting retry leases.',
            },
          }
        );
      } else {
        await ProcessingJobModel.updateOne(
          { _id: job._id, status: 'leased' },
          {
            $set: {
              status: 'queued',
              scheduledAt: now,
              leaseExpiresAt: undefined,
            },
          }
        );
      }
      recovered++;
    }
    return recovered;
  }

  private async claimNextJob(): Promise<ProcessingJobDocument | null> {
    const now = new Date();
    const leaseMs = 60_000;
    return ProcessingJobModel.findOneAndUpdate(
      {
        status: 'queued',
        scheduledAt: mongoose.trusted({ $lte: now }),
      },
      {
        $set: {
          status: 'leased',
          workerId: this.workerId,
          leaseExpiresAt: new Date(now.getTime() + leaseMs),
        },
        $inc: { attemptCount: 1 },
      },
      {
        sort: { priority: 1, scheduledAt: 1 },
        new: true,
      }
    );
  }

  async tick(): Promise<void> {
    if (this.stopped) return;
    if (mongoose.connection.readyState !== 1) return;
    try {
      await this.recoverExpiredLeases();
      while (!this.stopped && this.activeCount < this.env.MEDIA_WORKER_CONCURRENCY) {
        const job = await this.claimNextJob();
        if (!job) break;
        this.activeCount++;
        this.runJobWithTimeout(job)
          .catch(() => {})
          .finally(() => {
            this.activeCount--;
          });
      }
    } catch (err) {
      this.logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Media worker poll tick failed cleanly; waiting for next interval'
      );
    }
  }

  /**
   * Synchronously drains queued jobs in deterministic tests or manual retries.
   */
  async drainQueue(maxJobs = 20): Promise<number> {
    await this.recoverExpiredLeases();
    let processed = 0;
    while (processed < maxJobs) {
      const job = await this.claimNextJob();
      if (!job) break;
      await this.runJobWithTimeout(job);
      processed++;
    }
    return processed;
  }

  private async runJobWithTimeout(job: ProcessingJobDocument): Promise<void> {
    const timeoutMs = 30_000;
    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.executeJob(job),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new ImageProcessingError('PROCESSING_TIMEOUT', 'Worker processing timed out.'));
          }, timeoutMs);
        }),
      ]);
      job.status = 'completed';
      job.completedAt = new Date();
      job.leaseExpiresAt = undefined;
      await job.save();
    } catch (err) {
      const code =
        err instanceof ImageProcessingError ? err.code : 'PROCESSING_FAILED';
      const msg = (err as Error).message || 'Media processing failed';
      await this.handleJobFailure(job, code, msg);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  private async handleJobFailure(
    job: ProcessingJobDocument,
    code: string,
    message: string
  ): Promise<void> {
    const isPermanent =
      [
        'MALICIOUS_OR_DISALLOWED_FILE',
        'UNSUPPORTED_MEDIA_SIGNATURE',
        'CORRUPTED_OR_UNSUPPORTED_IMAGE',
        'IMAGE_PIXEL_LIMIT_EXCEEDED',
        'IMAGE_DIMENSIONS_EXCEEDED',
      ].includes(code) || job.attemptCount >= job.maxAttempts;

    job.status = isPermanent ? 'dead_letter' : 'queued';
    job.sanitizedErrorCode = code;
    job.sanitizedErrorMessage = message.slice(0, 300);
    job.leaseExpiresAt = undefined;
    if (!isPermanent) {
      const backoffMs = Math.min(60_000, 1000 * Math.pow(2, job.attemptCount));
      job.scheduledAt = new Date(Date.now() + backoffMs);
    }
    await job.save();

    if (isPermanent) {
      const status =
        code === 'UNSUPPORTED_MEDIA_SIGNATURE' || code === 'MALICIOUS_OR_DISALLOWED_FILE'
          ? 'unsupported'
          : 'failed';
      await MediaModel.updateOne(
        { _id: job.mediaId, studioId: job.studioId },
        {
          $set: {
            processingStatus: status,
            processingErrorCode: code,
            processingErrorMessage: message.slice(0, 300),
          },
        }
      );
      await recordAudit({
        studioId: String(job.studioId),
        actorType: 'system',
        actorId: this.workerId,
        action: 'media.processing.failed',
        resourceType: 'media',
        resourceId: String(job.mediaId),
        outcome: 'error',
        metadata: { code, jobId: String(job._id) },
      });
    }
  }

  async executeJob(job: ProcessingJobDocument): Promise<void> {
    const media = await MediaModel.findOne({
      _id: job.mediaId,
      studioId: job.studioId,
      deletedAt: mongoose.trusted({ $exists: false }),
    });
    if (!media) return;

    media.processingStatus = 'validating';
    await media.save();

    // Pick available primary input variant: prefer source_copy, fall back to preview-first optimized_preview
    const variants = await MediaVariantModel.find({
      studioId: job.studioId,
      mediaId: media._id,
      status: 'ready',
    });

    const sourceVariant = variants.find((v) => v.variantType === 'source_copy');
    const previewInputVariant = variants.find((v) => v.variantType === 'optimized_preview');
    const primaryVariant = sourceVariant ?? previewInputVariant;
    if (!primaryVariant) {
      throw new ImageProcessingError('SOURCE_VARIANT_MISSING', 'No uploaded object available to process.');
    }

    const inputBuffer = await this.storage.getObjectBuffer(primaryVariant.storageObjectKey);
    const sig = inspectMediaSignature(inputBuffer.subarray(0, 64), media.originalFilename);
    if (!sig.valid || !sig.detectedMimeType) {
      throw new ImageProcessingError(
        sig.errorCode || 'UNSUPPORTED_MEDIA_SIGNATURE',
        sig.errorMessage || 'Unsupported file signature.'
      );
    }

    media.detectedMimeType = sig.detectedMimeType;
    media.processingStatus = 'processing';
    await media.save();

    const now = Date.now();
    const previewExpiresAt = new Date(now + media.retentionSnapshot.previewDays * 86400_000);
    const thumbExpiresAt = new Date(now + media.retentionSnapshot.thumbnailDays * 86400_000);
    const videoExpiresAt = new Date(now + media.retentionSnapshot.videoDays * 86400_000);

    if (media.mediaType === 'photo') {
      if (sig.isRaw) {
        // RAW files preserved safely as private source copies; decoder preview generation deferred
        media.processingStatus = 'partially_ready';
        media.processingErrorMessage =
          'Camera RAW copy preserved safely. Native RAW preview decoding requires Phase 6 RAW decoder or companion JPEG upload.';
        await media.save();
        return;
      }

      const processed = await this.imageProcessor.processPhotoBuffer(inputBuffer);
      media.width = processed.width;
      media.height = processed.height;
      media.orientation = processed.orientation;

      const alreadyHasThumb = variants.some((v) => v.variantType === 'thumbnail');
      const alreadyHasPreview = variants.some((v) => v.variantType === 'optimized_preview');

      let thumbAddedBytes = 0;
      let previewAddedBytes = 0;

      if (!alreadyHasThumb) {
        const thumbKey = this.storage.buildObjectKey({
          studioId: String(media.studioId),
          eventId: String(media.eventId),
          mediaId: String(media._id),
          category: 'thumbnail',
          extension: '.jpg',
        });
        const putThumb = await this.storage.putObject(thumbKey, processed.thumbnailBuffer, {
          contentType: 'image/jpeg',
        });
        thumbAddedBytes = putThumb.sizeBytes;
        await MediaVariantModel.create({
          studioId: media.studioId,
          eventId: media.eventId,
          mediaId: media._id,
          variantType: 'thumbnail',
          storageProvider: this.storage.name,
          storageObjectKey: putThumb.key,
          mimeType: 'image/jpeg',
          fileSizeBytes: putThumb.sizeBytes,
          width: processed.thumbnailWidth,
          height: processed.thumbnailHeight,
          checksumSha256: putThumb.sha256,
          status: 'ready',
          expiresAt: thumbExpiresAt,
        });
      }

      if (!alreadyHasPreview && sourceVariant) {
        const previewKey = this.storage.buildObjectKey({
          studioId: String(media.studioId),
          eventId: String(media.eventId),
          mediaId: String(media._id),
          category: 'preview',
          extension: '.jpg',
        });
        const putPrev = await this.storage.putObject(previewKey, processed.previewBuffer, {
          contentType: 'image/jpeg',
        });
        previewAddedBytes = putPrev.sizeBytes;
        await MediaVariantModel.create({
          studioId: media.studioId,
          eventId: media.eventId,
          mediaId: media._id,
          variantType: 'optimized_preview',
          storageProvider: this.storage.name,
          storageObjectKey: putPrev.key,
          mimeType: 'image/jpeg',
          fileSizeBytes: putPrev.sizeBytes,
          width: processed.previewWidth,
          height: processed.previewHeight,
          checksumSha256: putPrev.sha256,
          status: 'ready',
          expiresAt: previewExpiresAt,
        });
      }

      await this.quotaService.commitDerivativeBytes({
        studioId: String(media.studioId),
        eventId: String(media.eventId),
        mediaId: String(media._id),
        thumbnailBytes: thumbAddedBytes,
        previewBytes: previewAddedBytes,
        idempotencyReference: `deriv-${String(job._id)}`,
      });

      media.processingStatus = sourceVariant ? 'ready' : 'partially_ready';
      media.processingErrorCode = undefined;
      media.processingErrorMessage = sourceVariant
        ? undefined
        : 'Preview ready; awaiting source copy upload.';
      media.aiStatus = 'awaiting_eligibility';
      await media.save();
      return;
    }

    // Video processing
    const videoMeta = await this.videoProcessor.processVideoBuffer(
      inputBuffer,
      sig.detectedMimeType,
      media.fileExtension
    );

    if (videoMeta.durationSec && videoMeta.durationSec > this.env.MEDIA_MAX_VIDEO_SECONDS) {
      throw new ImageProcessingError(
        'VIDEO_DURATION_EXCEEDED',
        `Video duration (${videoMeta.durationSec}s) exceeds limit (${this.env.MEDIA_MAX_VIDEO_SECONDS}s).`
      );
    }

    media.width = videoMeta.width;
    media.height = videoMeta.height;
    media.durationSec = videoMeta.durationSec;
    media.frameRate = videoMeta.frameRate;
    media.videoCodec = videoMeta.videoCodec;
    media.audioCodec = videoMeta.audioCodec;
    media.browserPlayable = videoMeta.browserPlayable;
    media.requiresProxyTranscode = videoMeta.requiresProxyTranscode;

    const alreadyHasPoster = variants.some((v) => v.variantType === 'video_poster');
    if (!alreadyHasPoster) {
      const posterKey = this.storage.buildObjectKey({
        studioId: String(media.studioId),
        eventId: String(media.eventId),
        mediaId: String(media._id),
        category: 'video-poster',
        extension: '.jpg',
      });
      const putPoster = await this.storage.putObject(posterKey, videoMeta.posterBuffer, {
        contentType: 'image/jpeg',
      });
      await MediaVariantModel.create({
        studioId: media.studioId,
        eventId: media.eventId,
        mediaId: media._id,
        variantType: 'video_poster',
        storageProvider: this.storage.name,
        storageObjectKey: putPoster.key,
        mimeType: 'image/jpeg',
        fileSizeBytes: putPoster.sizeBytes,
        width: videoMeta.posterWidth,
        height: videoMeta.posterHeight,
        checksumSha256: putPoster.sha256,
        posterSource: videoMeta.posterSource,
        status: 'ready',
        expiresAt: videoExpiresAt,
      });
      await this.quotaService.commitDerivativeBytes({
        studioId: String(media.studioId),
        eventId: String(media.eventId),
        mediaId: String(media._id),
        thumbnailBytes: putPoster.sizeBytes,
        previewBytes: 0,
        idempotencyReference: `deriv-${String(job._id)}`,
      });
    }

    media.processingStatus = videoMeta.requiresProxyTranscode ? 'partially_ready' : 'ready';
    media.processingErrorCode = undefined;
    media.processingErrorMessage = videoMeta.requiresProxyTranscode
      ? 'Container/codec may require Phase 10 proxy transcoding for universal browser playback.'
      : undefined;
    await media.save();
  }
}
