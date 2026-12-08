import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import type { DeviceAuthManager } from '../device-auth/deviceAuthManager.js';
import type { DiagnosticLogger } from '../diagnostics/logger.js';
import type { LocalSyncDatabase } from '../local-database/localDb.js';
import type { WorkspaceManager } from '../staging/workspaceManager.js';

async function computeFileSha256(filePath: string): Promise<string> {
  const fh = await fs.open(filePath, 'r');
  const hash = crypto.createHash('sha256');
  const buf = Buffer.allocUnsafe(256 * 1024);
  let pos = 0;
  try {
    while (true) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
      if (bytesRead === 0) break;
      hash.update(buf.subarray(0, bytesRead));
      pos += bytesRead;
    }
  } finally {
    await fh.close();
  }
  return hash.digest('hex');
}

export class CrashRecoveryService {
  private readonly db: LocalSyncDatabase;
  private readonly workspace: WorkspaceManager;
  private readonly auth: DeviceAuthManager;
  private readonly logger?: DiagnosticLogger;

  constructor(params: {
    db: LocalSyncDatabase;
    workspace: WorkspaceManager;
    auth: DeviceAuthManager;
    logger?: DiagnosticLogger;
  }) {
    this.db = params.db;
    this.workspace = params.workspace;
    this.auth = params.auth;
    this.logger = params.logger;
  }

  async recoverOnStartup(): Promise<{
    recoveredCount: number;
    cleanedCacheCount: number;
  }> {
    const jobs = this.db.listRecoverableJobs();
    const folders = this.db.listFolders();
    const approvedRoots = folders.map((f) => f.folderPath);
    let recoveredCount = 0;

    for (const job of jobs) {
      try {
        if (['detected', 'waiting_for_file', 'copying', 'verifying'].includes(job.state)) {
          // Incomplete pre-staging step: safely clean partial cache file if any, keep original untouched
          if (job.stagingPath && fsSync.existsSync(job.stagingPath)) {
            await this.workspace
              .safeDeleteCacheFile(job.stagingPath, approvedRoots, true)
              .catch(() => {});
          }
          this.db.transitionJob(job.id, 'waiting_for_file', {
            stagingPath: null,
            lastError: 'Resuming after interruption during copy/readiness check',
          });
          recoveredCount++;
          continue;
        }

        // Validate staged copy integrity before resuming processing/upload
        if (!job.stagingPath || !fsSync.existsSync(job.stagingPath)) {
          this.db.transitionJob(job.id, 'waiting_for_file', {
            stagingPath: null,
            previewPath: null,
            lastError: 'Local staging copy missing; re-reading from source copy-only',
          });
          recoveredCount++;
          continue;
        }

        if (job.sha256) {
          const actualSha = await computeFileSha256(job.stagingPath);
          if (actualSha !== job.sha256) {
            await this.workspace
              .safeDeleteCacheFile(job.stagingPath, approvedRoots, true)
              .catch(() => {});
            this.db.transitionJob(job.id, 'waiting_for_file', {
              stagingPath: null,
              sha256: null,
              lastError: 'Staging checksum mismatch on recovery; re-staging from source',
            });
            recoveredCount++;
            continue;
          }
        }

        if (['generating_preview', 'staged'].includes(job.state)) {
          this.db.transitionJob(job.id, 'staged', {
            lastError: null,
          });
          recoveredCount++;
          continue;
        }

        if (['uploading_preview', 'uploading_original', 'uploading_video'].includes(job.state)) {
          // Check session status if authenticated; if missing/expired, keep uploaded mediaId & reset upload session
          let sessionStillValid = false;
          if (job.uploadSessionId && this.auth.getState().authenticated) {
            try {
              const st = await this.auth.executeAuthorized((client) =>
                client.getUploadStatus(job.uploadSessionId!)
              );
              if (st.status === 'completed') {
                // Backend actually finished! Advance cleanly without duplicating
                if (job.variantType === 'optimized_preview' && job.fullResUpload) {
                  this.db.transitionJob(job.id, 'preview_uploaded', {
                    variantType: 'source_copy',
                    priority: 3,
                    uploadSessionId: null,
                    multipartUploadId: null,
                    multipartCheckpoints: [],
                    uploadedBytes: 0,
                  });
                } else {
                  this.db.transitionJob(job.id, 'completed', { lastError: null });
                }
                recoveredCount++;
                continue;
              }
              sessionStillValid =
                ['initialized', 'uploading'].includes(st.status) &&
                new Date(st.expiresAt).getTime() > Date.now() + 10_000;
            } catch {
              sessionStillValid = false;
            }
          }

          const resumeTarget =
            job.variantType === 'source_copy' && job.previewFirst && job.mediaId
              ? 'preview_uploaded'
              : 'queued';

          this.db.transitionJob(job.id, resumeTarget, {
            uploadSessionId: sessionStillValid ? job.uploadSessionId : null,
            multipartUploadId: sessionStillValid ? job.multipartUploadId : null,
            multipartCheckpoints: sessionStillValid ? job.multipartCheckpoints : [],
            lastError: sessionStillValid
              ? 'Resuming transfer after restart'
              : 'Re-queued with fresh session checkpoint after interruption',
          });
          recoveredCount++;
          continue;
        }

        if (job.state === 'retry_scheduled') {
          const resumeTarget =
            job.variantType === 'source_copy' && job.previewFirst && job.mediaId
              ? 'preview_uploaded'
              : 'queued';
          this.db.transitionJob(job.id, resumeTarget, {
            nextRetryAt: null,
            lastError: 'Ready to retry after startup',
          });
          recoveredCount++;
        }
      } catch (err) {
        this.logger?.warn('recovery', 'Failed recovering interrupted job cleanly', {
          jobId: job.id,
          error: (err as Error).message,
        });
      }
    }

    // Safe cleanup of tracked completed/cancelled cache objects if policy permits
    const settings = this.db.getSettings();
    let cleanedCacheCount = 0;
    if (settings.autoCleanupVerifiedStaging) {
      for (const item of this.db.listCleanableCacheObjects()) {
        try {
          const ownership = this.db.isCachePathTrackedForCompletedOrCancelled(item.cachePath);
          const res = await this.workspace.safeDeleteCacheFile(
            item.cachePath,
            approvedRoots,
            ownership.safeToDelete
          );
          if (res.deleted) cleanedCacheCount++;
          this.db.unregisterCacheObject(item.cachePath);
        } catch {
          // Leave untouched if ownership check refuses
        }
      }
    }

    if (recoveredCount > 0 || cleanedCacheCount > 0) {
      this.logger?.info('recovery', 'Startup recovery completed', {
        recoveredCount,
        cleanedCacheCount,
      });
    }

    return { recoveredCount, cleanedCacheCount };
  }
}
