import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { UploadSource } from '@spotmypic/shared-types';
import {
  DEFAULT_DESKTOP_SETTINGS,
  type DesktopSettingsConfig,
} from '../configuration/desktopConfig.js';
import type { DiagnosticLogger } from '../diagnostics/logger.js';

export type JobState =
  | 'detected'
  | 'waiting_for_file'
  | 'copying'
  | 'verifying'
  | 'staged'
  | 'generating_preview'
  | 'queued'
  | 'uploading_preview'
  | 'preview_uploaded'
  | 'uploading_original'
  | 'uploading_video'
  | 'completed'
  | 'retry_scheduled'
  | 'paused'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type ExistingFilePolicy = 'new_only' | 'import_existing_and_new';

export interface MonitoredFolderRecord {
  id: string;
  folderPath: string;
  studioId: string;
  eventId: string;
  eventTitle: string;
  subEventId: string | null;
  subEventTitle: string | null;
  uploadSource: UploadSource;
  recursive: boolean;
  allowPhoto: boolean;
  allowVideo: boolean;
  previewFirst: boolean;
  fullResUpload: boolean;
  existingPolicy: ExistingFilePolicy;
  allowedExtensions: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MultipartPartCheckpoint {
  partNumber: number;
  etag: string;
  sizeBytes: number;
}

export interface UploadJobRecord {
  id: string;
  studioId: string;
  eventId: string;
  eventTitle: string;
  subEventId: string | null;
  deviceId: string;
  folderId: string;
  uploadSource: UploadSource;
  sourceIdentity: string;
  sourcePath: string;
  originalFilename: string;
  sourceSizeBytes: number;
  sourceMtimeMs: number;
  capturedAtIso: string | null;
  sha256: string | null;
  stagingPath: string | null;
  previewPath: string | null;
  previewSha256: string | null;
  previewSizeBytes: number | null;
  thumbnailPath: string | null;
  mediaType: 'photo' | 'video';
  isRaw: boolean;
  previewFirst: boolean;
  fullResUpload: boolean;
  mediaId: string | null;
  uploadSessionId: string | null;
  variantType: 'optimized_preview' | 'source_copy';
  state: JobState;
  priority: number;
  attemptCount: number;
  uploadedBytes: number;
  multipartUploadId: string | null;
  multipartCheckpoints: MultipartPartCheckpoint[];
  lastError: string | null;
  nextRetryAt: number | null;
  isHistoricalImport: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UploadHistoryRecord {
  id: string;
  jobId: string;
  studioId: string;
  eventId: string;
  eventTitle: string;
  mediaId: string;
  originalFilename: string;
  mediaType: 'photo' | 'video';
  sourceSizeBytes: number;
  sha256: string;
  uploadedVariants: string[];
  verificationStatus: 'verified_sha256' | 'duplicate_skipped';
  completedAt: string;
}

export interface TrackedCacheObjectRecord {
  cachePath: string;
  jobId: string;
  kind: 'staging' | 'preview' | 'thumbnail' | 'proxy';
  sizeBytes: number;
  createdAt: string;
}

const VALID_STATE_TRANSITIONS: Record<JobState, readonly JobState[]> = {
  detected: ['waiting_for_file', 'copying', 'paused', 'cancelled', 'failed'],
  waiting_for_file: ['copying', 'retry_scheduled', 'paused', 'cancelled', 'failed', 'expired'],
  copying: ['waiting_for_file', 'verifying', 'staged', 'retry_scheduled', 'paused', 'cancelled', 'failed'],
  verifying: ['waiting_for_file', 'staged', 'generating_preview', 'queued', 'completed', 'retry_scheduled', 'paused', 'failed'],
  staged: ['waiting_for_file', 'generating_preview', 'queued', 'paused', 'cancelled', 'failed'],
  generating_preview: ['waiting_for_file', 'staged', 'queued', 'uploading_preview', 'uploading_original', 'uploading_video', 'paused', 'failed'],
  queued: ['waiting_for_file', 'uploading_preview', 'uploading_original', 'uploading_video', 'retry_scheduled', 'paused', 'cancelled', 'failed'],
  uploading_preview: ['waiting_for_file', 'queued', 'preview_uploaded', 'completed', 'retry_scheduled', 'paused', 'cancelled', 'failed', 'expired'],
  preview_uploaded: ['waiting_for_file', 'queued', 'uploading_original', 'completed', 'retry_scheduled', 'paused', 'cancelled', 'failed'],
  uploading_original: ['waiting_for_file', 'queued', 'preview_uploaded', 'completed', 'retry_scheduled', 'paused', 'cancelled', 'failed', 'expired'],
  uploading_video: ['waiting_for_file', 'queued', 'completed', 'retry_scheduled', 'paused', 'cancelled', 'failed', 'expired'],
  retry_scheduled: ['waiting_for_file', 'copying', 'queued', 'preview_uploaded', 'paused', 'cancelled', 'failed'],
  paused: ['queued', 'copying', 'cancelled', 'failed'],
  expired: ['queued', 'cancelled', 'failed'],
  failed: ['queued', 'copying', 'cancelled'],
  cancelled: [],
  completed: [],
};

export class LocalSyncDatabase {
  readonly dbPath: string;
  private db!: DatabaseSync;
  private readonly logger?: DiagnosticLogger;
  recoveryPerformed = false;

