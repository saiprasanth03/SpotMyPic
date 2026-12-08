import { useState } from 'react';
import { FolderPlus, Folder, Trash2, Shield, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { DeviceAuthorizedEventDto, UploadSource } from '@spotmypic/shared-types';
import type { DesktopSnapshotDto, FolderScanResultDto } from '../types';

export function formatDesktopBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let v = bytes;
  while (v >= 1024 && idx < units.length - 1) {
    v /= 1024;
    idx++;
  }
  return `${v.toFixed(v >= 10 || idx === 0 ? 1 : 2)} ${units[idx]}`;
}

export function SourceFoldersPage({
  snap,
  events,
  canUploadPhoto,
  canUploadVideo,
  onRefresh,
}: {
  snap: DesktopSnapshotDto;
  events: DeviceAuthorizedEventDto[];
  canUploadPhoto: boolean;
  canUploadVideo: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [folderPath, setFolderPath] = useState('');
  const [eventId, setEventId] = useState(events[0]?.event.id || '');
  const [subEventId, setSubEventId] = useState('');
  const [uploadSource, setUploadSource] = useState<UploadSource>('desktop_folder_watch');
  const [recursive, setRecursive] = useState(true);
  const [allowPhoto, setAllowPhoto] = useState(canUploadPhoto);
  const [allowVideo, setAllowVideo] = useState(false);
  const [previewFirst, setPreviewFirst] = useState(true);
  const [fullResUpload, setFullResUpload] = useState(true);
  const [existingPolicy, setExistingPolicy] = useState<'new_only' | 'import_existing_and_new'>('new_only');
  const [scanSummary, setScanSummary] = useState<FolderScanResultDto | null>(null);
  const [confirmHistorical, setConfirmHistorical] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedEventDto = events.find((e) => e.event.id === (eventId || events[0]?.event.id));

  const runScan = async (targetPath: string) => {
    if (!targetPath) return;
    try {
      const scan = await window.luminaDesktop.scanFolder({
        folderPath: targetPath,
        recursive,
        allowPhoto,
        allowVideo,
      });
      setScanSummary(scan);
      setConfirmHistorical(false);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBrowseFolder = async () => {
    setError(null);
    try {
      const picked = await window.luminaDesktop.selectFolderDialog();
      if (!picked.canceled && picked.folderPath) {
        setFolderPath(picked.folderPath);
        await runScan(picked.folderPath);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddFolder = async () => {
    if (!folderPath) {
      setError('Select or enter a local folder path first.');
      return;
    }
    const chosenEv = selectedEventDto?.event;
    if (!chosenEv) {
      setError('No authorized event selected.');
      return;
    }
    if (
      existingPolicy === 'import_existing_and_new' &&
      scanSummary &&
      scanSummary.eligibleCount >= 10 &&
      !confirmHistorical
    ) {
      setError('Please confirm existing archive import below before starting synchronization.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const chosenSub = selectedEventDto.subEvents.find((s) => s.id === subEventId);
      await window.luminaDesktop.addMonitoredFolder({
        folderPath,
        eventId: chosenEv.id,
        eventTitle: chosenEv.title,
        subEventId: chosenSub ? chosenSub.id : null,
        subEventTitle: chosenSub ? chosenSub.title : null,
        uploadSource,
        recursive,
        allowPhoto,
        allowVideo,
        previewFirst,
        fullResUpload,
        existingPolicy,
      });
      setFolderPath('');
      setScanSummary(null);
      setConfirmHistorical(false);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Add Monitored Source Folder (Read-Only Watch)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Supports camera transfer folders, Lightroom Tethered/Auto-Import destinations, Capture One, Canon/Sony/Nikon utilities, SD imports, and Premiere media folders.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium">
            <Shield className="w-3.5 h-3.5" /> Source files never modified or deleted
          </span>
        </div>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm text-red-600 dark:text-red-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2 flex gap-2">
            <input
              type="text"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              placeholder="C:\\Events\\Wedding\\Originals or /Users/studio/Pictures/Shoot"
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleBrowseFolder}
              className="rounded-xl bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 text-white px-4 py-2 text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" /> Browse Folder
            </button>
            {folderPath && (
              <button
                type="button"
                onClick={() => runScan(folderPath)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-sm cursor-pointer"
              >
                Scan Counts
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Authorized Event</label>
            <select
              value={eventId || events[0]?.event.id || ''}
              onChange={(e) => {
                setEventId(e.target.value);
                setSubEventId('');
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            >
              {events.length === 0 ? (
                <option value="">No assigned active events</option>
              ) : (
                events.map((ev) => (
                  <option key={ev.event.id} value={ev.event.id}>
                    {ev.event.title} ({ev.event.status.toUpperCase()})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Sub-Event (Optional)</label>
            <select
              value={subEventId}
              onChange={(e) => setSubEventId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            >
              <option value="">All / Event Root</option>
              {(selectedEventDto?.subEvents || []).map((se) => (
                <option key={se.id} value={se.id}>
                  {se.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Workflow Source Type</label>
            <select
              value={uploadSource}
              onChange={(e) => setUploadSource(e.target.value as UploadSource)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            >
              <option value="desktop_folder_watch">Folder Watch (Lightroom / Capture One / Camera Utility)</option>
              <option value="desktop_usb_tether">Tethered Destination Folder</option>
              <option value="desktop_sd_import">SD Card Import Folder</option>
              <option value="desktop_manual">Desktop Manual Folder</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Existing Files Policy</label>
            <select
              value={existingPolicy}
              onChange={(e) =>
                setExistingPolicy(e.target.value as 'new_only' | 'import_existing_and_new')
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            >
              <option value="new_only">Sync new files only (Default & Recommended)</option>
              <option value="import_existing_and_new">Import existing eligible files + sync new files</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-5 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={recursive} onChange={(e) => setRecursive(e.target.checked)} />
            <span>Monitor subfolders recursively</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canUploadPhoto}
              checked={allowPhoto && canUploadPhoto}
              onChange={(e) => setAllowPhoto(e.target.checked)}
            />
            <span>Photos {!canUploadPhoto && '(No Permission)'}</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canUploadVideo}
              checked={allowVideo && canUploadVideo}
              onChange={(e) => setAllowVideo(e.target.checked)}
            />
            <span>Videos {!canUploadVideo && '(No Permission)'}</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={previewFirst} onChange={(e) => setPreviewFirst(e.target.checked)} />
            <span>Preview-First Fast Sync</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={fullResUpload} onChange={(e) => setFullResUpload(e.target.checked)} />
            <span>Background Full-Res Copy</span>
          </label>
        </div>

        {scanSummary && (
          <div className="rounded-xl bg-slate-100 dark:bg-slate-800/70 p-4 text-xs space-y-2 border border-slate-200 dark:border-slate-700">
            <div className="font-semibold text-slate-800 dark:text-slate-100">
              Folder Pre-Sync Scan Result
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>Eligible Files: <strong>{scanSummary.eligibleCount}</strong></div>
              <div>Photos / Videos: <strong>{scanSummary.photoCount} / {scanSummary.videoCount}</strong></div>
              <div>Total Size: <strong>{formatDesktopBytes(scanSummary.totalBytes)}</strong></div>
              <div>
                Studio Quota Left:{' '}
                <strong>
                  {snap.storageQuota
                    ? formatDesktopBytes(snap.storageQuota.availableStorageBytes)
                    : 'Fetching…'}
                </strong>
              </div>
            </div>
            {existingPolicy === 'import_existing_and_new' && scanSummary.eligibleCount >= 10 && (
              <label className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-medium pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmHistorical}
                  onChange={(e) => setConfirmHistorical(e.target.checked)}
                />
                <span>
                  I confirm queuing {scanSummary.eligibleCount} existing files ({formatDesktopBytes(scanSummary.totalBytes)}) for copy & upload.
                </span>
              </label>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy || events.length === 0}
            onClick={handleAddFolder}
            className="rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white px-5 py-2 text-sm font-semibold cursor-pointer"
          >
            {busy ? 'Starting Read-Only Watch…' : 'Start Monitoring Folder'}
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
          Active Monitored Folders ({snap.folders.length})
        </h3>
        {snap.folders.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No folders monitored yet. Add a folder above to start automatic non-destructive detection.
          </p>
        ) : (
          <div className="space-y-3">
            {snap.folders.map((fld) => (
              <div
                key={fld.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="font-mono text-xs truncate text-slate-800 dark:text-slate-100">
                      {fld.folderPath}
                    </span>
                    {fld.accessible ? (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500">
                        <CheckCircle2 className="w-3 h-3" /> Accessible
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500">
                        <AlertCircle className="w-3 h-3" /> Drive Disconnected
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Event: <strong>{fld.eventTitle}</strong>
                    {fld.subEventTitle ? ` → ${fld.subEventTitle}` : ''} · Policy:{' '}
                    {fld.existingPolicy === 'new_only' ? 'New files only' : 'Existing + new'} ·{' '}
                    {fld.allowPhoto ? 'Photos' : ''} {fld.allowVideo ? 'Videos' : ''} ·{' '}
                    {fld.previewFirst ? 'Preview-First' : 'Direct Source'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await window.luminaDesktop.removeMonitoredFolder(fld.id);
                    await onRefresh();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-slate-500" />
                  Stop Monitoring Only
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
