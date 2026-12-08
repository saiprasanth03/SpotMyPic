import crypto from 'node:crypto';
import fsSync from 'node:fs';
import { ApiClientError } from '@spotmypic/sdk';
import type { DesktopSettingsConfig } from '../configuration/desktopConfig.js';
import type { DeviceAuthManager } from '../device-auth/deviceAuthManager.js';
import type { DiagnosticLogger } from '../diagnostics/logger.js';
import type { LocalSyncDatabase, UploadJobRecord } from '../local-database/localDb.js';
import type { WorkspaceManager } from '../staging/workspaceManager.js';
import {
  isNetworkConnectivityError,
  type ResumableUploader,
} from '../upload-client/resumableUploader.js';

export class UploadQueueScheduler {
  private readonly db: LocalSyncDatabase;
  private readonly auth: DeviceAuthManager;
  private readonly uploader: ResumableUploader;
  private readonly workspace: WorkspaceManager;
  private readonly logger?: DiagnosticLogger;

  private activeJobs = new Set<string>();
  private pausedGlobally = false;
  private offline = false;
  private offlineCheckedAt = 0;
  private tickTimer: NodeJS.Timeout | null = null;
  private onStateChanged?: () => void;

  constructor(params: {
    db: LocalSyncDatabase;
    auth: DeviceAuthManager;
    uploader: ResumableUploader;
    workspace: WorkspaceManager;
    logger?: DiagnosticLogger;
  }) {
    this.db = params.db;
    this.auth = params.auth;
    this.uploader = params.uploader;
    this.workspace = params.workspace;
    this.logger = params.logger;
  }

  setOnStateChanged(cb: () => void): void {
    this.onStateChanged = cb;
  }

  isPaused(): boolean {
    return this.pausedGlobally;
  }

  isOffline(): boolean {
    return this.offline;
  }

  getActiveUploadCount(): number {
    return this.activeJobs.size;
  }

  setPaused(paused: boolean): void {
    this.pausedGlobally = paused;
    this.logger?.info('queue', paused ? 'Synchronization paused' : 'Synchronization resumed');
    this.onStateChanged?.();
    if (!paused) {
      void this.tick();
    }
  }

