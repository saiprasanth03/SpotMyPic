import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { UploadSessionInitResult } from '@spotmypic/shared-types';
import type { DeviceAuthManager } from '../device-auth/deviceAuthManager.js';
import type { DiagnosticLogger } from '../diagnostics/logger.js';
import type {
  LocalSyncDatabase,
  MultipartPartCheckpoint,
  UploadJobRecord,
} from '../local-database/localDb.js';

/**
 * Shared token-bucket network bandwidth limiter implementing genuine upload speed throttling.
 */
export class BandwidthLimiter {
  private maxBytesPerSec = 0; // 0 = unlimited
  private tokens = 0;
  private lastRefillMs = Date.now();
  private recentBytesTransferred = 0;
  private recentWindowStartMs = Date.now();

  setLimitKbps(kbps: number): void {
    this.maxBytesPerSec = kbps > 0 ? kbps * 1024 : 0;
    this.tokens = this.maxBytesPerSec > 0 ? this.maxBytesPerSec : 0;
    this.lastRefillMs = Date.now();
  }

  async throttleBytes(bytes: number): Promise<void> {
    this.recentBytesTransferred += bytes;
    if (this.maxBytesPerSec <= 0) return;

    const now = Date.now();
    const elapsedSec = Math.max(0, (now - this.lastRefillMs) / 1000);
    this.tokens = Math.min(this.maxBytesPerSec, this.tokens + elapsedSec * this.maxBytesPerSec);
    this.lastRefillMs = now;

    this.tokens -= bytes;
    if (this.tokens < 0) {
      const waitMs = Math.ceil((-this.tokens / this.maxBytesPerSec) * 1000);
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, Math.min(waitMs, 5000)));
      }
      this.tokens = 0;
      this.lastRefillMs = Date.now();
    }
  }

  getMeasuredBytesPerSec(): number {
    const now = Date.now();
    const elapsedSec = Math.max(1, (now - this.recentWindowStartMs) / 1000);
    const rate = Math.round(this.recentBytesTransferred / elapsedSec);
    if (elapsedSec > 10) {
      this.recentBytesTransferred = 0;
      this.recentWindowStartMs = now;
    }
    return rate;
  }
}

export function isNetworkConnectivityError(err: unknown): boolean {
  const msg = String((err as Error)?.message || '').toLowerCase();
  const code = String((err as { code?: string })?.code || '').toUpperCase();
  return (
    [
      'ECONNREFUSED',
      'ETIMEDOUT',
      'ENOTFOUND',
      'ECONNRESET',
      'EAI_AGAIN',
      'EHOSTUNREACH',
      'API_UNREACHABLE',
    ].includes(code) ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('socket hang up')
  );
}

export class ResumableUploader {
  private readonly auth: DeviceAuthManager;
  private readonly db: LocalSyncDatabase;
  readonly limiter: BandwidthLimiter;
  private readonly logger?: DiagnosticLogger;
  private readonly activeAbortControllers = new Map<string, AbortController>();

  constructor(params: {
    auth: DeviceAuthManager;
    db: LocalSyncDatabase;
    limiter: BandwidthLimiter;
    logger?: DiagnosticLogger;
  }) {
    this.auth = params.auth;
    this.db = params.db;
    this.limiter = params.limiter;
    this.logger = params.logger;
  }

  abortJobTransfer(jobId: string): void {
    const ac = this.activeAbortControllers.get(jobId);
    if (ac) {
      ac.abort();
      this.activeAbortControllers.delete(jobId);
    }
  }

