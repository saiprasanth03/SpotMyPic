import { Pause, Play, RotateCcw, XCircle } from 'lucide-react';
import { formatDesktopBytes } from './SourceFoldersPage';
import type { DesktopSnapshotDto } from '../types';

export function UploadQueuePage({
  snap,
  onRefresh,
}: {
  snap: DesktopSnapshotDto;
  onRefresh: () => Promise<void>;
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Persistent SQLite Upload Queue ({snap.jobs.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Priority Order: New Photo Previews → Pending Previews → Full-Resolution Originals → Videos → Historical Imports
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={snap.settings.pauseFullResolutionUploads}
              onChange={async (e) => {
                await window.luminaDesktop.updateSettings({
                  pauseFullResolutionUploads: e.target.checked,
                });
                await onRefresh();
              }}
            />
            <span>Pause Full-Res Queue</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={snap.settings.pauseVideoUploads}
              onChange={async (e) => {
                await window.luminaDesktop.updateSettings({ pauseVideoUploads: e.target.checked });
                await onRefresh();
              }}
            />
            <span>Pause Video Queue</span>
          </label>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="px-4 py-3 font-medium">File</th>
              <th className="px-4 py-3 font-medium">Event</th>
              <th className="px-4 py-3 font-medium">Variant</th>
              <th className="px-4 py-3 font-medium">State</th>
              <th className="px-4 py-3 font-medium">Transferred</th>
              <th className="px-4 py-3 font-medium">Attempts</th>
              <th className="px-4 py-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {snap.jobs.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No upload jobs in queue yet.
                </td>
              </tr>
            ) : (
              snap.jobs.map((job) => (
                <tr key={job.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-white">{job.originalFilename}</div>
                    <div className="text-[11px] text-slate-500">
                      {job.mediaType.toUpperCase()} · {formatDesktopBytes(job.sourceSizeBytes)}
                    </div>
                    {job.lastError && (
                      <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5 max-w-xs truncate">
                        {job.lastError}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">{job.eventTitle}</td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {job.variantType}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full font-medium ${
                        job.state === 'completed'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : job.state === 'failed' || job.state === 'cancelled'
                            ? 'bg-red-500/15 text-red-500'
                            : 'bg-amber-500/15 text-amber-500'
                      }`}
                    >
                      {job.state}
                    </span>
                  </td>
                  <td className="px-4 py-3">{formatDesktopBytes(job.uploadedBytes)}</td>
                  <td className="px-4 py-3">{job.attemptCount}</td>
                  <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                    {['queued', 'uploading_preview', 'uploading_original', 'uploading_video', 'retry_scheduled'].includes(job.state) && (
                      <button
                        type="button"
                        title="Pause job"
                        onClick={async () => {
                          await window.luminaDesktop.pauseJob(job.id);
                          await onRefresh();
                        }}
                        className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        <Pause className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {['paused', 'failed'].includes(job.state) && (
                      <button
                        type="button"
                        title="Retry / Resume job"
                        onClick={async () => {
                          await window.luminaDesktop.resumeJob(job.id);
                          await onRefresh();
                        }}
                        className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        {job.state === 'failed' ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    {!['completed', 'cancelled'].includes(job.state) && (
                      <button
                        type="button"
                        title="Cancel job"
                        onClick={async () => {
                          await window.luminaDesktop.cancelJob(job.id);
                          await onRefresh();
                        }}
                        className="p-1.5 rounded-lg border border-red-300 dark:border-red-900 text-red-500 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
