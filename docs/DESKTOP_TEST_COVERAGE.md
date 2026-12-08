# Phase 6 Desktop Test Coverage Matrix

## Suite Inventory (Phase 6 Verified Execution)
- **Automated Unit, Protection, Security & Performance Suite:** `apps/desktop/tests/desktop-protection-and-queue.test.ts` (Vitest)
- **Automated Desktop + Backend API End-to-End Integration Suite:** `apps/api/tests/phase6-devices-and-desktop-sync.test.ts` (Vitest + MongoDB Memory Server + live Express server + `DesktopSyncEngine`)
- **Playwright Web Portal Browser Suite (Phase 6):** `tests/e2e/phase6-browser-verify.mjs`
- **Playwright Real Electron Window E2E Suite:** `tests/e2e/phase6-electron-verify.mjs`
- **Project-Owner-Reported Manual Verification Suite (`Windows Dev`):** `docs/PHASE6_MANUAL_VERIFICATION.md` (**24/24** project-owner-reported manual checks passed on Windows development environment)
- **Regression Suites:** Phases 0–5 unit/integration/security suites (`apps/api/tests/*`, `packages/*/tests/*`) + 4 Playwright web suites (`live-browser-verify.mjs`, `phase3-browser-verify.mjs`, `phase4-browser-verify.mjs`, `phase5-browser-verify.mjs`).

## Feature & Threat Coverage Matrix
| Requirement Area | Exact Verification File / Test Case | Verified Scope |
| :--- | :--- | :--- |
| Original File Invariance (copy, processing, corruption, cancel, retry, IPC attacks) | `desktop-protection-and-queue.test.ts` (`Section 34`) | Byte-for-byte SHA-256, size & `mtimeMs` verified |
| `SourceReader` no-delete API surface | `desktop-protection-and-queue.test.ts` (`Section 34`) | Method surface & `O_RDONLY` enforced |
| Traversal, Symlink, Windows Junction, Hard Link (`nlink > 1`) & Overlap blocks | `desktop-protection-and-queue.test.ts` (`Section 34`) | OS & boundary enforcement verified |
| File changing mid-copy (`SourceChangedDuringCopyError`) | `desktop-protection-and-queue.test.ts` (`Section 34`) | Partial staging dropped cleanly, original intact |
| File Readiness Checker (`.tmp`/`.lrcat` ignored, size growth wait, stability ready) | `desktop-protection-and-queue.test.ts` (`Section 35`) | Deterministic readiness window verified |
| Genuine FFmpeg frame extraction vs fallback | `desktop-protection-and-queue.test.ts` + `phase5-media-and-storage.test.ts` | Synthetic MP4 frame extracted (`ffmpeg_frame`) |
| Bandwidth Token-Bucket Limiter | `desktop-protection-and-queue.test.ts` (`Section 35`) | Real timed throttle verified (`>= 800ms` at 64 KB/s) |
| IPC Sender Validation & Redacted Diagnostics & Vault Encryption | `desktop-protection-and-queue.test.ts` (`Section 35`) | Untrusted frame URLs blocked; secrets scrubbed |
| SQLite Corrupt Recovery without touching source files | `desktop-protection-and-queue.test.ts` (`Section 34`) | Auto-quarantine + fresh DB verified |
| 100-Photo Burst Performance Benchmark | `desktop-protection-and-queue.test.ts` (`Section 37`) | Real timing, SHA-256 & RSS measured |
| Pair, Multi-Studio Choice, Event Scoping (`Ev A` only), `maxDevices` Quota | `phase6-devices-and-desktop-sync.test.ts` | Full backend API & quota verified |
| Preview-First Upload + Same `mediaId` Full-Res Attachment + Duplicate SHA Skip | `phase6-devices-and-desktop-sync.test.ts` & `phase6-electron-verify.mjs` | Single logical gallery record (`ready`) verified |
| Genuine Multipart Chunk Resume across App Restart | `phase6-devices-and-desktop-sync.test.ts` | Part 1 checkpointed -> restarted -> completed |
| Offline Queue + Restart + Reconnect Re-Authorization | `phase6-devices-and-desktop-sync.test.ts` | Revoked offline assignment blocked (`failed`) |
| Mid-Upload & Post-Pair Device Revocation (`DEVICE_REVOKED`) | `phase6-devices-and-desktop-sync.test.ts` | Refresh blocked, pending session aborted, quota freed |
| Real Electron Window Launch, Sandbox (`hasProcess:false`), E2E Drop -> Upload -> Gallery | `phase6-electron-verify.mjs` | Real Electron 35.7.5 GUI verified |
| Web Dashboard Devices Page, Rename, Revoke, Downloads Page, Master Admin Card | `phase6-browser-verify.mjs` | Live Chrome UI verified across viewports |

## Explicitly Pending Outside Tested Windows Development Verification
- Live macOS build, macOS Keychain `safeStorage`, TCC folder prompts, and DMG runtime QA (requires macOS host).
- Real physical camera hardware & live tether workflow compatibility testing.
- Paid Authenticode / Apple Notarization production code signing.
- Commercial licensing compliance review (`ffmpeg-static` `GPL-3.0-or-later`, `ffprobe-static` `MIT`, `sharp` `Apache-2.0`).
- Live AWS S3 / SQS bucket execution and integration (tested via mocked SDK contracts at `₹0` cloud cost).
- Native proprietary RAW pixel decoding beyond source-copy preservation (deferred to future licensed decoder work).
