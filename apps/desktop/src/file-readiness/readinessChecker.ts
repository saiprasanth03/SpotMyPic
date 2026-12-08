import path from 'node:path';
import {
  IGNORED_EXTENSION_SET,
  IGNORED_FILENAME_PREFIXES,
  SUPPORTED_PHOTO_EXTENSIONS,
  SUPPORTED_RAW_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '../configuration/desktopConfig.js';
import type { SourceReader } from '../source-reader/sourceReader.js';

export interface CandidateObservation {
  lastSize: number;
  lastMtimeMs: number;
  firstSeenAt: number;
  stableSinceAt: number;
  attempts: number;
}

export interface ReadinessEvaluation {
  status: 'ready' | 'waiting' | 'ignored' | 'timeout' | 'missing';
  reason?: string;
  mediaType?: 'photo' | 'video';
  isRaw?: boolean;
  sizeBytes?: number;
  mtimeMs?: number;
  sourceIdentity?: string;
  capturedAtIso?: string;
}

export function classifyFilenameForSync(
  filePath: string,
  options: { allowPhoto: boolean; allowVideo: boolean; allowedExtensions?: string[] }
): { eligible: boolean; mediaType?: 'photo' | 'video'; isRaw?: boolean; reason?: string } {
  const base = path.basename(filePath);
  const lowerBase = base.toLowerCase();
  if (!base || IGNORED_FILENAME_PREFIXES.some((pfx) => lowerBase.startsWith(pfx))) {
    return { eligible: false, reason: 'Temporary or hidden prefix ignored' };
  }

  const ext = path.extname(lowerBase);
  if (!ext || IGNORED_EXTENSION_SET.has(ext)) {
    return { eligible: false, reason: `Ignored non-media extension "${ext || 'none'}"` };
  }

  if (options.allowedExtensions && options.allowedExtensions.length > 0) {
    const normalized = options.allowedExtensions.map((e) =>
      e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`
    );
    if (!normalized.includes(ext)) {
      return { eligible: false, reason: `Extension "${ext}" disabled by folder policy` };
    }
  }

  const isRaw = SUPPORTED_RAW_EXTENSIONS.has(ext);
  if (SUPPORTED_PHOTO_EXTENSIONS.has(ext) || isRaw) {
    if (!options.allowPhoto) {
      return { eligible: false, reason: 'Photo uploads disabled for this folder' };
    }
    return { eligible: true, mediaType: 'photo', isRaw };
  }

  if (SUPPORTED_VIDEO_EXTENSIONS.has(ext)) {
    if (!options.allowVideo) {
      return { eligible: false, reason: 'Video uploads disabled for this folder' };
    }
    return { eligible: true, mediaType: 'video', isRaw: false };
  }

  return { eligible: false, reason: `Unsupported file extension "${ext}"` };
}

export class FileReadinessChecker {
  private readonly observations = new Map<string, CandidateObservation>();
  private readonly sourceReader: SourceReader;

  constructor(sourceReader: SourceReader) {
    this.sourceReader = sourceReader;
  }

  clearPath(filePath: string): void {
    this.observations.delete(filePath);
  }

  async evaluate(params: {
    filePath: string;
    approvedRoots: string[];
    allowPhoto: boolean;
    allowVideo: boolean;
    allowedExtensions?: string[];
    stableIntervalMs: number;
    maxWaitMs: number;
  }): Promise<ReadinessEvaluation> {
    const cls = classifyFilenameForSync(params.filePath, {
      allowPhoto: params.allowPhoto,
      allowVideo: params.allowVideo,
      allowedExtensions: params.allowedExtensions,
    });
    if (!cls.eligible || !cls.mediaType) {
      this.observations.delete(params.filePath);
      return { status: 'ignored', reason: cls.reason };
    }

    let stats;
    try {
      stats = await this.sourceReader.readSourceStats(params.filePath, params.approvedRoots);
    } catch {
      this.observations.delete(params.filePath);
      return { status: 'missing', reason: 'Source file disappeared or could not be accessed read-only.' };
    }

    const now = Date.now();
    const prev = this.observations.get(params.filePath);

    if (stats.sizeBytes <= 0) {
      const firstSeen = prev?.firstSeenAt ?? now;
      this.observations.set(params.filePath, {
        lastSize: 0,
        lastMtimeMs: stats.mtimeMs,
        firstSeenAt: firstSeen,
        stableSinceAt: now,
        attempts: (prev?.attempts ?? 0) + 1,
      });
      if (now - firstSeen > params.maxWaitMs) {
        this.observations.delete(params.filePath);
        return { status: 'timeout', reason: 'File remained 0 bytes past maximum readiness wait policy.' };
      }
      return { status: 'waiting', reason: 'File is still 0 bytes (writer initializing).' };
    }

    if (!prev || prev.lastSize !== stats.sizeBytes || prev.lastMtimeMs !== stats.mtimeMs) {
      const firstSeen = prev?.firstSeenAt ?? now;
      this.observations.set(params.filePath, {
        lastSize: stats.sizeBytes,
        lastMtimeMs: stats.mtimeMs,
        firstSeenAt: firstSeen,
        stableSinceAt: now,
        attempts: (prev?.attempts ?? 0) + 1,
      });
      if (now - firstSeen > params.maxWaitMs) {
        this.observations.delete(params.filePath);
        return { status: 'timeout', reason: 'File kept changing past maximum wait timeout.' };
      }
      return { status: 'waiting', reason: 'Waiting for file size and mtime stability.' };
    }

    const elapsedStable = now - prev.stableSinceAt;
    if (elapsedStable < params.stableIntervalMs) {
      if (now - prev.firstSeenAt > params.maxWaitMs) {
        this.observations.delete(params.filePath);
        return { status: 'timeout', reason: 'Readiness check exceeded max wait interval.' };
      }
      return { status: 'waiting', reason: `Stabilizing (${elapsedStable}/${params.stableIntervalMs}ms)` };
    }

    // Confirm read-only open succeeds cleanly (catches exclusive write locks on Windows)
    try {
      const hdr = await this.sourceReader.verifyReadableOnlyHeader(params.filePath, params.approvedRoots);
      if (hdr.byteLength < 4) {
        return { status: 'waiting', reason: 'Waiting for minimum media header bytes.' };
      }
    } catch {
      if (now - prev.firstSeenAt > params.maxWaitMs) {
        this.observations.delete(params.filePath);
        return { status: 'timeout', reason: 'Source file remained exclusively locked past max wait.' };
      }
      return { status: 'waiting', reason: 'Source file temporarily locked by external writer.' };
    }

    this.observations.delete(params.filePath);
    return {
      status: 'ready',
      mediaType: cls.mediaType,
      isRaw: cls.isRaw,
      sizeBytes: stats.sizeBytes,
      mtimeMs: stats.mtimeMs,
      sourceIdentity: stats.sourceIdentity,
      capturedAtIso: stats.capturedAtIso,
    };
  }
}