  constructor(databaseDir: string, logger?: DiagnosticLogger) {
    fs.mkdirSync(databaseDir, { recursive: true });
    this.dbPath = path.join(path.resolve(databaseDir), 'lumina-sync.sqlite');
    this.logger = logger;
    this.openAndMigrate();
  }

  private openAndMigrate(): void {
    try {
      this.db = new DatabaseSync(this.dbPath);
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA foreign_keys = ON;');
      const integrity = this.db.prepare('PRAGMA integrity_check;').get() as
        | { integrity_check?: string }
        | undefined;
      if (integrity?.integrity_check && integrity.integrity_check !== 'ok') {
        throw new Error(`SQLite integrity check failed: ${integrity.integrity_check}`);
      }
      this.ensureSchema();
    } catch (err) {
      // Corrupt SQLite recovery: quarantine broken DB file without touching ANY photographer originals!
      try {
        this.db?.close();
      } catch {
        // Ignore close error
      }
      if (fs.existsSync(this.dbPath)) {
        const corruptBackup = `${this.dbPath}.corrupt-${Date.now()}`;
        fs.renameSync(this.dbPath, corruptBackup);
      }
      this.recoveryPerformed = true;
      this.logger?.error('sqlite', 'Recovered from corrupt local database by reinitializing clean DB', {
        error: (err as Error).message,
      });
      this.db = new DatabaseSync(this.dbPath);
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA foreign_keys = ON;');
      this.ensureSchema();
    }
  }

