# Desktop Auto Sync Architecture (`@spotmypic/desktop`)

## Overview
The **LuminaSync Auto Sync** desktop application (`apps/desktop`) operates as an independent Electron client alongside the web control plane (`apps/web`) and REST API (`apps/api`). Photographers run it on workstation laptops or tethering computers during live weddings, concerts, corporate events, and shoots to copy and upload captured photos and videos without touching original files.

## Runtime & Stack
- **Electron Runtime:** Electron `35.7.5` (embedded Chromium + Node.js `v22.16.0`)
- **Main Process Bundle:** TypeScript checked via `tsconfig.main.json`, bundled as CommonJS (`apps/desktop/dist/main/index.cjs`) using `esbuild` (`apps/desktop/scripts/build-main.mjs`) with native external bindings (`electron`, `sharp`, `ffmpeg-static`, `ffprobe-static`).
- **Preload Bridge:** Compiled CommonJS (`apps/desktop/src/preload/preload.cts` -> `apps/desktop/dist/preload/preload.cjs`) using `contextBridge` inside `sandbox: true` and `contextIsolation: true`.
- **Renderer UI:** React 19 + Tailwind CSS v4 + Lucide Icons + i18next (`en`, `te`, `hi`) built via Vite (`apps/desktop/dist-renderer`).
- **Local Persistence:** Native `node:sqlite` (`DatabaseSync` with WAL journaling) in `AppData/LuminaSync/database/lumina-sync.sqlite` — zero native C++ `node-gyp` ABI mismatches across Electron packaging.
- **Filesystem Monitoring:** Chokidar v4 (`apps/desktop/src/file-watchers/folderWatcher.ts`) paired with deterministic read-only file readiness verification (`FileReadinessChecker`).
- **Media Processing:** Sharp (`libvips` JPEG/PNG/WebP/TIFF/EXIF rotation) + workspace-local `ffmpeg-static` (`GPL-3.0-or-later`) and `ffprobe-static` (`MIT`) for genuine video frame extraction.

## Process Boundary Architecture
1. **Main Process (`apps/desktop/src/main/index.ts`):** Owns filesystem access, `SourceReader`, SQLite queue, encrypted OS credential vault (`safeStorage`), Sharp/FFmpeg processing, background upload scheduler, tray icon, and OS `powerMonitor` sleep/wake lifecycle.
2. **Preload Script (`apps/desktop/src/preload/preload.cts`):** Exposes a narrow frozen `window.luminaDesktop` bridge. Exposes **no** file delete, source rename, source move, source write, or raw shell execution methods.
3. **Renderer (`apps/desktop/src/renderer/`):** Pure presentation & state reflection fed from main-process snapshots (`desktop:getSnapshot` / `desktop:snapshot`). Never receives AWS secrets or raw filesystem write primitives.

## Separate Application Workspace
Application-owned directories live exclusively under `app.getPath('userData')` (`%APPDATA%\LuminaSync` on Windows, `~/Library/Application Support/LuminaSync` on macOS):
- `staging/` — independent full-resolution staging copies
- `previews/` — <=2048px optimized JPEG previews
- `thumbnails/` — <=480px JPEG photo thumbnails / FFmpeg video posters
- `proxies/` — reserved for Phase 10 proxies
- `uploads/` — chunk transfer staging metadata
- `database/` — `lumina-sync.sqlite` (+ WAL files)
- `tmp/` — atomic copy temp staging
- `logs/` — rotated structured NDJSON diagnostic logs