  start(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => {
      void this.tick();
    }, 1500);
    this.tickTimer.unref?.();
  }

  stop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    for (const jobId of this.activeJobs) {
      this.uploader.abortJobTransfer(jobId);
    }
    this.activeJobs.clear();
  }

  /**
   * Re-verifies device status, membership, and event access after coming back online
   * so offline-queued items can never bypass revoked permissions or studio suspensions.
   */
  private async reverifyOnlineAuthorization(): Promise<boolean> {
    if (!this.auth.getState().authenticated) return false;
    try {
      const [eventsRes] = await Promise.all([
        this.auth.fetchAuthorizedEvents(),
        this.auth.fetchStorageUsage(),
      ]);
      this.offline = false;

      // Cancel/fail ANY recoverable/queued jobs belonging to events that are no longer authorized
      const allowedEventIds = new Set(eventsRes.events.map((e) => e.event.id));
      for (const job of this.db.listRecoverableJobs()) {
        if (!allowedEventIds.has(job.eventId)) {
          this.db.transitionJob(job.id, 'failed', {
            lastError: 'Event access or assignment is no longer authorized on server.',
          });
        } else if (job.mediaType === 'video' && !eventsRes.canUploadVideo) {
          this.db.transitionJob(job.id, 'failed', {
            lastError: 'Role no longer has video upload permission.',
          });
        } else if (job.mediaType === 'photo' && !eventsRes.canUploadPhoto) {
          this.db.transitionJob(job.id, 'failed', {
            lastError: 'Role no longer has photo upload permission.',
          });
        }
      }
      return true;
    } catch (err) {
      if (isNetworkConnectivityError(err)) {
        this.offline = true;
        return false;
      }
      if (err instanceof ApiClientError && ['DEVICE_REVOKED', 'DEVICE_SUSPENDED', 'STUDIO_SUSPENDED', 'MEMBERSHIP_INACTIVE'].includes(err.code)) {
        this.pausedGlobally = true;
      }
      return false;
    }
  }

  private pickNextEligibleJob(settings: DesktopSettingsConfig): UploadJobRecord | null {
    const candidates = this.db.listReadyQueueJobs(Date.now()).filter((job) => {
      if (this.activeJobs.has(job.id)) return false;
      if (
        settings.pauseVideoUploads &&
        job.mediaType === 'video'
      ) {
        return false;
      }
      if (
        settings.pauseFullResolutionUploads &&
        job.mediaType === 'photo' &&
        job.variantType === 'source_copy'
      ) {
        return false;
      }
      return true;
    });

    if (candidates.length === 0) return null;

    // Anti-starvation fairness: compute effective priority boosting older waiting low-priority jobs
    const now = Date.now();
    candidates.sort((a, b) => {
      const ageSecA = Math.max(0, (now - new Date(a.createdAt).getTime()) / 1000);
      const ageSecB = Math.max(0, (now - new Date(b.createdAt).getTime()) / 1000);
      const scoreA = a.priority - Math.min(2.5, ageSecA / 120);
      const scoreB = b.priority - Math.min(2.5, ageSecB / 120);
      return scoreA - scoreB;
    });

    return candidates[0] ?? null;
  }

  async tick(): Promise<void> {
    if (this.pausedGlobally || !this.auth.getState().authenticated) return;

    const settings = this.db.getSettings();
    this.uploader.limiter.setLimitKbps(settings.maxBandwidthKbps);

    // Avoid hammering retry loops while offline; check connectivity every 10s
    if (this.offline) {
      if (Date.now() - this.offlineCheckedAt < 10_000) return;
      this.offlineCheckedAt = Date.now();
      const restored = await this.reverifyOnlineAuthorization();
      this.onStateChanged?.();
      if (!restored) return;
    }

    while (this.activeJobs.size < Math.max(1, settings.maxConcurrentUploads)) {
      const nextJob = this.pickNextEligibleJob(settings);
      if (!nextJob) break;
      this.activeJobs.add(nextJob.id);
      void this.runSingleJob(nextJob, settings)
        .catch(() => {})
        .finally(() => {
          this.activeJobs.delete(nextJob.id);
          this.onStateChanged?.();
        });
    }
  }

  async drainQueueForTesting(maxIterations = 50): Promise<number> {
    let processed = 0;
    const settings = this.db.getSettings();
    this.uploader.limiter.setLimitKbps(settings.maxBandwidthKbps);
    if (this.offline) {
      const ok = await this.reverifyOnlineAuthorization();
      if (!ok) return 0;
    }
    while (processed < maxIterations && !this.pausedGlobally && !this.offline) {
      const job = this.pickNextEligibleJob(settings);
      if (!job) {
        if (this.activeJobs.size > 0) {
          await new Promise((r) => setTimeout(r, 40));
          continue;
        }
        break;
      }
      this.activeJobs.add(job.id);
      try {
        await this.runSingleJob(job, settings);
      } finally {
        this.activeJobs.delete(job.id);
      }
      processed++;
    }
    while (this.activeJobs.size > 0) {
      await new Promise((r) => setTimeout(r, 40));
    }
    return processed;
  }

  private async runSingleJob(job: UploadJobRecord, settings: DesktopSettingsConfig): Promise<void> {
    try {
      const fresh = this.db.getJobById(job.id);
      if (!fresh || ['completed', 'cancelled', 'paused', 'failed'].includes(fresh.state)) return;

      const approvedRoots = this.db.listFolders().map((f) => f.folderPath);

      // Step 1: Preview-first upload if applicable & not yet uploaded
      if (
        fresh.mediaType === 'photo' &&
        fresh.previewFirst &&
        !fresh.isRaw &&
        fresh.previewPath &&
        fsSync.existsSync(fresh.previewPath) &&
        fresh.variantType === 'optimized_preview' &&
        fresh.state !== 'preview_uploaded'
      ) {
        const previewRes = await this.uploader.uploadJobVariant({
          job: fresh,
          targetVariantType: 'optimized_preview',
          filePath: fresh.previewPath,
          expectedSha256: fresh.previewSha256 || fresh.sha256 || '',
          mimeType: 'image/jpeg',
          filename: fresh.originalFilename,
          multipartThresholdBytes: settings.multipartThresholdBytes,
          partSizeBytes: settings.multipartPartSizeBytes,
        });

        // If fullResUpload disabled, complete immediately with preview only
        if (!fresh.fullResUpload || settings.pauseFullResolutionUploads) {
          if (!fresh.fullResUpload) {
            this.finishJobSuccess(fresh.id, previewRes.mediaId, ['optimized_preview'], approvedRoots, settings);
            return;
          }
          this.db.transitionJob(fresh.id, 'preview_uploaded', {
            mediaId: previewRes.mediaId,
            variantType: 'source_copy',
            priority: 3,
            uploadSessionId: null,
            multipartUploadId: null,
            multipartCheckpoints: [],
            uploadedBytes: 0,
            lastError: null,
          });
          return;
        }

        const updatedForOriginal = this.db.transitionJob(fresh.id, 'preview_uploaded', {
          mediaId: previewRes.mediaId,
          variantType: 'source_copy',
          priority: 3,
          uploadSessionId: null,
          multipartUploadId: null,
          multipartCheckpoints: [],
          uploadedBytes: 0,
          lastError: null,
        });

        if (!updatedForOriginal.stagingPath || !fsSync.existsSync(updatedForOriginal.stagingPath)) {
          throw new Error('Staging copy missing for full-resolution upload.');
        }

        const origRes = await this.uploader.uploadJobVariant({
          job: updatedForOriginal,
          targetVariantType: 'source_copy',
          filePath: updatedForOriginal.stagingPath,
          expectedSha256: updatedForOriginal.sha256!,
          mimeType: 'image/jpeg',
          filename: updatedForOriginal.originalFilename,
          multipartThresholdBytes: settings.multipartThresholdBytes,
          partSizeBytes: settings.multipartPartSizeBytes,
        });

        this.finishJobSuccess(
          updatedForOriginal.id,
          origRes.mediaId,
          ['optimized_preview', 'source_copy'],
          approvedRoots,
          settings
        );
        return;
      }

      // Step 2: Source copy / Video / Full-res step
      if (!fresh.stagingPath || !fsSync.existsSync(fresh.stagingPath)) {
        throw new Error('Staging file missing for queued job.');
      }

      const ext = fresh.originalFilename.toLowerCase().split('.').pop() || '';
      const mimeMap: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
        tif: 'image/tiff',
        tiff: 'image/tiff',
        heic: 'image/heic',
        heif: 'image/heif',
        mp4: 'video/mp4',
        m4v: 'video/mp4',
        mov: 'video/quicktime',
        webm: 'video/webm',
      };

      const res = await this.uploader.uploadJobVariant({
        job: fresh,
        targetVariantType: 'source_copy',
        filePath: fresh.stagingPath,
        expectedSha256: fresh.sha256!,
        mimeType: mimeMap[ext] || 'application/octet-stream',
        filename: fresh.originalFilename,
        multipartThresholdBytes: settings.multipartThresholdBytes,
        partSizeBytes: settings.multipartPartSizeBytes,
      });

      this.finishJobSuccess(
        fresh.id,
        res.mediaId,
        fresh.mediaId ? ['optimized_preview', 'source_copy'] : ['source_copy'],
        approvedRoots,
        settings
      );
    } catch (err) {
      await this.handleUploadError(job.id, err);
    }
  }

  private finishJobSuccess(
    jobId: string,
    mediaId: string,
    variants: string[],
    approvedRoots: string[],
    settings: DesktopSettingsConfig
  ): void {
    const done = this.db.transitionJob(jobId, 'completed', {
      mediaId,
      lastError: null,
      nextRetryAt: null,
    });

    this.db.recordHistory({
      id: `hist_${crypto.randomUUID().slice(0, 12)}`,
      jobId: done.id,
      studioId: done.studioId,
      eventId: done.eventId,
      eventTitle: done.eventTitle,
      mediaId,
      originalFilename: done.originalFilename,
      mediaType: done.mediaType,
      sourceSizeBytes: done.sourceSizeBytes,
      sha256: done.sha256 || '',
      uploadedVariants: variants,
      verificationStatus: 'verified_sha256',
      completedAt: new Date().toISOString(),
    });

    if (settings.autoCleanupVerifiedStaging) {
      void this.cleanupJobCache(done, approvedRoots);
    }
  }

  private async cleanupJobCache(job: UploadJobRecord, approvedRoots: string[]): Promise<void> {
    const ownershipCheck = (cachePath: string | null) => {
      if (!cachePath) return;
      const track = this.db.isCachePathTrackedForCompletedOrCancelled(cachePath);
      if (track.safeToDelete) {
        this.workspace
          .safeDeleteCacheFile(cachePath, approvedRoots, true)
          .then(() => this.db.unregisterCacheObject(cachePath))
          .catch(() => {});
      }
    };
    ownershipCheck(job.stagingPath);
    ownershipCheck(job.previewPath);
  }

  private async handleUploadError(jobId: string, err: unknown): Promise<void> {
    const current = this.db.getJobById(jobId);
    if (!current || ['cancelled', 'paused', 'completed'].includes(current.state)) return;

    const msg = (err as Error)?.message || 'Upload failed';

    if (isNetworkConnectivityError(err)) {
      this.offline = true;
      this.offlineCheckedAt = Date.now();
      this.db.transitionJob(jobId, 'retry_scheduled', {
        nextRetryAt: Date.now() + 10_000,
        lastError: 'Offline: network unreachable. Queued safely until connectivity returns.',
      });
      this.logger?.warn('queue', 'Entered offline mode due to network failure', { jobId });
      return;
    }

    if (err instanceof ApiClientError) {
      if (
        ['DEVICE_REVOKED', 'DEVICE_SUSPENDED', 'STUDIO_SUSPENDED', 'MEMBERSHIP_INACTIVE'].includes(
          err.code
        )
      ) {
        this.pausedGlobally = true;
        this.db.transitionJob(jobId, 'failed', {
          lastError: `Authorization blocked (${err.code}): ${err.message}`,
        });
        return;
      }
      if (err.code === 'UPLOAD_SESSION_EXPIRED' || err.status === 410) {
        this.db.transitionJob(jobId, 'retry_scheduled', {
          attemptCount: current.attemptCount + 1,
          uploadSessionId: null,
          multipartUploadId: null,
          multipartCheckpoints: [],
          nextRetryAt: Date.now() + 2000,
          lastError: 'Upload session expired; reinitializing fresh session.',
        });
        return;
      }
      if (err.status === 403 || err.status === 400) {
        // Policy, quota, or format rejection — do not spam retries
        this.db.transitionJob(jobId, 'failed', {
          attemptCount: current.attemptCount + 1,
          lastError: `${err.code}: ${err.message}`,
        });
        return;
      }
    }

    const nextAttempts = current.attemptCount + 1;
    if (nextAttempts >= 5) {
      this.db.transitionJob(jobId, 'failed', {
        attemptCount: nextAttempts,
        lastError: msg,
      });
      return;
    }

    const backoffMs = Math.min(60_000, 1500 * Math.pow(2, nextAttempts));
    this.db.transitionJob(jobId, 'retry_scheduled', {
      attemptCount: nextAttempts,
      nextRetryAt: Date.now() + backoffMs,
      lastError: msg,
    });
  }
}
