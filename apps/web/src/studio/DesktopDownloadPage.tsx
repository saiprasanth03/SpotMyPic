import { useQuery } from '@tanstack/react-query';
import { Download, Laptop, ShieldCheck, Terminal, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Badge, Card } from '@spotmypic/ui';
import { apiClient } from '../services/api';
import { formatBytes } from './eventHelpers';

export function DesktopDownloadPage() {
  const manifestQuery = useQuery({
    queryKey: ['desktop-release-manifest'],
    queryFn: () => apiClient.getDesktopReleaseManifest(),
  });

  const m = manifestQuery.data;

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">LuminaSync Desktop Auto Sync</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Non-destructive real-time folder watcher and resumable uploader for Windows and macOS workstations.
        </p>
      </div>

      <Card className="p-5 border-emerald-500/30 bg-emerald-500/5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
          <div className="text-sm space-y-1">
            <div className="font-semibold text-emerald-700 dark:text-emerald-300">
              Non-Negotiable Original File Protection
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              The desktop client opens photographer folders strictly read-only, copies stabilized media into an isolated app workspace, verifies SHA-256 checksums, and uploads optimized previews first — never moving, renaming, or deleting source originals.
            </p>
          </div>
        </div>
      </Card>

      {m && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {m.artifacts.map((art) => (
              <Card key={art.platform} className="p-5 min-w-0 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      <Laptop className="w-4 h-4 text-amber-500" />
                      <span>
                        {art.platform === 'windows'
                          ? 'Windows x64'
                          : art.platform === 'macos_arm64'
                            ? 'macOS Apple Silicon'
                            : 'macOS Intel x64'}
                      </span>
                    </div>
                    <Badge tone={art.available ? 'warning' : 'neutral'}>
                      {art.available ? 'Unsigned Local Build' : 'Not Built On Host'}
                    </Badge>
                  </div>
                  <div className="font-mono text-xs text-slate-500 break-all">{art.filename}</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{art.notes}</p>
                  {art.available && art.sha256 && (
                    <div className="text-[11px] font-mono bg-slate-100 dark:bg-slate-800 p-2 rounded break-all">
                      <div>Size: {formatBytes(art.sizeBytes ?? 0)}</div>
                      <div>SHA-256: {art.sha256}</div>
                    </div>
                  )}
                </div>

                {art.available && art.downloadPath ? (
                  <a
                    href={art.downloadPath}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-500"
                  >
                    <Download className="w-4 h-4" /> Download Unsigned Local Installer
                  </a>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-center text-xs text-slate-400">
                    Installer not generated on {m.hostPlatform}
                  </div>
                )}
              </Card>
            ))}
          </div>

          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <Terminal className="w-4 h-4 text-amber-500" />
              <span>Local Development & Packaging Commands</span>
            </div>
            <div className="space-y-2 text-xs font-mono bg-slate-900 text-slate-100 p-4 rounded-xl overflow-x-auto">
              <div># Run Electron desktop renderer + client in development</div>
              <div>{m.buildCommands.devDesktop}</div>
              <div className="pt-2"># Build unsigned local Windows x64 test installer (requires Windows)</div>
              <div>{m.buildCommands.packageWin}</div>
              <div className="pt-2"># Build macOS x64/arm64 DMG (requires Apple macOS hardware)</div>
              <div>{m.buildCommands.packageMac}</div>
            </div>
            <div className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{m.macOsLimitationNotice}</span>
            </div>
            <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
              <span>Version {m.version} · {m.ffmpegLicenseNote}</span>
            </div>
          </Card>
        </>
      )}

      <Card className="p-5 space-y-2 text-xs">
        <h2 className="text-sm font-semibold">Camera & Workflow Folder Setup Guide</h2>
        <ul className="list-disc pl-5 space-y-1 text-slate-600 dark:text-slate-300">
          <li><strong>Lightroom Classic Auto Import:</strong> Configure the desktop watcher on the Lightroom <em>Destination</em> folder (never the temporary watched incoming folder that Lightroom empties).</li>
          <li><strong>Lightroom Tethered Capture / Capture One / Canon EOS Utility / Sony Imaging Edge:</strong> Point the desktop folder watch directly to the active session capture folder; readiness checking waits until camera write buffers flush cleanly.</li>
          <li><strong>Premiere Pro / SD Card Imports:</strong> Choose &quot;Sync new files only&quot; when adding broad parent folders so historical archives are never uploaded unintentionally.</li>
        </ul>
      </Card>
    </div>
  );
}
