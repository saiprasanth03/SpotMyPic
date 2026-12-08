import fs from 'node:fs/promises';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { z } from 'zod';
import { uploadSourceSchema } from '@spotmypic/validation';
import type { DesktopSyncEngine } from '../../sync-engine/syncEngine.js';
import { assertTrustedIpcSender } from './ipcSecurity.js';

export { assertTrustedIpcSender };

const pairPayloadSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(200),
  deviceName: z.string().trim().min(2).max(120),
  studioId: z.string().trim().min(12).optional(),
  studioSlug: z.string().trim().min(2).max(96).optional(),
});

const scanFolderSchema = z.object({
  folderPath: z.string().trim().min(1).max(1000),
  recursive: z.boolean().default(true),
  allowPhoto: z.boolean().default(true),
  allowVideo: z.boolean().default(false),
  allowedExtensions: z.array(z.string().max(16)).max(30).optional(),
});

const addFolderSchema = z.object({
  id: z.string().trim().min(4).max(80).optional(),
  folderPath: z.string().trim().min(1).max(1000),
  eventId: z.string().trim().min(12),
  eventTitle: z.string().trim().min(1).max(200),
  subEventId: z.string().trim().min(12).nullable().optional(),
  subEventTitle: z.string().trim().max(200).nullable().optional(),
  uploadSource: uploadSourceSchema.default('desktop_folder_watch'),
  recursive: z.boolean().default(true),
  allowPhoto: z.boolean().default(true),
  allowVideo: z.boolean().default(false),
  previewFirst: z.boolean().default(true),
  fullResUpload: z.boolean().default(true),
  existingPolicy: z.enum(['new_only', 'import_existing_and_new']).default('new_only'),
  allowedExtensions: z.array(z.string().max(16)).max(30).optional(),
  enabled: z.boolean().default(true),
});

const idParamSchema = z.object({
  id: z.string().trim().min(4).max(120),
});

const updateSettingsSchema = z.object({
  maxConcurrentUploads: z.coerce.number().int().min(1).max(8).optional(),
  maxConcurrentProcessing: z.coerce.number().int().min(1).max(6).optional(),
  maxBandwidthKbps: z.coerce.number().int().min(0).max(500_000).optional(),
  maxCacheBytes: z.coerce.number().int().min(100 * 1024 * 1024).max(500 * 1024 * 1024 * 1024).optional(),
  minFreeDiskBytes: z.coerce.number().int().min(100 * 1024 * 1024).max(100 * 1024 * 1024 * 1024).optional(),
  previewMaxDimension: z.coerce.number().int().min(800).max(2560).optional(),
  previewTargetQuality: z.coerce.number().int().min(60).max(92).optional(),
  autoCleanupVerifiedStaging: z.boolean().optional(),
  pauseFullResolutionUploads: z.boolean().optional(),
  pauseVideoUploads: z.boolean().optional(),
  minimizeToTrayOnClose: z.boolean().optional(),
  openAtLogin: z.boolean().optional(),
  theme: z.enum(['light', 'dark']).optional(),
  locale: z.enum(['en', 'te', 'hi']).optional(),
});

