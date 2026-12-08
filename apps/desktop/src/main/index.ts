import { app, BrowserWindow, powerMonitor, safeStorage } from 'electron';
import type { SecretCipherAdapter } from '../device-auth/deviceAuthManager.js';
import { DesktopSyncEngine } from '../sync-engine/syncEngine.js';
import { registerSecureIpcHandlers } from './ipc/ipcHandlers.js';
import { DesktopTrayManager } from './tray/trayManager.js';
import { createMainWindow } from './windows/mainWindow.js';

class ElectronSafeStorageAdapter implements SecretCipherAdapter {
  isOsBacked(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  encryptString(plaintext: string): Buffer {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS safeStorage unavailable');
    }
    return safeStorage.encryptString(plaintext);
  }

  decryptString(ciphertext: Buffer): string {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS safeStorage unavailable');
    }
    return safeStorage.decryptString(ciphertext);
  }
}

let mainWindow: BrowserWindow | null = null;
let trayManager: DesktopTrayManager | null = null;
let engine: DesktopSyncEngine | null = null;
let quitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  const userDataDir = process.env.LUMINASYNC_APPDATA_ROOT || app.getPath('userData');
  const cipher = safeStorage.isEncryptionAvailable()
    ? new ElectronSafeStorageAdapter()
    : undefined;

  engine = new DesktopSyncEngine({
    appDataRoot: userDataDir,
    apiBaseUrl: process.env.LUMINASYNC_API_URL || 'http://localhost:4000',
    cipher,
  });

  await engine.initialize();

  registerSecureIpcHandlers(engine, () => mainWindow);

  mainWindow = createMainWindow({
    isQuitting: () => quitting,
    shouldMinimizeToTray: () => engine?.db.getSettings().minimizeToTrayOnClose ?? true,
  });

  trayManager = new DesktopTrayManager({
    engine,
    onShowWindow: () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    },
    onQuit: () => {
      quitting = true;
      app.quit();
    },
  });
  trayManager.create();

  engine.onSnapshot((snap) => {
    trayManager?.updateFromSnapshot(snap);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:snapshot', snap);
    }
  });

  powerMonitor.on('suspend', () => {
    engine?.logger.info('lifecycle', 'OS sleep detected; pausing active sync gracefully');
    engine?.scheduler.setPaused(true);
  });

  powerMonitor.on('resume', () => {
    engine?.logger.info('lifecycle', 'OS wake detected; recovering & resuming sync');
    void engine?.recovery.recoverOnStartup().then(() => engine?.scheduler.setPaused(false));
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && engine) {
      mainWindow = createMainWindow({
        isQuitting: () => quitting,
        shouldMinimizeToTray: () => engine?.db.getSettings().minimizeToTrayOnClose ?? true,
      });
    } else {
      mainWindow?.show();
    }
  });
});

app.on('before-quit', async (event) => {
  if (!quitting && engine) {
    event.preventDefault();
    quitting = true;
    await engine.shutdown();
    trayManager?.destroy();
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (!engine?.db.getSettings().minimizeToTrayOnClose || quitting)) {
    app.quit();
  }
});
