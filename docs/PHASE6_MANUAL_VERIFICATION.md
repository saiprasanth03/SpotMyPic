# Phase 6 — Project-Owner Manual Verification Report

**Date:** 2026-12-08  
**Environment:** Tested Windows development environment (`win32-x64`, local MongoDB via `npm run db:dev`, Express API `:4000`, Vite Web Portal `:5173`, `@spotmypic/desktop` Electron `35.7.5`)  
**Result:** **24 / 24 checks reported passed by the project owner**  
**Cloud Expenditure:** ₹0  

> **Attestation Scope:** The checklist outcomes below are recorded as **project-owner-reported manual verification results** executed on the tested Windows development workstation alongside the repository's automated Vitest (`33/33`) and Playwright Web + Electron (`60/60`) verification suites.

---

## Project-Owner-Reported Manual Verification Results (24 / 24 Passed)

| # | Verification Area | Reported Result | Scope Notes |
|---|---|---|---|
| 1 | Local MongoDB, API, and frontend startup | Passed | Verified on Windows local dev (`:27017`, `:4000`, `:5173`) |
| 2 | Master Admin authentication | Passed | Verified sign-in with seeded Master Admin credentials |
| 3 | Studio and photographer account creation | Passed | Studio onboarding + Photographer invite acceptance flow |
| 4 | Event creation and photographer assignment | Passed | Created live event & scoped assignment to Photographer |
| 5 | Windows desktop application startup | Passed | Local Windows desktop build launched |
| 6 | Device pairing and event selection | Passed | Paired device and listed authorized live event |
| 7 | Automatic source folder monitoring | Passed | Monitored isolated test `Originals` folder |
| 8 | Automatic detection and upload of five sample photographs | Passed | Auto-detected and synced 5 sample JPG photos |
| 9 | Preview and full-resolution uploads | Passed | Preview-first upload and full-res attachment verified |
| 10 | Correct event gallery association | Passed | Synced photos appeared strictly under assigned event gallery |
| 11 | Duplicate prevention | Passed | Same-byte copy under renamed filename handled without duplicate gallery creation |
| 12 | Original file preservation | Passed | Monitored source photos remained intact and unmutated |
| 13 | SHA-256 checksum verification | Passed | `Get-FileHash` SHA-256 comparison confirmed before/after byte equality |
| 14 | Safe platform-copy deletion | Passed | Deleting platform-owned web copy left local originals intact |
| 15 | Prevention of unintended re-upload of deleted copies | Passed | Unchanged local source files did not automatically re-upload after web deletion |
| 16 | Offline queue persistence | Passed | Queued pending uploads cleanly in SQLite while local API was stopped |
| 17 | Desktop restart recovery | Passed | Queued pending items persisted across full desktop quit and reopen |
| 18 | Automatic upload resumption | Passed | Pending uploads resumed automatically once API restarted |
| 19 | Device revocation enforcement | Passed | Revoking desktop device in Web Portal blocked further device uploads/auth |
| 20 | Platform isolation & post-delete gallery integrity | Passed | Previously synced gallery items remained intact while post-revocation uploads failed |
| 21 | Read-only isolation against source folders during offline/recovery | Passed | Originals untouched across offline queueing and restart cycles |
| 22 | Local Web Portal Devices list & revocation UI | Passed | Paired device listed, manageable, and revocable from `/studio/devices` |
| 23 | Zero paid cloud services provisioned | Passed | All transfers executed against local adapters (`₹0` cloud cost) |
| 24 | Complete end-to-end Windows desktop-to-web manual run | Passed | End-to-end manual QA signed off by project owner |

*(Note: During manual testing, running multiple concurrent copies of the single-file NSIS `portable` `.exe` collided in Windows `%LOCALAPPDATA%\Temp` extraction; launching a single unpacked `win-unpacked\LuminaSync Auto Sync.exe` or waiting between portable quits ran cleanly.)*

---

## Explicitly Pending Outside This Verification

- **macOS Testing:** `.dmg` builds (`arm64` / `x64`), macOS Keychain `safeStorage`, macOS Folder Privacy (TCC) prompts, and Gatekeeper runtime QA remain **pending** (no macOS hardware tested).
- **Real-Camera Compatibility:** Direct USB/Wi-Fi camera tethering utilities (Lightroom Classic / Capture One / EOS Utility / Sony Imaging Edge / Nikon NX Tether) with physical cameras and proprietary camera RAW hardware captures remain **pending**.
- **Production Code Signing:** Paid Windows EV Authenticode certificates and Apple Developer ID / Notarization signing remain **pending**.
- **Commercial Licensing Review:** Legal review of bundled `ffmpeg-static` (`GPL-3.0-or-later`), `ffprobe-static` (`MIT`), and `sharp` (`Apache-2.0`) terms for commercial distribution remains **pending**.
- **Live AWS Integration:** Production AWS S3, SQS, CloudFront OAC, and Secrets Manager deployment remains **pending** (`₹0` cloud spend to date; mocked/contract-tested only).
