import { useEffect, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  FolderOpen,
  ListOrdered,
  History,
  Settings,
  Stethoscope,
  ShieldCheck,
  Pause,
  Play,
  Sun,
  Moon,
  LogOut,
  Wifi,
  WifiOff,
  Download,
  Folder,
  RefreshCw,
} from 'lucide-react';
import type { DeviceAuthorizedEventDto } from '@spotmypic/shared-types';
import { LoginPairingPage } from './pages/LoginPairingPage';
import { SourceFoldersPage, formatDesktopBytes } from './pages/SourceFoldersPage';
import { UploadQueuePage } from './pages/UploadQueuePage';
import type { DesktopSnapshotDto } from './types';

type TabKey = 'dashboard' | 'folders' | 'queue' | 'history' | 'settings' | 'diagnostics';

export function App() {
  const { t, i18n } = useTranslation();
  const [snap, setSnap] = useState<DesktopSnapshotDto | null>(null);
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [eventsData, setEventsData] = useState<{
    events: DeviceAuthorizedEventDto[];
    canUploadPhoto: boolean;
    canUploadVideo: boolean;
  }>({ events: [], canUploadPhoto: false, canUploadVideo: false });
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    const data = await window.luminaDesktop.getSnapshot();
    setSnap(data);
    document.documentElement.classList.toggle('dark', data.settings.theme === 'dark');
    if (i18n.language !== data.settings.locale) {
      void i18n.changeLanguage(data.settings.locale);
    }
    if (data.authenticated) {
      try {
        const ev = await window.luminaDesktop.fetchAuthorizedEvents();
        setEventsData(ev);
      } catch {
        // Offline-safe
      }
    }
  }, [i18n]);

  useEffect(() => {
    void loadSnapshot();
    const unsub = window.luminaDesktop.onSnapshot((next) => {
      setSnap(next);
      document.documentElement.classList.toggle('dark', next.settings.theme === 'dark');
    });
    return unsub;
  }, [loadSnapshot]);

  if (!snap) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200 text-sm">
        Initializing LuminaSync Desktop Auto Sync…
      </div>
    );
  }

  if (!snap.authenticated) {
    return <LoginPairingPage snap={snap} onPaired={loadSnapshot} />;
  }

  const navItems: { key: TabKey; label: string; icon: typeof LayoutDashboard }[] = [
    { key: 'dashboard', label: t('nav.dashboard'), icon: LayoutDashboard },
    { key: 'folders', label: t('nav.folders'), icon: FolderOpen },
    { key: 'queue', label: t('nav.queue'), icon: ListOrdered },
    { key: 'history', label: t('nav.history'), icon: History },
    { key: 'settings', label: t('nav.settings'), icon: Settings },
    { key: 'diagnostics', label: t('nav.diagnostics'), icon: Stethoscope },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Header */}
      <header className="h-14 px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-bold text-sm tracking-tight text-slate-900 dark:text-white">
            {t('appTitle')}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            {t('protectionLocked')}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium ${
              snap.offline
                ? 'bg-red-500/15 text-red-500'
                : snap.paused
                  ? 'bg-slate-500/20 text-slate-400'
                  : 'bg-amber-500/15 text-amber-500'
            }`}
          >
            {snap.offline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {snap.syncStatus.toUpperCase()}
          </span>

          <button
            type="button"
            onClick={async () => {
              if (snap.paused) await window.luminaDesktop.resumeSync();
              else await window.luminaDesktop.pauseSync();
              await loadSnapshot();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {snap.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{snap.paused ? t('actions.resumeSync') : t('actions.pauseSync')}</span>
          </button>

          <select
            aria-label="Language"
            value={snap.settings.locale}
            onChange={async (e) => {
              await window.luminaDesktop.updateSettings({ locale: e.target.value });
              await loadSnapshot();
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1"
          >
            <option value="en">EN</option>
            <option value="te">తెలుగు</option>
            <option value="hi">हिन्दी</option>
          </select>

          <button
            type="button"
            aria-label="Toggle theme"
            onClick={async () => {
              const nextTheme = snap.settings.theme === 'dark' ? 'light' : 'dark';
              await window.luminaDesktop.updateSettings({ theme: nextTheme });
              await loadSnapshot();
            }}
            className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
          >
            {snap.settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={async () => {
              await window.luminaDesktop.logoutDevice();
              await loadSnapshot();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-red-500 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Sidebar */}
        <aside className="w-56 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 p-3 flex flex-col justify-between">
          <nav className="space-y-1">
            {navItems.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                  tab === key
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <div className="rounded-xl bg-slate-100 dark:bg-slate-800/70 p-3 text-xs space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
              {snap.device?.studioName || 'Connected Studio'}
            </div>
            <div className="text-slate-500 truncate">{snap.device?.deviceName}</div>
            <div className="font-mono text-[10px] text-slate-400 truncate">{snap.device?.deviceId}</div>
          </div>
        </aside>

        {/* Workspace Content */}
        <main className="flex-1 overflow-y-auto p-6 space-y-5">
          {snap.diskPausedReason && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 p-3 text-xs text-amber-700 dark:text-amber-300">
              {snap.diskPausedReason}
            </div>
          )}
          {statusNotice && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-600 dark:text-emerald-400">
              {statusNotice}
            </div>
          )}

          {tab === 'dashboard' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                  <div className="text-xs text-slate-500">Detected / Completed</div>
                  <div className="text-2xl font-bold mt-1">
                    {snap.stats.detected} / {snap.stats.completed}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                  <div className="text-xs text-slate-500">Pending / Failed</div>
                  <div className="text-2xl font-bold mt-1">
                    {snap.stats.pending} / {snap.stats.failed}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                  <div className="text-xs text-slate-500">Transferred / Speed</div>
                  <div className="text-2xl font-bold mt-1">{formatDesktopBytes(snap.stats.uploadedBytes)}</div>
                  <div className="text-[11px] text-slate-400">
                    {formatDesktopBytes(snap.stats.transferSpeedBytesPerSec)}/s
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                  <div className="text-xs text-slate-500">Local Cache / Free Disk</div>
                  <div className="text-2xl font-bold mt-1">{formatDesktopBytes(snap.stats.cacheUsedBytes)}</div>
                  <div className="text-[11px] text-slate-400">
                    Free: {formatDesktopBytes(snap.stats.freeDiskBytes)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2 text-xs">
                  <h3 className="text-sm font-semibold">Studio & Device Summary</h3>
                  <div>Studio: <strong>{snap.device?.studioName}</strong> ({snap.actor?.roleSlug})</div>
                  <div>User: <strong>{snap.actor?.name}</strong> ({snap.actor?.email})</div>
                  <div>Device ID: <span className="font-mono">{snap.device?.deviceId}</span></div>
                  <div>Active Folders: <strong>{snap.folders.length}</strong></div>
                  <div>
                    Cloud Storage Quota:{' '}
                    {snap.storageQuota
                      ? `${formatDesktopBytes(snap.storageQuota.usedStorageBytes)} used of ${formatDesktopBytes(
                          snap.storageQuota.maxStorageBytes
                        )}`
                      : 'Unavailable offline'}
                  </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2 text-xs">
                  <h3 className="text-sm font-semibold">Original File Protection Guarantee</h3>
                  <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                    Monitored folders are opened strictly in read-only mode. Files are streamed into an isolated application staging directory, hashed with SHA-256, and uploaded without renaming, moving, compressing in place, or deleting any photographer originals.
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === 'folders' && (
            <SourceFoldersPage
              snap={snap}
              events={eventsData.events}
              canUploadPhoto={eventsData.canUploadPhoto}
              canUploadVideo={eventsData.canUploadVideo}
              onRefresh={loadSnapshot}
            />
          )}

          {tab === 'queue' && <UploadQueuePage snap={snap} onRefresh={loadSnapshot} />}

          {tab === 'history' && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3">File</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Media ID</th>
                    <th className="px-4 py-3">Variants</th>
                    <th className="px-4 py-3">Verification</th>
                    <th className="px-4 py-3">Completed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {snap.history.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No completed uploads recorded yet.
                      </td>
                    </tr>
                  ) : (
                    snap.history.map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-3 font-medium">{h.originalFilename}</td>
                        <td className="px-4 py-3">{h.eventTitle}</td>
                        <td className="px-4 py-3 font-mono">{h.mediaId}</td>
                        <td className="px-4 py-3">{h.uploadedVariants.join(', ') || 'duplicate'}</td>
                        <td className="px-4 py-3 text-emerald-500 font-medium">{h.verificationStatus}</td>
                        <td className="px-4 py-3">{new Date(h.completedAt).toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'settings' && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-sm max-w-2xl">
              <h2 className="font-semibold text-base">Bandwidth, Cache & Tray Preferences</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-medium mb-1">Max Upload Bandwidth (KB/s, 0 = Unlimited)</label>
                  <input
                    type="number"
                    min={0}
                    max={500000}
                    defaultValue={snap.settings.maxBandwidthKbps}
                    onBlur={async (e) => {
                      await window.luminaDesktop.updateSettings({ maxBandwidthKbps: Number(e.target.value) });
                      await loadSnapshot();
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Max Concurrent Uploads (1–8)</label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    defaultValue={snap.settings.maxConcurrentUploads}
                    onBlur={async (e) => {
                      await window.luminaDesktop.updateSettings({ maxConcurrentUploads: Number(e.target.value) });
                      await loadSnapshot();
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Max Staging Cache Limit (GB)</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    defaultValue={Math.round(snap.settings.maxCacheBytes / (1024 * 1024 * 1024))}
                    onBlur={async (e) => {
                      await window.luminaDesktop.updateSettings({
                        maxCacheBytes: Math.max(1, Number(e.target.value)) * 1024 * 1024 * 1024,
                      });
                      await loadSnapshot();
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Preview Max Dimension (px)</label>
                  <input
                    type="number"
                    min={800}
                    max={2560}
                    defaultValue={snap.settings.previewMaxDimension}
                    onBlur={async (e) => {
                      await window.luminaDesktop.updateSettings({ previewMaxDimension: Number(e.target.value) });
                      await loadSnapshot();
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
              </div>

              <div className="space-y-2 text-xs pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snap.settings.autoCleanupVerifiedStaging}
                    onChange={async (e) => {
                      await window.luminaDesktop.updateSettings({
                        autoCleanupVerifiedStaging: e.target.checked,
                      });
                      await loadSnapshot();
                    }}
                  />
                  <span>Safely delete verified staging copies only after backend completion confirmation</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snap.settings.minimizeToTrayOnClose}
                    onChange={async (e) => {
                      await window.luminaDesktop.updateSettings({
                        minimizeToTrayOnClose: e.target.checked,
                      });
                      await loadSnapshot();
                    }}
                  />
                  <span>Minimize to system tray when closing window (keeps tray icon visible)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snap.settings.openAtLogin}
                    onChange={async (e) => {
                      await window.luminaDesktop.updateSettings({ openAtLogin: e.target.checked });
                      await loadSnapshot();
                    }}
                  />
                  <span>Launch automatically at system sign-in</span>
                </label>
              </div>
            </div>
          )}

          {tab === 'diagnostics' && (
            <div className="space-y-4 max-w-3xl">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 text-xs space-y-2">
                <h2 className="text-base font-semibold">System Health & Media Codecs</h2>
                <div>App Version: <strong>{snap.diagnosticsMeta.appVersion}</strong></div>
                <div>OS / Arch: <strong>{snap.diagnosticsMeta.platform} ({snap.diagnosticsMeta.arch})</strong></div>
                <div>SQLite Database Integrity: <strong>{snap.diagnosticsMeta.sqliteHealthy ? 'OK (WAL)' : 'Recovered'}</strong></div>
                <div>Sharp Decoder: <strong>{snap.diagnosticsMeta.sharpAvailable ? 'Available' : 'Unavailable'}</strong></div>
                <div>FFmpeg / FFprobe: <strong>{snap.diagnosticsMeta.ffmpegAvailable ? 'Available (Genuine Frame Extraction)' : 'Fallback Only'}</strong></div>
                <div>API Connectivity: <strong>{snap.offline ? 'Offline' : 'Connected'}</strong></div>
              </div>

              <div className="flex flex-wrap gap-3 text-xs">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.luminaDesktop.cleanupCache();
                    setStatusNotice(
                      `Cleaned ${res.deletedCount} verified cache object(s), freeing ${formatDesktopBytes(res.freedBytes)}.`
                    );
                    await loadSnapshot();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Clean Verified Staging Cache
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.luminaDesktop.exportSanitizedDiagnostics();
                    if (res.exported) {
                      setStatusNotice(`Sanitized diagnostics report exported to ${res.filename}`);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export Sanitized Report (JSON)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await window.luminaDesktop.openLogsFolder();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  <Folder className="w-3.5 h-3.5" /> Open Logs Folder
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
