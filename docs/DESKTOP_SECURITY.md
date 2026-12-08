# Desktop Auto Sync Security Architecture

## Electron Sandbox & Process Isolation
- **`nodeIntegration: false`** — Renderer has zero Node.js `require`, `process`, or filesystem access.
- **`contextIsolation: true`** — Preload API runs in an isolated context and freezes `window.luminaDesktop`.
- **`sandbox: true`** — Chromium OS renderer sandboxing enabled cleanly (`src/preload/preload.cts` -> `dist/preload/preload.cjs`).
- **Strict Content Security Policy (CSP):** Restricts script execution strictly to `'self'` and permits API connections only to configured backend origin (`http://localhost:4000` in dev) and `'self'`.
- **Navigation & Popups Blocked:** `will-navigate` and `setWindowOpenHandler` block all external origins and popup windows.

## Typed IPC Validation (`apps/desktop/src/main/ipc/`)
1. **Sender Origin Verification (`assertTrustedIpcSender`):** Rejects any IPC invocation not coming from `file://` packaged UI or local dev renderer origin.
2. **Strict Zod Schemas:** Every IPC payload (`pairDevice`, `scanFolder`, `addMonitoredFolder`, `updateSettings`, job IDs) is schema-validated before reaching `DesktopSyncEngine`.
3. **Zero Destructive Source APIs:** No IPC handler or `SourceReader` method accepts source delete, source move, source rename, chmod, shell exec, or arbitrary path deletion.

## Non-Negotiable Original File Protection
- `SourceReader` enforces canonical `realpath` resolution inside explicitly authorized roots, rejects symlinks/Windows junctions along every path segment, opens originals strictly `O_RDONLY`, detects mid-copy mutations (`SourceChangedDuringCopyError`), and discards incomplete temp staging copies only.
- `WorkspaceManager.verifyCacheFileOwnership` allows cache deletion **only** on tracked single files (`lstat.isFile()`, `!isSymbolicLink()`, `nlink === 1`) inside deletable workspace folders (`staging/`, `previews/`, `thumbnails/`, `proxies/`, `tmp/`) that never overlap monitored roots.

## Secret Redaction & Privacy
- Credentials reside exclusively in OS-protected `safeStorage` (`device-vault.enc`) — never in SQLite or logs.
- AWS S3 keys/secrets are **never** exposed to the desktop app (uploads use backend-minted scoped URLs/local upload endpoints).
- `DiagnosticLogger` automatically scrubs JWTs, Bearer headers, query `token=`/`Signature=` parameters, passwords, AWS access key prefixes, and user home directories before export.
- Studio Web Portal (`StudioDevicesPage`) shows only device names, OS/version, heartbeats, and uploaded filenames — **never** local photographer folder paths.
