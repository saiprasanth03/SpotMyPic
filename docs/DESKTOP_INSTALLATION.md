# Desktop Auto Sync Installation & Local Setup

## Supported Platforms & Verified Environments
| OS Target | Architecture | Build & Packaging Status | Runtime Verification Status |
| :--- | :--- | :--- | :--- |
| **Windows 10 / 11** | `x64` | Built & packaged cleanly on Windows host (`electron-builder --win --x64`) | **Verified** (Vitest + real Electron GUI E2E + Windows packaging) |
| **macOS** | `arm64` & `x64` | Packaging configuration prepared in `apps/desktop/electron-builder.yml` | **Not Tested on Hardware** (developed on Windows; requires macOS machine for DMG build & Keychain QA) |

## Prerequisites (Local Development)
- Node.js `>= 20.0.0` (verified on `v24.21.0`) and npm `>= 10.0.0`
- Running local MongoDB (`npm run db:dev`) and API/Web server (`npm run dev`)
- Workspace dependencies installed (`npm install`)

## Launching in Development Mode
```bash
# 1. Build shared workspace libraries & desktop binaries
npm run build -w @spotmypic/desktop

# 2. Launch renderer dev server (port 5174) or built desktop window
npm run dev --workspace=@spotmypic/desktop
```

> [!NOTE]
> If launching `electron.exe` from an IDE-integrated terminal (such as VS Code or Electron-hosted shells), ensure `ELECTRON_RUN_AS_NODE` is unset in the shell environment before starting Electron so it launches with Chromium GUI bindings rather than plain Node mode.

## Bundled Media Processing Binaries (FFmpeg & FFprobe)
`ffmpeg-static` (`6.1.1`, `GPL-3.0-or-later`) and `ffprobe-static` (`4.0.2`, `MIT`) are resolved directly from workspace `node_modules` without modifying global Windows `PATH` or OS configuration. Genuine video frame thumbnails (`posterSource: "ffmpeg_frame"`) are extracted automatically when present; minimal container-only streams fall back cleanly to `"placeholder_svg"`.

## Unsigned Installer Limitations
- Local Windows builds generated during Phase 6 are **unsigned development builds**. Windows SmartScreen may prompt **"Windows protected your PC → More info → Run anyway"** until commercial Authenticode code signing is procured in production release phases.
- No paid Apple Developer ID certificates were purchased during Phase 6; macOS notarization and Gatekeeper signing remain deferred until a production macOS release phase.