  private ensureSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS monitored_folders (
        id TEXT PRIMARY KEY,
        folder_path TEXT NOT NULL UNIQUE,
        studio_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        event_title TEXT NOT NULL,
        sub_event_id TEXT,
        sub_event_title TEXT,
        upload_source TEXT NOT NULL,
        recursive INTEGER NOT NULL DEFAULT 1,
        allow_photo INTEGER NOT NULL DEFAULT 1,
        allow_video INTEGER NOT NULL DEFAULT 1,
        preview_first INTEGER NOT NULL DEFAULT 1,
        full_res_upload INTEGER NOT NULL DEFAULT 1,
        existing_policy TEXT NOT NULL DEFAULT 'new_only',
        allowed_extensions TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS upload_jobs (
        id TEXT PRIMARY KEY,
        studio_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        event_title TEXT NOT NULL,
        sub_event_id TEXT,
        device_id TEXT NOT NULL,
        folder_id TEXT NOT NULL,
        upload_source TEXT NOT NULL,
        source_identity TEXT NOT NULL,
        source_path TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        source_size_bytes INTEGER NOT NULL,
        source_mtime_ms INTEGER NOT NULL,
        captured_at_iso TEXT,
        sha256 TEXT,
        staging_path TEXT,
        preview_path TEXT,
        preview_sha256 TEXT,
        preview_size_bytes INTEGER,
        thumbnail_path TEXT,
        media_type TEXT NOT NULL,
        is_raw INTEGER NOT NULL DEFAULT 0,
        preview_first INTEGER NOT NULL DEFAULT 1,
        full_res_upload INTEGER NOT NULL DEFAULT 1,
        media_id TEXT,
        upload_session_id TEXT,
        variant_type TEXT NOT NULL DEFAULT 'optimized_preview',
        state TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 2,
        attempt_count INTEGER NOT NULL DEFAULT 0,
        uploaded_bytes INTEGER NOT NULL DEFAULT 0,
        multipart_upload_id TEXT,
        multipart_checkpoints TEXT NOT NULL DEFAULT '[]',
        last_error TEXT,
        next_retry_at INTEGER,
        is_historical_import INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_jobs_state_prio ON upload_jobs(state, priority, created_at);
      CREATE INDEX IF NOT EXISTS idx_jobs_event_sha ON upload_jobs(studio_id, event_id, sha256);
      CREATE INDEX IF NOT EXISTS idx_jobs_folder_source ON upload_jobs(folder_id, source_path, source_mtime_ms, source_size_bytes);

      CREATE TABLE IF NOT EXISTS upload_history (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL UNIQUE,
        studio_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        event_title TEXT NOT NULL,
        media_id TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        media_type TEXT NOT NULL,
        source_size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        uploaded_variants TEXT NOT NULL DEFAULT '[]',
        verification_status TEXT NOT NULL,
        completed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tracked_cache_objects (
        cache_path TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `);
  }

  withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const res = fn();
      this.db.exec('COMMIT;');
      return res;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  getSettings(): DesktopSettingsConfig {
    const row = this.db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .get('desktop_settings') as { value_json?: string } | undefined;
    if (!row?.value_json) return { ...DEFAULT_DESKTOP_SETTINGS };
    try {
      return { ...DEFAULT_DESKTOP_SETTINGS, ...JSON.parse(row.value_json) };
    } catch {
      return { ...DEFAULT_DESKTOP_SETTINGS };
    }
  }

  saveSettings(partial: Partial<DesktopSettingsConfig>): DesktopSettingsConfig {
    const merged = { ...this.getSettings(), ...partial };
    this.db
      .prepare('INSERT OR REPLACE INTO app_settings (key, value_json) VALUES (?, ?)')
      .run('desktop_settings', JSON.stringify(merged));
    return merged;
  }

  listFolders(): MonitoredFolderRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM monitored_folders ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      folderPath: String(r.folder_path),
      studioId: String(r.studio_id),
      eventId: String(r.event_id),
      eventTitle: String(r.event_title),
      subEventId: r.sub_event_id ? String(r.sub_event_id) : null,
      subEventTitle: r.sub_event_title ? String(r.sub_event_title) : null,
      uploadSource: r.upload_source as UploadSource,
      recursive: Boolean(r.recursive),
      allowPhoto: Boolean(r.allow_photo),
      allowVideo: Boolean(r.allow_video),
      previewFirst: Boolean(r.preview_first),
      fullResUpload: Boolean(r.full_res_upload),
      existingPolicy: r.existing_policy as ExistingFilePolicy,
      allowedExtensions: JSON.parse(String(r.allowed_extensions || '[]')),
      enabled: Boolean(r.enabled),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  upsertFolder(input: Omit<MonitoredFolderRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): MonitoredFolderRecord {
    const now = new Date().toISOString();
    const id = input.id || `fld_${crypto.randomUUID().slice(0, 12)}`;
    const existing = this.db
      .prepare('SELECT id, created_at FROM monitored_folders WHERE folder_path = ? OR id = ?')
      .get(input.folderPath, id) as { id?: string; created_at?: string } | undefined;

    const finalId = existing?.id || id;
    const createdAt = existing?.created_at || now;

    this.db
      .prepare(
        `INSERT OR REPLACE INTO monitored_folders (
          id, folder_path, studio_id, event_id, event_title, sub_event_id, sub_event_title,
          upload_source, recursive, allow_photo, allow_video, preview_first, full_res_upload,
          existing_policy, allowed_extensions, enabled, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        finalId,
        input.folderPath,
        input.studioId,
        input.eventId,
        input.eventTitle,
        input.subEventId,
        input.subEventTitle,
        input.uploadSource,
        input.recursive ? 1 : 0,
        input.allowPhoto ? 1 : 0,
        input.allowVideo ? 1 : 0,
        input.previewFirst ? 1 : 0,
        input.fullResUpload ? 1 : 0,
        input.existingPolicy,
        JSON.stringify(input.allowedExtensions || []),
        input.enabled ? 1 : 0,
        createdAt,
        now
      );

    return this.listFolders().find((f) => f.id === finalId)!;
  }

  removeFolderConfigOnly(folderId: string): boolean {
    const info = this.db.prepare('DELETE FROM monitored_folders WHERE id = ?').run(folderId);
    return Number(info.changes) > 0;
  }

  private mapJobRow(r: Record<string, unknown>): UploadJobRecord {
    return {
      id: String(r.id),
      studioId: String(r.studio_id),
      eventId: String(r.event_id),
      eventTitle: String(r.event_title),
      subEventId: r.sub_event_id ? String(r.sub_event_id) : null,
      deviceId: String(r.device_id),
      folderId: String(r.folder_id),
      uploadSource: r.upload_source as UploadSource,
      sourceIdentity: String(r.source_identity),
      sourcePath: String(r.source_path),
      originalFilename: String(r.original_filename),
      sourceSizeBytes: Number(r.source_size_bytes),
      sourceMtimeMs: Number(r.source_mtime_ms),
      capturedAtIso: r.captured_at_iso ? String(r.captured_at_iso) : null,
      sha256: r.sha256 ? String(r.sha256) : null,
      stagingPath: r.staging_path ? String(r.staging_path) : null,
      previewPath: r.preview_path ? String(r.preview_path) : null,
      previewSha256: r.preview_sha256 ? String(r.preview_sha256) : null,
      previewSizeBytes: r.preview_size_bytes !== null && r.preview_size_bytes !== undefined ? Number(r.preview_size_bytes) : null,
      thumbnailPath: r.thumbnail_path ? String(r.thumbnail_path) : null,
      mediaType: r.media_type as 'photo' | 'video',
      isRaw: Boolean(r.is_raw),
      previewFirst: Boolean(r.preview_first),
      fullResUpload: Boolean(r.full_res_upload),
      mediaId: r.media_id ? String(r.media_id) : null,
      uploadSessionId: r.upload_session_id ? String(r.upload_session_id) : null,
      variantType: (r.variant_type as 'optimized_preview' | 'source_copy') || 'optimized_preview',
      state: r.state as JobState,
      priority: Number(r.priority),
      attemptCount: Number(r.attempt_count),
      uploadedBytes: Number(r.uploaded_bytes),
      multipartUploadId: r.multipart_upload_id ? String(r.multipart_upload_id) : null,
      multipartCheckpoints: JSON.parse(String(r.multipart_checkpoints || '[]')),
      lastError: r.last_error ? String(r.last_error) : null,
      nextRetryAt: r.next_retry_at !== null && r.next_retry_at !== undefined ? Number(r.next_retry_at) : null,
      isHistoricalImport: Boolean(r.is_historical_import),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  createJob(input: Omit<UploadJobRecord, 'createdAt' | 'updatedAt'>): UploadJobRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO upload_jobs (
          id, studio_id, event_id, event_title, sub_event_id, device_id, folder_id,
          upload_source, source_identity, source_path, original_filename,
          source_size_bytes, source_mtime_ms, captured_at_iso, sha256,
          staging_path, preview_path, preview_sha256, preview_size_bytes, thumbnail_path,
          media_type, is_raw, preview_first, full_res_upload, media_id, upload_session_id,
          variant_type, state, priority, attempt_count, uploaded_bytes,
          multipart_upload_id, multipart_checkpoints, last_error, next_retry_at,
          is_historical_import, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?
        )`
      )
      .run(
        input.id,
        input.studioId,
        input.eventId,
        input.eventTitle,
        input.subEventId,
        input.deviceId,
        input.folderId,
        input.uploadSource,
        input.sourceIdentity,
        input.sourcePath,
        input.originalFilename,
        input.sourceSizeBytes,
        input.sourceMtimeMs,
        input.capturedAtIso,
        input.sha256,
        input.stagingPath,
        input.previewPath,
        input.previewSha256,
        input.previewSizeBytes,
        input.thumbnailPath,
        input.mediaType,
        input.isRaw ? 1 : 0,
        input.previewFirst ? 1 : 0,
        input.fullResUpload ? 1 : 0,
        input.mediaId,
        input.uploadSessionId,
        input.variantType,
        input.state,
        input.priority,
        input.attemptCount,
        input.uploadedBytes,
        input.multipartUploadId,
        JSON.stringify(input.multipartCheckpoints || []),
        input.lastError,
        input.nextRetryAt,
        input.isHistoricalImport ? 1 : 0,
        now,
        now
      );
    return this.getJobById(input.id)!;
  }

  getJobById(jobId: string): UploadJobRecord | null {
    const row = this.db.prepare('SELECT * FROM upload_jobs WHERE id = ?').get(jobId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapJobRow(row) : null;
  }

  hasKnownJobForSourceSnapshot(
    folderId: string,
    sourcePath: string,
    mtimeMs: number,
    sizeBytes: number
  ): boolean {
    const row = this.db
      .prepare(
        `SELECT id FROM upload_jobs
         WHERE folder_id = ? AND source_path = ? AND source_mtime_ms = ? AND source_size_bytes = ?
         AND state != 'cancelled'
         LIMIT 1`
      )
      .get(folderId, sourcePath, mtimeMs, sizeBytes);
    return Boolean(row);
  }

  findExistingByShaInEvent(studioId: string, eventId: string, sha256: string, excludeJobId?: string): UploadJobRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM upload_jobs
         WHERE studio_id = ? AND event_id = ? AND sha256 = ? AND id != ?
         AND state IN ('queued', 'uploading_preview', 'preview_uploaded', 'uploading_original', 'uploading_video', 'completed')
         LIMIT 1`
      )
      .get(studioId, eventId, sha256, excludeJobId || '') as Record<string, unknown> | undefined;
    return row ? this.mapJobRow(row) : null;
  }

  transitionJob(
    jobId: string,
    nextState: JobState,
    patch: Partial<Omit<UploadJobRecord, 'id' | 'state' | 'createdAt' | 'updatedAt'>> = {}
  ): UploadJobRecord {
    return this.withTransaction(() => {
      const current = this.getJobById(jobId);
      if (!current) {
        throw new Error(`Upload job "${jobId}" not found.`);
      }
      if (current.state !== nextState) {
        const allowed = VALID_STATE_TRANSITIONS[current.state] ?? [];
        if (!allowed.includes(nextState)) {
          throw new Error(
            `Invalid upload job state transition: ${current.state} -> ${nextState}`
          );
        }
      }

      const merged = { ...current, ...patch, state: nextState };
      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE upload_jobs SET
            sub_event_id = ?, sha256 = ?, staging_path = ?, preview_path = ?,
            preview_sha256 = ?, preview_size_bytes = ?, thumbnail_path = ?,
            media_id = ?, upload_session_id = ?, variant_type = ?, state = ?,
            priority = ?, attempt_count = ?, uploaded_bytes = ?, multipart_upload_id = ?,
            multipart_checkpoints = ?, last_error = ?, next_retry_at = ?, updated_at = ?
          WHERE id = ?`
        )
        .run(
          merged.subEventId,
          merged.sha256,
          merged.stagingPath,
          merged.previewPath,
          merged.previewSha256,
          merged.previewSizeBytes,
          merged.thumbnailPath,
          merged.mediaId,
          merged.uploadSessionId,
          merged.variantType,
          merged.state,
          merged.priority,
          merged.attemptCount,
          merged.uploadedBytes,
          merged.multipartUploadId,
          JSON.stringify(merged.multipartCheckpoints || []),
          merged.lastError,
          merged.nextRetryAt,
          now,
          jobId
        );
      return this.getJobById(jobId)!;
    });
  }

  listJobs(limit = 200): UploadJobRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM upload_jobs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapJobRow(r));
  }

  listRecoverableJobs(): UploadJobRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM upload_jobs
         WHERE state NOT IN ('completed', 'cancelled', 'failed')
         ORDER BY priority ASC, created_at ASC`
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapJobRow(r));
  }

  listReadyQueueJobs(nowMs = Date.now()): UploadJobRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM upload_jobs
         WHERE state IN ('queued', 'preview_uploaded')
           OR (state = 'retry_scheduled' AND (next_retry_at IS NULL OR next_retry_at <= ?))
         ORDER BY priority ASC, created_at ASC`
      )
      .all(nowMs) as Record<string, unknown>[];
    return rows.map((r) => this.mapJobRow(r));
  }

  registerCacheObject(record: Omit<TrackedCacheObjectRecord, 'createdAt'>): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO tracked_cache_objects (cache_path, job_id, kind, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        path.resolve(record.cachePath),
        record.jobId,
        record.kind,
        record.sizeBytes,
        new Date().toISOString()
      );
  }

  unregisterCacheObject(cachePath: string): void {
    this.db.prepare('DELETE FROM tracked_cache_objects WHERE cache_path = ?').run(path.resolve(cachePath));
  }

  isCachePathTrackedForCompletedOrCancelled(cachePath: string): { safeToDelete: boolean; jobState?: JobState } {
    const tracked = this.db
      .prepare('SELECT job_id FROM tracked_cache_objects WHERE cache_path = ?')
      .get(path.resolve(cachePath)) as { job_id?: string } | undefined;
    if (!tracked?.job_id) {
      return { safeToDelete: false };
    }
    const job = this.getJobById(tracked.job_id);
    if (!job) return { safeToDelete: true };
    return {
      safeToDelete: ['completed', 'cancelled'].includes(job.state),
      jobState: job.state,
    };
  }

  listCleanableCacheObjects(): TrackedCacheObjectRecord[] {
    const rows = this.db
      .prepare(
        `SELECT t.* FROM tracked_cache_objects t
         JOIN upload_jobs j ON j.id = t.job_id
         WHERE j.state IN ('completed', 'cancelled')`
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      cachePath: String(r.cache_path),
      jobId: String(r.job_id),
      kind: r.kind as TrackedCacheObjectRecord['kind'],
      sizeBytes: Number(r.size_bytes),
      createdAt: String(r.created_at),
    }));
  }

  recordHistory(entry: UploadHistoryRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO upload_history (
          id, job_id, studio_id, event_id, event_title, media_id,
          original_filename, media_type, source_size_bytes, sha256,
          uploaded_variants, verification_status, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.jobId,
        entry.studioId,
        entry.eventId,
        entry.eventTitle,
        entry.mediaId,
        entry.originalFilename,
        entry.mediaType,
        entry.sourceSizeBytes,
        entry.sha256,
        JSON.stringify(entry.uploadedVariants),
        entry.verificationStatus,
        entry.completedAt
      );
  }

  listHistory(limit = 200): UploadHistoryRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM upload_history ORDER BY completed_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      jobId: String(r.job_id),
      studioId: String(r.studio_id),
      eventId: String(r.event_id),
      eventTitle: String(r.event_title),
      mediaId: String(r.media_id),
      originalFilename: String(r.original_filename),
      mediaType: r.media_type as 'photo' | 'video',
      sourceSizeBytes: Number(r.source_size_bytes),
      sha256: String(r.sha256),
      uploadedVariants: JSON.parse(String(r.uploaded_variants || '[]')),
      verificationStatus: r.verification_status as UploadHistoryRecord['verificationStatus'],
      completedAt: String(r.completed_at),
    }));
  }

  getStats(): {
    detected: number;
    pending: number;
    completed: number;
    failed: number;
    uploadedBytes: number;
    healthy: boolean;
  } {
    const check = this.db.prepare('PRAGMA integrity_check;').get() as
      | { integrity_check?: string }
      | undefined;
    const rows = this.db
      .prepare('SELECT state, COUNT(*) as cnt, COALESCE(SUM(uploaded_bytes), 0) as bytes FROM upload_jobs GROUP BY state')
      .all() as { state: JobState; cnt: number; bytes: number }[];

    let detected = 0;
    let pending = 0;
    let completed = 0;
    let failed = 0;
    let uploadedBytes = 0;

    for (const r of rows) {
      detected += Number(r.cnt);
      uploadedBytes += Number(r.bytes);
      if (r.state === 'completed') completed += Number(r.cnt);
      else if (r.state === 'failed') failed += Number(r.cnt);
      else if (r.state !== 'cancelled') pending += Number(r.cnt);
    }

    return {
      detected,
      pending,
      completed,
      failed,
      uploadedBytes,
      healthy: check?.integrity_check === 'ok',
    };
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // Already closed
    }
  }
}
