# Testing Strategy & Verification

## Test Layers

1. **Unit Tests (`packages/*/tests`):**
   - `packages/permissions/tests/permissions.test.ts` — RBAC permission evaluation & studio authority-ceiling checks.
   - `packages/configuration/tests/configuration.test.ts` — environment parsing, production mock-adapter rejection, centralized branding.
   - `packages/validation/tests/validation.test.ts` — Zod login & studio validation rules.
2. **Integration & Security Tests (`apps/api/tests`):**
   - `apps/api/tests/auth-and-tenancy.test.ts` — health/branding, refresh-token rotation + replay family revocation, Master Admin Studio A/B creation, cross-tenant isolation, studio suspension.
   - `apps/api/tests/security-and-db.test.ts` — `scrypt` (`N=65536,r=8,p=1`) unique per-password salts, transparent legacy `N=16384` hash migration on login, invalid credential & expired access token rejection, logout session revocation, unique MongoDB indexes, `PATCH /api/v1/admin/studios/:studioId` quota updates, `search` filter under `sanitizeFilter: true`, bidirectional Studio A <-> Studio B isolation, `studioId` spoofing prevention, and audit logs.
   - `apps/api/tests/phase3-team-and-roles.test.ts` — 28-scenario Phase 3 suite covering team invitations (create, resend rotation, accept, expired/reused/revoked rejection, duplicate membership prevention), concurrent atomic quota enforcement, custom roles (clone, studio uniqueness, cross-studio identical names, prompt permission updates on existing sessions), privilege escalation & self-modification blocks, concurrent last-owner protection, multi-studio removal preservation, cross-tenant team/role isolation, expired seat reclamation, `401` unauthenticated & restricted role `403` checks, and audit logs.
   - `apps/api/tests/phase4-events-and-qr.test.ts` — Phase 4 suite covering 22 built-in + custom event types, date & `maxRetentionDays` cap validation, explicit lifecycle transitions & immutable history, concurrent atomic `maxEvents` quota enforcement, sub-event CRUD & reordering, active same-studio event assignments, `EventAccessPolicyService` event-scoped enforcement & revocation, custom-role `requiresEventAssignment` preservation, real pixel-level PNG QR decoding (`pngjs` + `jsqr`), SVG & A5 Telugu PDF poster generation, allowlisted `/api/v1/public/events/:token` DTO checks, QR revoke/regenerate, and Master Admin cross-studio monitoring.
   - `apps/api/tests/phase5-media-and-storage.test.ts` — Phase 5 suite covering Sharp photo processing (EXIF orientation, thumbnail/preview, source-copy SHA-256 preservation), MP4 ISO BMFF video inspection & HTTP `206` Range seeking, idempotent completion, event-scoped duplicate detection, malicious PE/HTML/script/corrupt/oversized rejection, Photographer vs Videographer granular RBAC, cross-user completion blocks, preview-first attachment & protection, concurrent atomic `maxStorageBytes` reservation & reclamation, worker lease crash recovery, path traversal rejection, safe copy deletion quota release, expired media `410`, public QR zero-media-leakage, Master Admin storage monitor, and mocked AWS SDK v3 `S3StorageProvider` contract tests.
3. **End-to-End Live Browser Verification (`tests/e2e`):**
   - `tests/e2e/live-browser-verify.mjs` — 15 checks covering login, Master Admin studio/quota CRUD, suspend/activate, session refresh rotation, localization, responsive layouts, and Studio A/B isolation.
   - `tests/e2e/phase3-browser-verify.mjs` — 10 checks covering Studio Owner team management, dev invitation acceptance, restricted Photographer navigation & 403 API enforcement, custom role creation & assignment, activity drawer, member suspend/reactivate, team quota enforcement (`3 / 3`), localization (`en`/`te`/`hi`), dark/light themes, and desktop/tablet/mobile responsiveness.
   - `tests/e2e/phase4-browser-verify.mjs` — 10 checks covering 7-step Event Creation Wizard (corporate + private events + starter sub-event), `maxEvents=2` quota cap UI state, lifecycle transition to `LIVE`, team assignment, scannable QR generation & preview, unauthenticated `/e/:token` guest landing page, strict event-scoped Photographer visibility, Master Admin `/admin/events` monitoring, `en`/`te`/`hi` localization, and desktop/tablet/mobile responsiveness (all E2E scripts clean up only their own synthetic records via `tests/e2e/cleanup-synthetic.mjs`).
   - `tests/e2e/phase5-browser-verify.mjs` — 9 checks covering multi-photo + MP4 browser upload queue, live Sharp thumbnail + video poster rendering, full-screen private photo viewer & metadata/variants drawer, photo/video filter tabs, duplicate detection badge, safe platform-copy deletion & quota release, Photographer video `403` restriction, Master Admin `/admin/storage` monitor, `en`/`te`/`hi` localization, dark/light themes, and desktop/tablet/mobile responsiveness.
4. **Desktop Protection, Sync & API E2E Integration (`apps/desktop/tests` + `apps/api/tests` — Phase 6):**
   - `apps/desktop/tests/desktop-protection-and-queue.test.ts` — Section 34 original file SHA-256 invariance across copy/processing/corrupt SQLite DB/cancel/retry/IPC attacks, `SourceReader` no-delete API surface, traversal/symlink/junction/hardlink/overlap guards, Section 35 readiness checker + bundled FFmpeg frame extraction + timed token-bucket bandwidth throttling + IPC sender checks + redacted diagnostics + vault encryption, and Section 37 100-photo burst benchmark.
   - `apps/api/tests/phase6-devices-and-desktop-sync.test.ts` — Device pairing, multi-studio choice, event-scoped token access, `maxDevices` quota enforcement, preview-first upload + same-`mediaId` full-res attachment, SHA-256 duplicate skip, genuine multipart chunk resume across simulated restart, offline queue + reconnect revocation revalidation, and mid-upload `DEVICE_REVOKED` termination.
   - `tests/e2e/phase6-browser-verify.mjs` — Web Portal Devices management (`/studio/devices`, rename/revoke), Desktop Downloads (`/studio/downloads`), Master Admin device monitoring, `en`/`te`/`hi` localization, and responsiveness.
   - `tests/e2e/phase6-electron-verify.mjs` — Real Electron `35.7.5` BrowserWindow launch (`hasProcess:false`, `contextIsolation:true`), live UI pairing, folder watch, real `IMG_ELECTRON_001.jpg` drop -> auto-sync -> `verified_sha256`, and byte-for-byte original SHA-256 invariance.
   - `docs/PHASE6_MANUAL_VERIFICATION.md` — **Project-owner-reported manual verification results (`24/24` checks passed)** on the tested Windows development environment (local stack, Master Admin auth, Studio/Photographer onboarding, event assignment, desktop app pairing, source monitoring, 5-photo sync, preview + full-res, duplicate prevention, SHA-256 original file protection, safe web deletion & no re-upload, SQLite offline queue + desktop restart recovery, upload resumption, and device revocation). macOS testing, real-camera compatibility, production code signing, commercial licensing review, and live AWS integration remain explicitly **pending**.
5. **Load Tests (`tests/e2e` — Phase 13):**
   - k6 load testing targeting 100+ studio concurrency before production rollout.

## Running Verification Commands

```bash
npm run build
npm run typecheck
npm run lint
npm test
# With local db:dev and npm run dev running:
node tests/e2e/live-browser-verify.mjs
```
