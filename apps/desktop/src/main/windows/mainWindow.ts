import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow } from 'electron';

const currentDir =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

function resolveExistingPath(candidates: string[]): string {
  return candidates.find((c) => fsSync.existsSync(c)) ?? candidates[0]!;
}

export function createMainWindow(options: {
  isQuitting: () => boolean;
  shouldMinimizeToTray: () => boolean;
}): BrowserWindow {
  const preloadPath = resolveExistingPath([
    path.resolve(currentDir, '../preload/preload.cjs'),
    path.resolve(currentDir, '../../preload/preload.cjs'),
  ]);

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 660,
    title: 'LuminaSync Auto Sync',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  // Restrict external navigation and popup windows
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, navigationUrl) => {
    const devUrl = process.env.LUMINASYNC_RENDERER_URL || 'http://localhost:5174';
    const allowedFile = navigationUrl.startsWith('file://');
    const allowedDev = !appIsPackaged() && navigationUrl.startsWith(devUrl);
    if (!allowedFile && !allowedDev) {
      event.preventDefault();
    }
  });

  win.on('close', (event) => {
    if (!options.isQuitting() && options.shouldMinimizeToTray()) {
      event.preventDefault();
      win.hide();
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  const devServerUrl = process.env.LUMINASYNC_RENDERER_URL;
  if (devServerUrl && !appIsPackaged()) {
    void win.loadURL(devServerUrl);
  } else {
    const rendererHtml = resolveExistingPath([
      path.resolve(currentDir, '../../dist-renderer/index.html'),
      path.resolve(currentDir, '../../../dist-renderer/index.html'),
    ]);
    void win.loadFile(rendererHtml);
  }

  return win;
}

function appIsPackaged(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.resourcesPath && !process.defaultApp);
}
