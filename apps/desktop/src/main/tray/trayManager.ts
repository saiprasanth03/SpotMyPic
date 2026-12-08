import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, Menu, nativeImage, shell, Tray } from 'electron';
import type { DesktopDashboardSnapshot, DesktopSyncEngine } from '../../sync-engine/syncEngine.js';

const currentDir =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

export class DesktopTrayManager {
  private tray: Tray | null = null;
  private readonly engine: DesktopSyncEngine;
  private readonly onShowWindow: () => void;
  private readonly onQuit: () => void;

  constructor(params: {
    engine: DesktopSyncEngine;
    onShowWindow: () => void;
    onQuit: () => void;
  }) {
    this.engine = params.engine;
    this.onShowWindow = params.onShowWindow;
    this.onQuit = params.onQuit;
  }

  private resolveTrayIcon(): Electron.NativeImage {
    const candidates = [
      path.resolve(currentDir, '../../resources/tray-icon.png'),
      path.resolve(currentDir, '../../../resources/tray-icon.png'),
      path.resolve(process.resourcesPath || '', 'resources/tray-icon.png'),
    ];
    for (const p of candidates) {
      if (p && fsSync.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
      }
    }
    // Minimal clean 1x1 amber RGBA fallback if icon asset is absent during dev
    const empty = nativeImage.createFromBuffer(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAsTAAALEwEAmpwYAAAALklEQVR4nGNgYGBgZGBg+M9ABGAkRj2jGgYNGDXgP4M4gI4BSMf/M5A4BgwAAJ1NAy1cT0y2AAAAAElFTkSuQmCC',
        'base64'
      )
    );
    return empty;
  }

  create(): void {
    if (this.tray) return;
    this.tray = new Tray(this.resolveTrayIcon());
    this.tray.setToolTip('LuminaSync Auto Sync');
    this.tray.on('double-click', () => this.onShowWindow());
    void this.refreshMenu();
  }

  updateFromSnapshot(snap: DesktopDashboardSnapshot): void {
    if (!this.tray) return;
    const statusLabel = snap.offline
      ? 'Offline (Queued)'
      : snap.paused
        ? 'Paused'
        : snap.revokedReason
          ? 'Device Revoked'
          : snap.stats.pending > 0
            ? `Syncing (${snap.stats.pending} pending)`
            : 'Up to date';

    this.tray.setToolTip(`LuminaSync Auto Sync — ${statusLabel}`);
    this.refreshMenuWithState(snap);
  }

  private async refreshMenu(): Promise<void> {
    const snap = await this.engine.getDashboardSnapshot();
    this.refreshMenuWithState(snap);
  }

  private refreshMenuWithState(snap: DesktopDashboardSnapshot): void {
    if (!this.tray) return;
    const statusLine = snap.offline
      ? `Status: Offline (${snap.stats.pending} queued locally)`
      : snap.paused
        ? `Status: Paused (${snap.stats.pending} pending)`
        : `Status: ${snap.syncStatus.toUpperCase()} (${snap.stats.pending} pending)`;

    const menu = Menu.buildFromTemplate([
      { label: 'LuminaSync Auto Sync', enabled: false },
      { label: statusLine, enabled: false },
      { label: 'Original File Protection: Read-Only Copy Active', enabled: false },
      { type: 'separator' },
      { label: 'Open Dashboard', click: () => this.onShowWindow() },
      snap.paused
        ? { label: 'Resume Synchronization', click: () => this.engine.scheduler.setPaused(false) }
        : { label: 'Pause Synchronization', click: () => this.engine.scheduler.setPaused(true) },
      {
        label: 'Open Diagnostic Logs',
        click: () => {
          void shell.openPath(this.engine.logger.getLogsDirectory());
        },
      },
      { type: 'separator' },
      { label: `Quit (${app.getName()})`, click: () => this.onQuit() },
    ]);
    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }
}
