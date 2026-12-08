import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { watch, type FSWatcher } from 'chokidar';
import type { DiagnosticLogger } from '../diagnostics/logger.js';
import { classifyFilenameForSync } from '../file-readiness/readinessChecker.js';
import type { MonitoredFolderRecord } from '../local-database/localDb.js';

export interface ExistingFilesScanSummary {
  folderId?: string;
  folderPath: string;
  accessible: boolean;
  eligibleCount: number;
  photoCount: number;
  videoCount: number;
  totalBytes: number;
  sampleFiles: string[];
}

export class MultiFolderWatcher {
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly folderAvailability = new Map<string, boolean>();
  private readonly logger?: DiagnosticLogger;
  private onFileCandidate?: (folder: MonitoredFolderRecord, filePath: string, isHistorical: boolean) => void;
  private availabilityTimer: NodeJS.Timeout | null = null;
  private activeFolders = new Map<string, MonitoredFolderRecord>();

  constructor(logger?: DiagnosticLogger) {
    this.logger = logger;
  }

  setCandidateHandler(
    handler: (folder: MonitoredFolderRecord, filePath: string, isHistorical: boolean) => void
  ): void {
    this.onFileCandidate = handler;
  }

  async scanExistingFolderSummary(params: {
    folderPath: string;
    recursive: boolean;
    allowPhoto: boolean;
    allowVideo: boolean;
    allowedExtensions?: string[];
  }): Promise<ExistingFilesScanSummary> {
    if (!fsSync.existsSync(params.folderPath)) {
      return {
        folderPath: params.folderPath,
        accessible: false,
        eligibleCount: 0,
        photoCount: 0,
        videoCount: 0,
        totalBytes: 0,
        sampleFiles: [],
      };
    }

    let eligibleCount = 0;
    let photoCount = 0;
    let videoCount = 0;
    let totalBytes = 0;
    const sampleFiles: string[] = [];

    const walk = async (dir: string, depth = 0) => {
      if (depth > 8) return;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (params.recursive) await walk(full, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        const cls = classifyFilenameForSync(full, {
          allowPhoto: params.allowPhoto,
          allowVideo: params.allowVideo,
          allowedExtensions: params.allowedExtensions,
        });
        if (!cls.eligible) continue;
        const st = await fs.stat(full).catch(() => null);
        if (!st || !st.isFile()) continue;
        eligibleCount++;
        totalBytes += st.size;
        if (cls.mediaType === 'photo') photoCount++;
        else videoCount++;
        if (sampleFiles.length < 15) sampleFiles.push(path.basename(full));
      }
    };

    await walk(params.folderPath);

    return {
      folderPath: params.folderPath,
      accessible: true,
      eligibleCount,
      photoCount,
      videoCount,
      totalBytes,
      sampleFiles,
    };
  }

  async listAllEligibleFiles(folder: MonitoredFolderRecord): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string, depth = 0) => {
      if (depth > 8) return;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (folder.recursive) await walk(full, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        const cls = classifyFilenameForSync(full, {
          allowPhoto: folder.allowPhoto,
          allowVideo: folder.allowVideo,
          allowedExtensions: folder.allowedExtensions,
        });
        if (cls.eligible) out.push(full);
      }
    };
    if (fsSync.existsSync(folder.folderPath)) {
      await walk(folder.folderPath);
    }
    return out;
  }

  async startFolder(folder: MonitoredFolderRecord, runInitialImportIfConfigured = true): Promise<void> {
    await this.stopFolder(folder.id);
    this.activeFolders.set(folder.id, folder);
    if (!folder.enabled) return;

    const exists = fsSync.existsSync(folder.folderPath);
    this.folderAvailability.set(folder.id, exists);
    if (!exists) {
      this.logger?.warn('watcher', 'Monitored folder currently unavailable (e.g. disconnected drive)', {
        folderId: folder.id,
      });
      return;
    }

    if (folder.existingPolicy === 'import_existing_and_new' && runInitialImportIfConfigured) {
      const existingFiles = await this.listAllEligibleFiles(folder);
      for (const f of existingFiles) {
        this.onFileCandidate?.(folder, f, true);
      }
    }

    const watcher = watch(folder.folderPath, {
      ignoreInitial: true,
      followSymlinks: false,
      depth: folder.recursive ? 8 : 0,
      awaitWriteFinish: false, // Explicit FileReadinessChecker performs deterministic read-only readiness!
    });

    const handlePath = (filePath: string) => {
      this.folderAvailability.set(folder.id, true);
      const currentFolder = this.activeFolders.get(folder.id) ?? folder;
      if (!currentFolder.enabled) return;
      this.onFileCandidate?.(currentFolder, path.resolve(filePath), false);
    };

    watcher.on('add', handlePath);
    watcher.on('change', handlePath);
    watcher.on('error', (err) => {
      this.folderAvailability.set(folder.id, fsSync.existsSync(folder.folderPath));
      this.logger?.warn('watcher', 'Folder watcher warning', {
        folderId: folder.id,
        error: (err as Error).message,
      });
    });

    this.watchers.set(folder.id, watcher);
    this.ensureAvailabilityMonitor();
  }

  private ensureAvailabilityMonitor(): void {
    if (this.availabilityTimer) return;
    this.availabilityTimer = setInterval(() => {
      for (const [id, folder] of this.activeFolders.entries()) {
        if (!folder.enabled) continue;
        const accessible = fsSync.existsSync(folder.folderPath);
        const prev = this.folderAvailability.get(id);
        this.folderAvailability.set(id, accessible);
        if (!prev && accessible && !this.watchers.has(id)) {
          this.logger?.info('watcher', 'External drive/folder reconnected; resuming monitoring', {
            folderId: id,
          });
          void this.startFolder(folder, false);
        } else if (prev && !accessible && this.watchers.has(id)) {
          this.logger?.warn('watcher', 'External drive/folder disconnected; pausing watch cleanly', {
            folderId: id,
          });
          void this.watchers.get(id)?.close().catch(() => {});
          this.watchers.delete(id);
        }
      }
    }, 5000);
    this.availabilityTimer.unref?.();
  }

  getFolderAvailability(folderId: string, folderPath: string): boolean {
    if (this.folderAvailability.has(folderId)) {
      return this.folderAvailability.get(folderId)! && fsSync.existsSync(folderPath);
    }
    return fsSync.existsSync(folderPath);
  }

  async stopFolder(folderId: string): Promise<void> {
    this.activeFolders.delete(folderId);
    const w = this.watchers.get(folderId);
    if (w) {
      this.watchers.delete(folderId);
      await w.close().catch(() => {});
    }
  }

  async stopAll(): Promise<void> {
    if (this.availabilityTimer) {
      clearInterval(this.availabilityTimer);
      this.availabilityTimer = null;
    }
    const entries = [...this.watchers.entries()];
    this.watchers.clear();
    this.activeFolders.clear();
    await Promise.all(entries.map(([, w]) => w.close().catch(() => {})));
  }
}