  private resolveUploadTargetUrl(relativeOrAbsoluteUrl: string): string {
    if (/^https?:\/\//i.test(relativeOrAbsoluteUrl)) return relativeOrAbsoluteUrl;
    return `${this.auth.getApiBaseUrl()}${relativeOrAbsoluteUrl.startsWith('/') ? '' : '/'}${relativeOrAbsoluteUrl}`;
  }

  private async putThrottledChunk(params: {
    jobId: string;
    url: string;
    headers: Record<string, string>;
    body: Buffer;
    includeBearer: boolean;
    signal: AbortSignal;
  }): Promise<Response> {
    // Throttle in bounded sub-slices (64 KB) for realistic bandwidth enforcement
    const sliceSize = 64 * 1024;
    for (let offset = 0; offset < params.body.byteLength; offset += sliceSize) {
      if (params.signal.aborted) {
        throw new Error('Upload cancelled by user');
      }
      const chunkLen = Math.min(sliceSize, params.body.byteLength - offset);
      await this.limiter.throttleBytes(chunkLen);
    }

    const reqHeaders: Record<string, string> = { ...params.headers };
    if (params.includeBearer) {
      const token = this.auth.getAccessToken();
      if (token) reqHeaders.Authorization = `Bearer ${token}`;
    }

    return fetch(this.resolveUploadTargetUrl(params.url), {
      method: 'PUT',
      headers: reqHeaders,
      body: new Uint8Array(params.body),
      signal: params.signal,
    });
  }

  /**
   * Executes or resumes either `optimized_preview` OR `source_copy` variant upload
   * for an UploadJobRecord, persisting multipart checkpoints cleanly in SQLite.
   */
  async uploadJobVariant(params: {
    job: UploadJobRecord;
    targetVariantType: 'optimized_preview' | 'source_copy';
    filePath: string;
    expectedSha256: string;
    mimeType: string;
    filename: string;
    multipartThresholdBytes: number;
    partSizeBytes: number;
  }): Promise<{ mediaId: string; duplicateDetected: boolean; completedAt: string }> {
    const ac = new AbortController();
    this.activeAbortControllers.set(params.job.id, ac);

    try {
      const stat = await fs.stat(params.filePath);
      const totalSize = stat.size;
      const useMultipart =
        params.targetVariantType === 'source_copy' && totalSize >= params.multipartThresholdBytes;

      const deviceId = this.auth.getState().device?.deviceId;
      const idempotencyKey = `dsk-${params.job.id}-${params.targetVariantType}-a${Math.floor(
        params.job.attemptCount / 5
      )}`;

      let sessionInit: UploadSessionInitResult | null = null;
      let resumeParts: MultipartPartCheckpoint[] = [...(params.job.multipartCheckpoints || [])];

      // Check existing session if recovering a partial transfer
      if (params.job.uploadSessionId) {
        try {
          const existingStatus = await this.auth.executeAuthorized((client) =>
            client.getUploadStatus(params.job.uploadSessionId!)
          );
          if (
            ['initialized', 'uploading'].includes(existingStatus.status) &&
            existingStatus.targetVariantType === params.targetVariantType &&
            new Date(existingStatus.expiresAt).getTime() > Date.now() + 15_000
          ) {
            // Re-init using same idempotencyKey to recover upload target cleanly
            sessionInit = await this.auth.executeAuthorized((client) =>
              client.initializeUpload({
                eventId: params.job.eventId,
                subEventId: params.job.subEventId ?? undefined,
                mediaId: params.job.mediaId ?? undefined,
                targetVariantType: params.targetVariantType,
                uploadSource: params.job.uploadSource,
                deviceId,
                mediaType: params.job.mediaType,
                originalFilename: params.filename,
                declaredMimeType: params.mimeType,
                declaredSizeBytes: totalSize,
                expectedSha256: params.expectedSha256,
                idempotencyKey,
                capturedAt: params.job.capturedAtIso ? new Date(params.job.capturedAtIso) : undefined,
                multipart: useMultipart,
              })
            );
          } else {
            resumeParts = [];
          }
        } catch {
          resumeParts = [];
        }
      }

      if (!sessionInit) {
        resumeParts = [];
        sessionInit = await this.auth.executeAuthorized((client) =>
          client.initializeUpload({
            eventId: params.job.eventId,
            subEventId: params.job.subEventId ?? undefined,
            mediaId: params.job.mediaId ?? undefined,
            targetVariantType: params.targetVariantType,
            uploadSource: params.job.uploadSource,
            deviceId,
            mediaType: params.job.mediaType,
            originalFilename: params.filename,
            declaredMimeType: params.mimeType,
            declaredSizeBytes: totalSize,
            expectedSha256: params.expectedSha256,
            idempotencyKey: `dsk-${params.job.id}-${params.targetVariantType}-${crypto.randomUUID().slice(0, 6)}`,
            capturedAt: params.job.capturedAtIso ? new Date(params.job.capturedAtIso) : undefined,
            multipart: useMultipart,
          })
        );
      }

      const activeState =
        params.targetVariantType === 'optimized_preview'
          ? 'uploading_preview'
          : params.job.mediaType === 'video'
            ? 'uploading_video'
            : 'uploading_original';

      this.db.transitionJob(params.job.id, activeState, {
        mediaId: sessionInit.mediaId,
        uploadSessionId: sessionInit.uploadId,
        variantType: params.targetVariantType,
        multipartUploadId: sessionInit.multipartUploadId ?? null,
        multipartCheckpoints: resumeParts,
      });

      const includeBearer = sessionInit.storageProvider === 'local';

      if (sessionInit.multipart && sessionInit.multipartUploadId) {
        const partSize = Math.max(1024 * 1024, Math.min(params.partSizeBytes, sessionInit.partSizeBytes || params.partSizeBytes));
        const totalParts = Math.max(1, Math.ceil(totalSize / partSize));
        const fh = await fs.open(params.filePath, 'r');
        try {
          let bytesUploadedSoFar = resumeParts.reduce((s, p) => s + p.sizeBytes, 0);
          for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
            const alreadyDone = resumeParts.find((p) => p.partNumber === partNumber);
            if (alreadyDone) continue;

            if (ac.signal.aborted) throw new Error('Upload cancelled by user');

            const start = (partNumber - 1) * partSize;
            const len = Math.min(partSize, totalSize - start);
            const buf = Buffer.allocUnsafe(len);
            let readTotal = 0;
            while (readTotal < len) {
              const { bytesRead } = await fh.read(buf, readTotal, len - readTotal, start + readTotal);
              if (bytesRead === 0) break;
              readTotal += bytesRead;
            }
            const chunk = readTotal === len ? buf : buf.subarray(0, readTotal);

            const target = await this.auth.executeAuthorized((client) =>
              client.requestMultipartPartTarget(sessionInit!.uploadId, partNumber)
            );
            const putRes = await this.putThrottledChunk({
              jobId: params.job.id,
              url: target.uploadUrl,
              headers: { 'Content-Type': 'application/octet-stream' },
              body: chunk,
              includeBearer,
              signal: ac.signal,
            });
            if (!putRes.ok) {
              const txt = await putRes.text().catch(() => '');
              throw new Error(`Part ${partNumber} upload failed (${putRes.status}): ${txt}`);
            }

            let etag = putRes.headers.get('etag') || `"part-${partNumber}"`;
            if (includeBearer) {
              try {
                const json = (await putRes.json()) as { data?: { etag?: string } };
                if (json?.data?.etag) etag = json.data.etag;
              } catch {
                // Keep header etag
              }
            }

            resumeParts.push({ partNumber, etag, sizeBytes: chunk.byteLength });
            bytesUploadedSoFar += chunk.byteLength;
            this.db.transitionJob(params.job.id, activeState, {
              uploadedBytes: bytesUploadedSoFar,
              multipartCheckpoints: resumeParts,
            });
          }
        } finally {
          await fh.close();
        }
      } else {
        const body = await fs.readFile(params.filePath);
        const putRes = await this.putThrottledChunk({
          jobId: params.job.id,
          url: sessionInit.uploadUrl,
          headers: sessionInit.requiredHeaders,
          body,
          includeBearer,
          signal: ac.signal,
        });
        if (!putRes.ok) {
          const txt = await putRes.text().catch(() => '');
          throw new Error(`Binary upload failed (${putRes.status}): ${txt}`);
        }
        this.db.transitionJob(params.job.id, activeState, {
          uploadedBytes: body.byteLength,
        });
      }

      const completed = await this.auth.executeAuthorized((client) =>
        client.completeUpload(sessionInit!.uploadId, {
          clientSha256: params.expectedSha256,
          parts:
            resumeParts.length > 0
              ? resumeParts.map((p) => ({ partNumber: p.partNumber, etag: p.etag }))
              : undefined,
        })
      );

      this.logger?.info('uploader', 'Completed variant upload cleanly', {
        jobId: params.job.id,
        mediaId: completed.media.id,
        variant: params.targetVariantType,
      });

      return {
        mediaId: completed.media.id,
        duplicateDetected: sessionInit.duplicateDetected || Boolean(completed.media.duplicateOfMediaId),
        completedAt: new Date().toISOString(),
      };
    } finally {
      this.activeAbortControllers.delete(params.job.id);
    }
  }
}
