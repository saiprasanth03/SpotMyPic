import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type {
  DesktopSettingsConfig,
} from '../configuration/desktopConfig.js';
import type {
  DeviceAuthorizedEventDto,
  StorageUsageSummary,
  StudioDeviceSummary,
  UploadSource,
} from '@spotmypic/shared-types';
import {
  DeviceAuthManager,
  type SecretCipherAdapter,
} from '../device-auth/deviceAuthManager.js';
import { DiagnosticLogger } from '../diagnostics/logger.js';
import { FileReadinessChecker } from '../file-readiness/readinessChecker.js';
import {
  MultiFolderWatcher,
  type ExistingFilesScanSummary,
} from '../file-watchers/folderWatcher.js';
import {
  LocalSyncDatabase,
  type ExistingFilePolicy,
  type MonitoredFolderRecord,
  type UploadHistoryRecord,
  type UploadJobRecord,
} from '../local-database/localDb.js';
import {
  DesktopMediaProcessor,
  detectDesktopVideoBinaries,
} from '../media-processing/localProcessor.js';
import { CrashRecoveryService } from '../recovery/crashRecovery.js';
import {
  SourceChangedDuringCopyError,
  SourceReader,
} from '../source-reader/sourceReader.js';
import { WorkspaceManager } from '../staging/workspaceManager.js';
import {
  BandwidthLimiter,
  ResumableUploader,
} from '../upload-client/resumableUploader.js';
import { UploadQueueScheduler } from '../upload-queue/uploadQueueScheduler.js';

export interface DesktopDashboardSnapshot {
  authenticated: boolean;
  revokedReason: string | null;
  osSecureStorage: boolean;
  originalFileProtectionLocked: true;
  device: StudioDeviceSummary | null;
  actor: ReturnType<DeviceAuthManager['getState']>['actor'];
  syncStatus: 'idle' | 'syncing' | 'paused' | 'offline' | 'revoked' | 'disk_paused';
  offline: boolean;
  paused: boolean;
  diskPausedReason: string | null;
  stats: {
    detected: number;
    pending: number;
    completed: number;
    failed: number;
    uploadedBytes: number;
    transferSpeedBytesPerSec: number;
    cacheUsedBytes: number;
    freeDiskBytes: number;
    dbHealthy: boolean;
    recoveryPerformed: boolean;
  };
  folders: Array<MonitoredFolderRecord & { accessible: boolean }>;
  jobs: UploadJobRecord[];
  history: UploadHistoryRecord[];
  settings: DesktopSettingsConfig;
  storageQuota: StorageUsageSummary | null;
  diagnosticsMeta: {
    appVersion: string;
    platform: string;
    arch: string;
    ffmpegAvailable: boolean;
    ffprobeAvailable: boolean;
    sharpAvailable: boolean;
    sqliteHealthy: boolean;
    logsDir: string;
  };
}

export class DesktopSyncEngine {
  readonly workspace: WorkspaceManager;
  readonly logger: DiagnosticLogger;
  readonly db: LocalSyncDatabase;
  readonly auth: DeviceAuthManager;
  readonly sourceReader: SourceReader;
  readonly readiness: FileReadinessChecker;
  readonly processor: DesktopMediaProcessor;
  readonly watcher: MultiFolderWatcher;
  readonly limiter: BandwidthLimiter;
  readonly uploader: ResumableUploader;
  readonly scheduler: UploadQueueScheduler;
  readonly recovery: CrashRecoveryService;

  private readinessQueue = new Map<string, { folder: MonitoredFolderRecord; filePath: string; isHistorical: boolean }>();
  private readinessTimer: NodeJS.Timeout | null = null;
  private processingActive = 0;
  private diskPausedReason: string | null = null;
  private cachedStorageQuota: StorageUsageSummary | null = null;
  private listeners = new Set<(snap: DesktopDashboardSnapshot) => void>();

