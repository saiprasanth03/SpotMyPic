# Desktop Auto Sync Guide

**Status:** Implemented for Phase 6 (`@spotmypic/desktop`, Electron 35.7.5 + React + TypeScript + SQLite WAL). Verified on Windows x64 (`win32-x64`); macOS (`darwin`) build targets and Keychain `safeStorage` code paths are configured via `electron-builder.yml` and Electron APIs but untested on physical Apple hardware.

## Capabilities Implemented (Phase 6)

- **System Tray / Menu Bar Desktop App:** Runs cleanly in the background (`apps/desktop/src/main/tray/trayManager.ts`) with localized desktop UI (`en`, `te`, `hi`) for Studio Device Pairing, Monitored Source Folders, Live Upload Queue & History, Bandwidth/Pause Settings, and Redacted Diagnostics Export.
- **Universal Folder-Based Camera Ingestion:** Works alongside Adobe Lightroom Classic, Adobe Premiere Pro, Capture One, Canon EOS Utility, Sony Imaging Edge, Nikon NX Tether, SD card import folders, and local/network folders without direct proprietary USB SDK dependencies.
- **Strictly Non-Destructive Read-Only Workflow (`docs/ORIGINAL_FILE_PROTECTION.md`):** `SourceReader` copies using `O_RDONLY`, detects source mutations mid-copy (`SourceChangedDuringCopyError`), verifies SHA-256 invariance, and isolates all staging/previews/thumbs/SQLite queues strictly under `%AppData%/LuminaSync`.
- **Resilience & Security:** Readiness stability checks, Sharp oriented JPEG preview (`<=2048px`) + thumbnail (`<=480px`) generation, bundled FFmpeg frame extraction, preview-first upload followed by resumable multipart chunked source copy on the same logical `mediaId`, SQLite WAL offline queue + crash recovery, OS `safeStorage` token encryption, and immediate backend revocation (`DEVICE_REVOKED`).
