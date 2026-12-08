import os from 'node:os';
import path from 'node:path';
import type { SupportedLocale } from '@spotmypic/shared-types';

export interface DesktopWorkspaceDirs {
  appDataRoot: string;
  stagingDir: string;
  previewsDir: string;
  thumbnailsDir: string;
  proxiesDir: string;
  uploadsCheckpointDir: string;
  databaseDir: string;
  tmpDir: string;
  logsDir: string;
}

export interface DesktopSettingsConfig {
  apiBaseUrl: string;
  maxConcurrentUploads: number;
  maxConcurrentProcessing: number;
  maxBandwidthKbps: number; // 0 = unlimited
  maxCacheBytes: number;
  minFreeDiskBytes: number;
  previewMaxDimension: number;
  previewTargetQuality: number;
  previewMaxBytes: number;
  multipartThresholdBytes: number;
  multipartPartSizeBytes: number;
  readinessStableMs: number;
  readinessPollMs: number;
  readinessMaxWaitMs: number;
  autoCleanupVerifiedStaging: boolean;
  pauseFullResolutionUploads: boolean;
  pauseVideoUploads: boolean;
  minimizeToTrayOnClose: boolean;
  openAtLogin: boolean;
  theme: 'light' | 'dark';
  locale: SupportedLocale;
}

export const DEFAULT_DESKTOP_SETTINGS: DesktopSettingsConfig = {
  apiBaseUrl: process.env.LUMINASYNC_API_URL || 'http://localhost:4000',
  maxConcurrentUploads: 3,
  maxConcurrentProcessing: 2,
  maxBandwidthKbps: 0,
  maxCacheBytes: 10 * 1024 * 1024 * 1024, // 10 GB safe cache limit
  minFreeDiskBytes: 1024 * 1024 * 1024, // 1 GB minimum free disk threshold
  previewMaxDimension: 2048,
  previewTargetQuality: 84,
  previewMaxBytes: 1024 * 1024,
  multipartThresholdBytes: 5 * 1024 * 1024,
  multipartPartSizeBytes: 5 * 1024 * 1024,
  readinessStableMs: 1200,
  readinessPollMs: 400,
  readinessMaxWaitMs: 60_000,
  autoCleanupVerifiedStaging: true,
  pauseFullResolutionUploads: false,
  pauseVideoUploads: false,
  minimizeToTrayOnClose: true,
  openAtLogin: false,
  theme: 'dark',
  locale: 'en',
};

export const IGNORED_EXTENSION_SET = new Set([
  '.tmp',
  '.part',
  '.crdownload',
  '.download',
  '.partial',
  '.lock',
  '.lrcat',
  '.lrdata',
  '.lrcat-wal',
  '.lrcat-shm',
  '.prproj',
  '.pek',
  '.cfa',
  '.xmp',
  '.cos',
  '.cop',
  '.ds_store',
  '.db',
  '.ini',
]);

export const IGNORED_FILENAME_PREFIXES = ['.', '~$'];

export const SUPPORTED_PHOTO_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
]);

export const SUPPORTED_RAW_EXTENSIONS = new Set([
  '.cr2',
  '.cr3',
  '.nef',
  '.arw',
  '.dng',
  '.raf',
  '.rw2',
  '.orf',
]);

export const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.mov',
  '.webm',
]);

export function resolveDefaultAppDataRoot(appName = 'LuminaSync'): string {
  if (process.env.LUMINASYNC_APPDATA_ROOT) {
    return path.resolve(process.env.LUMINASYNC_APPDATA_ROOT);
  }
  if (process.platform === 'win32') {
    const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, appName);
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', appName);
  }
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, appName);
}

export function buildWorkspaceDirs(appDataRoot: string): DesktopWorkspaceDirs {
  const root = path.resolve(appDataRoot);
  return {
    appDataRoot: root,
    stagingDir: path.join(root, 'staging'),
    previewsDir: path.join(root, 'previews'),
    thumbnailsDir: path.join(root, 'thumbnails'),
    proxiesDir: path.join(root, 'proxies'),
    uploadsCheckpointDir: path.join(root, 'uploads'),
    databaseDir: path.join(root, 'database'),
    tmpDir: path.join(root, 'tmp'),
    logsDir: path.join(root, 'logs'),
  };
}