  constructor(params: {
    appDataRoot: string;
    apiBaseUrl?: string;
    cipher?: SecretCipherAdapter;
  }) {
    this.workspace = new WorkspaceManager(params.appDataRoot);
    this.workspace.ensureWorkspaceDirsSync();
    this.logger = new DiagnosticLogger(this.workspace.dirs.logsDir);
    this.db = new LocalSyncDatabase(this.workspace.dirs.databaseDir, this.logger);
    const settings = this.db.getSettings();
    const effectiveApiUrl = params.apiBaseUrl ?? settings.apiBaseUrl;
    if (params.apiBaseUrl && params.apiBaseUrl !== settings.apiBaseUrl) {
      this.db.saveSettings({ apiBaseUrl: params.apiBaseUrl });
    }

    this.auth = new DeviceAuthManager({
      appDataRoot: this.workspace.dirs.appDataRoot,
      apiBaseUrl: effectiveApiUrl,
      cipher: params.cipher,
      logger: this.logger,
    });
    this.sourceReader = new SourceReader(this.workspace, this.logger);
    this.readiness = new FileReadinessChecker(this.sourceReader);
    this.processor = new DesktopMediaProcessor(this.logger);
    this.watcher = new MultiFolderWatcher(this.logger);
    this.limiter = new BandwidthLimiter();
    this.uploader = new ResumableUploader({
      auth: this.auth,
      db: this.db,
      limiter: this.limiter,
      logger: this.logger,
    });
    this.scheduler = new UploadQueueScheduler({
      db: this.db,
      auth: this.auth,
      uploader: this.uploader,
      workspace: this.workspace,
      logger: this.logger,
    });
    this.recovery = new CrashRecoveryService({
      db: this.db,
      workspace: this.workspace,
      auth: this.auth,
      logger: this.logger,
    });

    this.watcher.setCandidateHandler((folder, filePath, isHistorical) => {
      this.enqueueCandidate(folder, filePath, isHistorical);
    });
    this.scheduler.setOnStateChanged(() => {
      void this.emitSnapshot();
    });
  }

