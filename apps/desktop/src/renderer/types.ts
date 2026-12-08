import type {
  DeviceAuthorizedEventDto,
  DevicePairResponseData,
  StorageUsageSummary,
  StudioDeviceSummary,
  UploadSource,
} from '@spotmypic/shared-types';

export interface DesktopSnapshotDto {
  authenticated: boolean;
  revokedReason: string | null;
  osSecureStorage: boolean;
  originalFileProtectionLocked: true;
  device: StudioDeviceSummary | null;
  actor: {
    id: string;
    email: string;
    name: string;
    studioId: string | null;
    roleSlug: string | null;
    permissions: string[];
  } | null;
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
  folders: Array<{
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
    existingPolicy: 'new_only' | 'import_existing_and_new';
    allowedExtensions: string[];
    enabled: boolean;
    accessible: boolean;
    createdAt: string;
  }>;
  jobs: Array<{
    id: string;
    eventId: string;
    eventTitle: string;
    originalFilename: string;
    sourceSizeBytes: number;
    mediaType: 'photo' | 'video';
    isRaw: boolean;
    variantType: 'optimized_preview' | 'source_copy';
    state: string;
    priority: number;
    attemptCount: number;
    uploadedBytes: number;
    mediaId: string | null;
    lastError: string | null;
    createdAt: string;
  }>;
  history: Array<{
    id: string;
    jobId: string;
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
  }>;
  settings: {
    apiBaseUrl: string;
    maxConcurrentUploads: number;
    maxConcurrentProcessing: number;
    maxBandwidthKbps: number;
    maxCacheBytes: number;
    minFreeDiskBytes: number;
    previewMaxDimension: number;
    previewTargetQuality: number;
    autoCleanupVerifiedStaging: boolean;
    pauseFullResolutionUploads: boolean;
    pauseVideoUploads: boolean;
    minimizeToTrayOnClose: boolean;
    openAtLogin: boolean;
    theme: 'light' | 'dark';
    locale: 'en' | 'te' | 'hi';
  };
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

export interface FolderScanResultDto {
  folderPath: string;
  accessible: boolean;
  eligibleCount: number;
  photoCount: number;
  videoCount: number;
  totalBytes: number;
  sampleFiles: string[];
}

export interface DesktopBridge {
  getSnapshot: () => Promise<DesktopSnapshotDto>;
  onSnapshot: (cb: (snap: DesktopSnapshotDto) => void) => () => void;
  pairDevice: (payload: {
    email: string;
    password: string;
    deviceName: string;
    studioId?: string;
    studioSlug?: string;
  }) => Promise<DevicePairResponseData>;
  logoutDevice: () => Promise<{ loggedOut: boolean }>;
  fetchAuthorizedEvents: () => Promise<{
    events: DeviceAuthorizedEventDto[];
    canUploadPhoto: boolean;
    canUploadVideo: boolean;
  }>;
  selectFolderDialog: () => Promise<{ canceled: boolean; folderPath?: string }>;
  scanFolder: (params: {
    folderPath: string;
    recursive: boolean;
    allowPhoto: boolean;
    allowVideo: boolean;
    allowedExtensions?: string[];
  }) => Promise<FolderScanResultDto>;
  addMonitoredFolder: (params: Record<string, unknown>) => Promise<unknown>;
  removeMonitoredFolder: (folderId: string) => Promise<{ removed: boolean }>;
  pauseSync: () => Promise<{ paused: boolean }>;
  resumeSync: () => Promise<{ paused: boolean }>;
  pauseJob: (jobId: string) => Promise<unknown>;
  resumeJob: (jobId: string) => Promise<unknown>;
  cancelJob: (jobId: string) => Promise<unknown>;
  updateSettings: (partial: Record<string, unknown>) => Promise<unknown>;
  cleanupCache: () => Promise<{ deletedCount: number; freedBytes: number }>;
  exportSanitizedDiagnostics: () => Promise<{ exported: boolean; filename?: string }>;
  openLogsFolder: () => Promise<{ opened: boolean }>;
}

declare global {
  interface Window {
    luminaDesktop: DesktopBridge;
  }
}