export function registerSecureIpcHandlers(
  engine: DesktopSyncEngine,
  getMainWindow: () => BrowserWindow | null
): void {
  const handle = <T>(
    channel: string,
    fn: (arg: unknown) => Promise<T> | T
  ) => {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, payload) => {
      assertTrustedIpcSender(event.senderFrame?.url);
      return fn(payload);
    });
  };

  handle('desktop:getSnapshot', () => engine.getDashboardSnapshot());

  handle('desktop:pairDevice', async (raw) => {
    const parsed = pairPayloadSchema.parse(raw);
    const res = await engine.auth.pair(parsed);
    if (res.device) {
      engine.auth.startHeartbeatLoop(() => ({
        activeEventId: engine.db.listFolders().find((f) => f.enabled)?.eventId ?? null,
        pendingUploadCount: engine.db.getStats().pending,
      }));
      await engine.refreshRemoteUsage().catch(() => {});
    }
    return res;
  });

  handle('desktop:logoutDevice', async () => {
    await engine.auth.logout();
    return { loggedOut: true };
  });

  handle('desktop:fetchAuthorizedEvents', () => engine.fetchAuthorizedEvents());

  handle('desktop:selectFolderDialog', async () => {
    const win = getMainWindow();
    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'Select Photography Source Folder (Read-Only Watch)',
          properties: ['openDirectory'],
        })
      : await dialog.showOpenDialog({
          title: 'Select Photography Source Folder (Read-Only Watch)',
          properties: ['openDirectory'],
        });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true as const };
    }
    const folderPath = res.filePaths[0]!;
    engine.workspace.validateSourceFolderCandidate(folderPath);
    return { canceled: false as const, folderPath };
  });

  handle('desktop:scanFolder', (raw) => {
    const parsed = scanFolderSchema.parse(raw);
    return engine.scanFolderBeforeAdd(parsed);
  });

  handle('desktop:addMonitoredFolder', (raw) => {
    const parsed = addFolderSchema.parse(raw);
    return engine.addOrUpdateMonitoredFolder(parsed);
  });

  handle('desktop:removeMonitoredFolder', (raw) => {
    const parsed = z.object({ folderId: idParamSchema.shape.id }).parse(raw);
    return engine.removeMonitoredFolder(parsed.folderId);
  });

  handle('desktop:pauseSync', () => {
    engine.scheduler.setPaused(true);
    return { paused: true };
  });

  handle('desktop:resumeSync', () => {
    engine.scheduler.setPaused(false);
    return { paused: false };
  });

  handle('desktop:pauseJob', (raw) => {
    const parsed = z.object({ jobId: idParamSchema.shape.id }).parse(raw);
    return engine.pauseJob(parsed.jobId);
  });

  handle('desktop:resumeJob', (raw) => {
    const parsed = z.object({ jobId: idParamSchema.shape.id }).parse(raw);
    return engine.resumeJob(parsed.jobId);
  });

  handle('desktop:cancelJob', (raw) => {
    const parsed = z.object({ jobId: idParamSchema.shape.id }).parse(raw);
    return engine.cancelJob(parsed.jobId);
  });

  handle('desktop:updateSettings', (raw) => {
    const parsed = updateSettingsSchema.parse(raw);
    const updated = engine.db.saveSettings(parsed);
    if (parsed.openAtLogin !== undefined && typeof app?.setLoginItemSettings === 'function') {
      try {
        app.setLoginItemSettings({ openAtLogin: parsed.openAtLogin });
      } catch {
        // Ignore in unpackaged/test environments
      }
    }
    return updated;
  });

  handle('desktop:cleanupCache', () => engine.cleanupVerifiedCacheOnly());

  handle('desktop:exportSanitizedDiagnostics', async () => {
    const snap = await engine.getDashboardSnapshot();
    const reportJson = engine.logger.exportSanitizedReport({
      appVersion: snap.diagnosticsMeta.appVersion,
      platform: snap.diagnosticsMeta.platform,
      arch: snap.diagnosticsMeta.arch,
      ffmpegAvailable: snap.diagnosticsMeta.ffmpegAvailable,
      ffprobeAvailable: snap.diagnosticsMeta.ffprobeAvailable,
      sqliteHealthy: snap.diagnosticsMeta.sqliteHealthy,
      syncStatus: snap.syncStatus,
      stats: snap.stats,
      folderCount: snap.folders.length,
    });
    const win = getMainWindow();
    const saveRes = win
      ? await dialog.showSaveDialog(win, {
          title: 'Export Sanitized Diagnostic Report',
          defaultPath: `lumina-sync-diagnostics-${Date.now()}.json`,
          filters: [{ name: 'JSON', extensions: ['json'] }],
        })
      : await dialog.showSaveDialog({
          title: 'Export Sanitized Diagnostic Report',
          defaultPath: `lumina-sync-diagnostics-${Date.now()}.json`,
        });
    if (saveRes.canceled || !saveRes.filePath) {
      return { exported: false };
    }
    await fs.writeFile(saveRes.filePath, reportJson, 'utf8');
    return { exported: true, filename: saveRes.filePath };
  });

  handle('desktop:openLogsFolder', async () => {
    // Strictly opens application-owned logs folder ONLY
    await shell.openPath(engine.logger.getLogsDirectory());
    return { opened: true };
  });
}
