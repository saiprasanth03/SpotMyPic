# Desktop Application Packaging & Distribution

## Configuration (`apps/desktop/electron-builder.yml`)
- **App ID:** `com.luminasync.desktop`
- **Product Name:** `LuminaSync Auto Sync`
- **Electron Version:** `35.7.5` (Embedded Node `v22.16.0` with native `node:sqlite`)
- **Targets Configured:**
  - Windows `x64` (`portable` standalone executable `LuminaSync-AutoSync-0.1.0-x64.exe` / configurable NSIS target)
  - macOS `arm64` & `x64` (`dmg`, prepared with `identity: null` for local macOS build testing)
  - Linux (`AppImage`)

## Local Build & Packaging Commands
```bash
# Typecheck and compile Main (CJS bundle), Preload (CJS), and Vite Renderer
npm run build -w @spotmypic/desktop

# Unpacked directory check
npm run package:dir -w @spotmypic/desktop

# Build unsigned Windows x64 test executable (Windows host)
npm run package:win -w @spotmypic/desktop

# Build macOS DMG (requires macOS host hardware)
npm run package:mac -w @spotmypic/desktop
```

## Signing & Platform Limitations
- **Unsigned Local Windows Builds:** Phase 6 uses `signAndEditExecutable: false` and `forceCodeSigning: false`. Commercial Windows Authenticode / EV code-signing certificates were not purchased during development (`₹0` spend).
- **Pending macOS Verification:** Because Phase 6 development and QA were executed on Windows `x64`, `electron-builder --mac` builds, macOS Keychain `safeStorage`, macOS Folder Privacy TCC prompts, and notarized Gatekeeper flows remain **pending macOS hardware testing** and are not claimed as runtime-verified.
- **Bundled Native & Media License Notice:**
  - `sharp` (Apache-2.0)
  - `ffmpeg-static` (GPL-3.0-or-later static binaries resolved inside `node_modules`)
  - `ffprobe-static` (MIT wrapper)
  Review GPL-3.0-or-later license terms before distributing commercial bundles containing `ffmpeg-static` binaries, or allow external host/LGPL builds as configured via `FFMPEG_PATH`.