  onSnapshot(listener: (snap: DesktopDashboardSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async emitSnapshot(): Promise<void> {
    if (this.listeners.size === 0) return;
    const snap = await this.getDashboardSnapshot();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch {
        // Ignore closed renderer webContents
      }
    }
  }

  async initialize(): Promise<void> {
    await this.auth.loadStoredSession();
    await this.recovery.recoverOnStartup();

    if (this.auth.getState().authenticated) {
      this.auth.startHeartbeatLoop(() => ({
        activeEventId: this.db.listFolders().find((f) => f.enabled)?.eventId ?? null,
        pendingUploadCount: this.db.getStats().pending,
      }));
      await this.refreshRemoteUsage().catch(() => {});
    }

    for (const folder of this.db.listFolders()) {
      if (folder.enabled) {
        await this.watcher.startFolder(folder, false);
      }
    }

    this.scheduler.start();
    this.startReadinessWorker();
    void this.emitSnapshot();
  }

  async shutdown(): Promise<void> {
    this.auth.stopHeartbeatLoop();
    if (this.readinessTimer) {
      clearInterval(this.readinessTimer);
      this.readinessTimer = null;
    }
    this.scheduler.stop();
    await this.watcher.stopAll();
    this.db.close();
  }

  async refreshRemoteUsage(): Promise<void> {
    if (!this.auth.getState().authenticated) return;
    try {
      const res = await this.auth.fetchStorageUsage();
      this.cachedStorageQuota = res.storage;
    } catch {
      // Offline-safe
    }
  }

  async fetchAuthorizedEvents(): Promise<{
    events: DeviceAuthorizedEventDto[];
    canUploadPhoto: boolean;
    canUploadVideo: boolean;
  }> {
    return this.auth.fetchAuthorizedEvents();
  }

  async scanFolderBeforeAdd(params: {
    folderPath: string;
    recursive: boolean;
    allowPhoto: boolean;
    allowVideo: boolean;
    allowedExtensions?: string[];
  }): Promise<ExistingFilesScanSummary> {
    this.workspace.validateSourceFolderCandidate(params.folderPath);
    return this.watcher.scanExistingFolderSummary(params);
  }

  async addOrUpdateMonitoredFolder(params: {
    id?: string;
    folderPath: string;
    eventId: string;
    eventTitle: string;
    subEventId?: string | null;
    subEventTitle?: string | null;
    uploadSource: UploadSource;
    recursive: boolean;
    allowPhoto: boolean;
    allowVideo: boolean;
    previewFirst: boolean;
    fullResUpload: boolean;
    existingPolicy: ExistingFilePolicy;
    allowedExtensions?: string[];
    enabled?: boolean;
  }): Promise<MonitoredFolderRecord> {
    const authState = this.auth.getState();
    if (!authState.authenticated || !authState.device) {
      throw new Error('Pair your device with a studio account before adding folders.');
    }

    const { canonicalPath } = this.workspace.validateSourceFolderCandidate(params.folderPath);

    // Note: Changing a folder's event affects newly added configuration/new files ONLY; existing queued jobs keep their original eventId!
    const folder = this.db.upsertFolder({
      id: params.id,
      folderPath: canonicalPath,
      studioId: authState.device.studioId,
      eventId: params.eventId,
      eventTitle: params.eventTitle,
      subEventId: params.subEventId ?? null,
      subEventTitle: params.subEventTitle ?? null,
      uploadSource: params.uploadSource,
      recursive: params.recursive,
      allowPhoto: params.allowPhoto,
      allowVideo: params.allowVideo,
      previewFirst: params.previewFirst,
      fullResUpload: params.fullResUpload,
      existingPolicy: params.existingPolicy,
      allowedExtensions: params.allowedExtensions ?? [],
      enabled: params.enabled ?? true,
    });

    await this.watcher.startFolder(folder, true);
    this.logger.info('sync-engine', 'Added monitored folder (read-only watch)', {
      folderId: folder.id,
      eventId: folder.eventId,
      existingPolicy: folder.existingPolicy,
    });
    void this.emitSnapshot();
    return folder;
  }

  /**
   * Stops monitoring ONLY. Never touches, moves, renames, or deletes source files or folders.
   */
  async removeMonitoredFolder(folderId: string): Promise<{ removed: boolean }> {
    await this.watcher.stopFolder(folderId);
    for (const [key, item] of this.readinessQueue.entries()) {
      if (item.folder.id === folderId) {
        this.readinessQueue.delete(key);
        this.readiness.clearPath(item.filePath);
      }
    }
    const removed = this.db.removeFolderConfigOnly(folderId);
    this.logger.info('sync-engine', 'Stopped monitoring folder (originals untouched)', { folderId });
    void this.emitSnapshot();
    return { removed };
  }

  enqueueCandidate(folder: MonitoredFolderRecord, filePath: string, isHistorical = false): void {
    const key = `${folder.id}:${path.resolve(filePath)}`;
    if (!this.readinessQueue.has(key)) {
      this.readinessQueue.set(key, {
        folder,
        filePath: path.resolve(filePath),
        isHistorical,
      });
    }
  }

  private startReadinessWorker(): void {
    if (this.readinessTimer) return;
    this.readinessTimer = setInterval(() => {
      void this.processReadinessPass();
    }, 350);
    this.readinessTimer.unref?.();
  }

  async processReadinessPass(): Promise<void> {
    if (this.readinessQueue.size === 0 || this.scheduler.isPaused()) return;
    const settings = this.db.getSettings();
    const approvedRoots = this.db.listFolders().map((f) => f.folderPath);

    for (const [key, entry] of [...this.readinessQueue.entries()]) {
      if (this.processingActive >= Math.max(1, settings.maxConcurrentProcessing)) break;

      const evalRes = await this.readiness.evaluate({
        filePath: entry.filePath,
        approvedRoots,
        allowPhoto: entry.folder.allowPhoto,
        allowVideo: entry.folder.allowVideo,
        allowedExtensions: entry.folder.allowedExtensions,
        stableIntervalMs: settings.readinessStableMs,
        maxWaitMs: settings.readinessMaxWaitMs,
      });

      if (evalRes.status === 'ignored' || evalRes.status === 'missing') {
        this.readinessQueue.delete(key);
        continue;
      }
      if (evalRes.status === 'timeout') {
        this.readinessQueue.delete(key);
        this.logger.warn('readiness', evalRes.reason || 'File timed out during readiness wait', {
          file: path.basename(entry.filePath),
        });
        continue;
      }
      if (evalRes.status === 'waiting') {
        continue;
      }

      // Ready! Check if already tracked for identical snapshot
      if (
        this.db.hasKnownJobForSourceSnapshot(
          entry.folder.id,
          entry.filePath,
          evalRes.mtimeMs!,
          evalRes.sizeBytes!
        )
      ) {
        this.readinessQueue.delete(key);
        continue;
      }

      // Check local staging cache capacity & disk capacity before creating staging copy
      const usage = await this.workspace.measureCacheUsageBytes();
      if (usage.totalBytes + evalRes.sizeBytes! > settings.maxCacheBytes) {
        this.diskPausedReason =
          'Local staging cache quota reached. Pending uploads preserved cleanly; free space or raise cache limit.';
        void this.emitSnapshot();
        return;
      }
      if (usage.freeDiskBytes - evalRes.sizeBytes! < settings.minFreeDiskBytes) {
        this.diskPausedReason =
          'Available disk space dropped below minimum threshold. New staging paused cleanly.';
        void this.emitSnapshot();
        return;
      }
      this.diskPausedReason = null;

      this.readinessQueue.delete(key);
      this.processingActive++;
      void this.stageAndProcessCandidate(entry.folder, entry.filePath, evalRes, entry.isHistorical)
        .catch(() => {})
        .finally(() => {
          this.processingActive--;
          void this.emitSnapshot();
        });
    }
  }

  private async stageAndProcessCandidate(
    folder: MonitoredFolderRecord,
    filePath: string,
    evalRes: Awaited<ReturnType<FileReadinessChecker['evaluate']>>,
    isHistorical: boolean
  ): Promise<void> {
    const authState = this.auth.getState();
    const deviceId = authState.device?.deviceId || 'local-device';
    const settings = this.db.getSettings();
    const approvedRoots = this.db.listFolders().map((f) => f.folderPath);

    const jobId = `job_${crypto.randomUUID().slice(0, 12)}`;
    const isPhoto = evalRes.mediaType === 'photo';
    const previewFirst = isPhoto && folder.previewFirst && !evalRes.isRaw;
    const priority = isHistorical
      ? 5
      : previewFirst
        ? 1
        : isPhoto
          ? 3
          : 4;

    const job = this.db.createJob({
      id: jobId,
      studioId: folder.studioId,
      eventId: folder.eventId,
      eventTitle: folder.eventTitle,
      subEventId: folder.subEventId,
      deviceId,
      folderId: folder.id,
      uploadSource: folder.uploadSource,
      sourceIdentity: evalRes.sourceIdentity!,
      sourcePath: filePath,
      originalFilename: path.basename(filePath),
      sourceSizeBytes: evalRes.sizeBytes!,
      sourceMtimeMs: evalRes.mtimeMs!,
      capturedAtIso: evalRes.capturedAtIso ?? null,
      sha256: null,
      stagingPath: null,
      previewPath: null,
      previewSha256: null,
      previewSizeBytes: null,
      thumbnailPath: null,
      mediaType: evalRes.mediaType!,
      isRaw: Boolean(evalRes.isRaw),
      previewFirst,
      fullResUpload: folder.fullResUpload,
      mediaId: null,
      uploadSessionId: null,
      variantType: previewFirst ? 'optimized_preview' : 'source_copy',
      state: 'copying',
      priority,
      attemptCount: 0,
      uploadedBytes: 0,
      multipartUploadId: null,
      multipartCheckpoints: [],
      lastError: null,
      nextRetryAt: null,
      isHistoricalImport: isHistorical,
    });

    const destStaging = this.workspace.buildStagingFilePath(jobId, path.extname(filePath));
    try {
      const copyRes = await this.sourceReader.copyToStaging({
        sourcePath: filePath,
        approvedSourceRoots: approvedRoots,
        destStagingPath: destStaging,
      });

      this.db.registerCacheObject({
        cachePath: copyRes.stagingPath,
        jobId,
        kind: 'staging',
        sizeBytes: copyRes.sizeBytes,
      });

      this.db.transitionJob(jobId, 'verifying', {
        stagingPath: copyRes.stagingPath,
        sha256: copyRes.sha256,
        sourceSizeBytes: copyRes.sizeBytes,
        sourceMtimeMs: copyRes.sourceMtimeMs,
      });

      // Exact SHA-256 event-scoped duplicate check (ignores differing filenames with same content, permits identical filenames with different SHA!)
      const existingDup = this.db.findExistingByShaInEvent(
        folder.studioId,
        folder.eventId,
        copyRes.sha256,
        jobId
      );
      if (existingDup) {
        await this.workspace
          .safeDeleteCacheFile(copyRes.stagingPath, approvedRoots, true)
          .catch(() => {});
        this.db.unregisterCacheObject(copyRes.stagingPath);
        this.db.transitionJob(jobId, 'completed', {
          mediaId: existingDup.mediaId,
          lastError: 'Duplicate SHA-256 detected inside same event; skipped redundant upload',
        });
        this.db.recordHistory({
          id: `hist_${crypto.randomUUID().slice(0, 12)}`,
          jobId,
          studioId: folder.studioId,
          eventId: folder.eventId,
          eventTitle: folder.eventTitle,
          mediaId: existingDup.mediaId || 'duplicate',
          originalFilename: job.originalFilename,
          mediaType: job.mediaType,
          sourceSizeBytes: copyRes.sizeBytes,
          sha256: copyRes.sha256,
          uploadedVariants: [],
          verificationStatus: 'duplicate_skipped',
          completedAt: new Date().toISOString(),
        });
        return;
      }

      this.db.transitionJob(jobId, 'generating_preview');

      const previewOut = this.workspace.buildPreviewFilePath(jobId);
      const thumbOut = this.workspace.buildThumbnailFilePath(jobId);
      const proc = await this.processor.processStagingFile({
        stagingPath: copyRes.stagingPath,
        originalFilename: job.originalFilename,
        previewOutPath: previewOut,
        thumbnailOutPath: thumbOut,
        settings,
      });

      if (proc.previewPath && proc.previewSizeBytes) {
        this.db.registerCacheObject({
          cachePath: proc.previewPath,
          jobId,
          kind: 'preview',
          sizeBytes: proc.previewSizeBytes,
        });
      }
      if (proc.thumbnailPath) {
        this.db.registerCacheObject({
          cachePath: proc.thumbnailPath,
          jobId,
          kind: 'thumbnail',
          sizeBytes: 0,
        });
      }

      this.db.transitionJob(jobId, 'queued', {
        previewPath: proc.previewPath ?? null,
        previewSha256: proc.previewSha256 ?? null,
        previewSizeBytes: proc.previewSizeBytes ?? null,
        thumbnailPath: proc.thumbnailPath ?? null,
        variantType: proc.previewPath && previewFirst ? 'optimized_preview' : 'source_copy',
        lastError: null,
      });

      void this.scheduler.tick();
    } catch (err) {
      if (err instanceof SourceChangedDuringCopyError) {
        this.db.transitionJob(jobId, 'retry_scheduled', {
          nextRetryAt: Date.now() + 2000,
          lastError: err.message,
        });
        this.enqueueCandidate(folder, filePath, isHistorical);
        return;
      }

      await this.workspace
        .safeDeleteCacheFile(destStaging, approvedRoots, true)
        .catch(() => {});
      this.db.transitionJob(jobId, 'failed', {
        lastError: (err as Error).message,
      });
    }
  }

  async pauseJob(jobId: string): Promise<UploadJobRecord> {
    this.uploader.abortJobTransfer(jobId);
    const updated = this.db.transitionJob(jobId, 'paused');
    void this.emitSnapshot();
    return updated;
  }

  async resumeJob(jobId: string): Promise<UploadJobRecord> {
    const updated = this.db.transitionJob(jobId, 'queued', {
      lastError: null,
      nextRetryAt: null,
    });
    void this.scheduler.tick();
    void this.emitSnapshot();
    return updated;
  }

  async cancelJob(jobId: string): Promise<UploadJobRecord> {
    const job = this.db.getJobById(jobId);
    if (!job) throw new Error('Job not found');
    this.uploader.abortJobTransfer(jobId);
    if (job.uploadSessionId && this.auth.getState().authenticated) {
      await this.auth.executeAuthorized((c) => c.abortUpload(job.uploadSessionId!)).catch(() => {});
    }
    const cancelled = this.db.transitionJob(jobId, 'cancelled');
    const approvedRoots = this.db.listFolders().map((f) => f.folderPath);
    if (cancelled.stagingPath) {
      await this.workspace.safeDeleteCacheFile(cancelled.stagingPath, approvedRoots, true).catch(() => {});
    }
    if (cancelled.previewPath) {
      await this.workspace.safeDeleteCacheFile(cancelled.previewPath, approvedRoots, true).catch(() => {});
    }
    void this.emitSnapshot();
    return cancelled;
  }

  async cleanupVerifiedCacheOnly(): Promise<{ deletedCount: number; freedBytes: number }> {
    const approvedRoots = this.db.listFolders().map((f) => f.folderPath);
    let deletedCount = 0;
    let freedBytes = 0;
    for (const item of this.db.listCleanableCacheObjects()) {
      const check = this.db.isCachePathTrackedForCompletedOrCancelled(item.cachePath);
      if (!check.safeToDelete) continue;
      const res = await this.workspace
        .safeDeleteCacheFile(item.cachePath, approvedRoots, true)
        .catch(() => ({ deleted: false, freedBytes: 0 }));
      if (res.deleted) {
        deletedCount++;
        freedBytes += res.freedBytes;
      }
      this.db.unregisterCacheObject(item.cachePath);
    }
    void this.emitSnapshot();
    return { deletedCount, freedBytes };
  }

  async getDashboardSnapshot(): Promise<DesktopDashboardSnapshot> {
    const authState = this.auth.getState();
    const stats = this.db.getStats();
    const cacheUsage = await this.workspace.measureCacheUsageBytes();
    const folders = this.db.listFolders().map((f) => ({
      ...f,
      accessible: this.watcher.getFolderAvailability(f.id, f.folderPath),
    }));
    const bins = detectDesktopVideoBinaries();

    let syncStatus: DesktopDashboardSnapshot['syncStatus'] = 'idle';
    if (authState.revokedReason) syncStatus = 'revoked';
    else if (this.diskPausedReason) syncStatus = 'disk_paused';
    else if (this.scheduler.isOffline()) syncStatus = 'offline';
    else if (this.scheduler.isPaused()) syncStatus = 'paused';
    else if (this.scheduler.getActiveUploadCount() > 0 || this.processingActive > 0) syncStatus = 'syncing';

    return {
      authenticated: authState.authenticated,
      revokedReason: authState.revokedReason,
      osSecureStorage: authState.osSecureStorage,
      originalFileProtectionLocked: true,
      device: authState.device,
      actor: authState.actor,
      syncStatus,
      offline: this.scheduler.isOffline(),
      paused: this.scheduler.isPaused(),
      diskPausedReason: this.diskPausedReason,
      stats: {
        ...stats,
        transferSpeedBytesPerSec: this.limiter.getMeasuredBytesPerSec(),
        cacheUsedBytes: cacheUsage.totalBytes,
        freeDiskBytes: cacheUsage.freeDiskBytes,
        dbHealthy: stats.healthy,
        recoveryPerformed: this.db.recoveryPerformed,
      },
      folders,
      jobs: this.db.listJobs(150),
      history: this.db.listHistory(150),
      settings: this.db.getSettings(),
      storageQuota: this.cachedStorageQuota,
      diagnosticsMeta: {
        appVersion: '0.1.0',
        platform: `${os.platform()} ${os.release()}`,
        arch: os.arch(),
        ffmpegAvailable: Boolean(bins.ffmpegPath),
        ffprobeAvailable: Boolean(bins.ffprobePath),
        sharpAvailable: true,
        sqliteHealthy: stats.healthy,
        logsDir: this.workspace.dirs.logsDir,
      },
    };
  }
}
