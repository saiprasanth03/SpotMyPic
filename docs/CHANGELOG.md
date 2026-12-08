# Changelog

All notable changes to this project will be documented in this file.

## [0.5.0-phase6] - 2026-12-08

### Added & Improved
- **Pre-Phase 6 Stabilization (`@spotmypic/api`, `@spotmypic/shared-types`, `@spotmypic/validation`):** Bundled `ffmpeg-static@5.3.0` & `ffprobe-static@3.1.0` locally (`@spotmypic/api` and `@spotmypic/desktop`), distinguished `posterSource: 'ffmpeg_frame' | 'placeholder_svg'`, hardened `parseIsoBmffFallback` 64-bit box & `mvhd` v1 bounds, enforced `409 VARIANT_ALREADY_EXISTS`, and added live studio/membership/media checks on `/local-stream`.
- **Desktop Device Auth, Revocation & Releases (`@spotmypic/api`, `@spotmypic/permissions`, `@spotmypic/sdk`):** Added `StudioDevice` (`studioDevices`, 21st Mongoose model), device-bound JWT (`deviceId`) & refresh family tracking, `/api/v1/devices/*`, `/api/v1/studio/devices*`, `/api/v1/studio/desktop-releases*`, `/api/v1/admin/devices*`, atomic `maxDevices` quota enforcement, and immediate `DEVICE_REVOKED` termination across `authenticate` and `UploadService`.
- **Universal Non-Destructive Desktop App (`@spotmypic/desktop`):** Built Electron `35.7.5` Auto Sync tray application with strict read-only `O_RDONLY` `SourceReader`, `WorkspaceManager` (`AppData/LuminaSync/*` overlap/symlink/junction/hardlink cleanup protection), `FileReadinessChecker`, `LocalProcessor` (`sharp` EXIF-oriented previews `<=2048px` & thumbs `<=480px`, bundled FFmpeg frame extraction, RAW preservation), SQLite WAL queue + corrupt DB quarantine & crash recovery, `DeviceAuthManager` (`safeStorage` / AES-256-GCM vault), `chokidar` watchers, `ResumableUploader` (real timed token-bucket bandwidth throttling & multipart resume), offline re-authorization, secure IPC (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, Zod & sender checks), redacted NDJSON logs, React UI (`en`, `te`, `hi`), and unsigned Windows x64 portable executable (`LuminaSync-AutoSync-0.1.0-x64.exe`).
- **Web Portal & Verification (`@spotmypic/web`, `tests/*`):** Added `StudioDevicesPage`, `DesktopDownloadPage`, Master Admin Desktop Sync Devices telemetry card, `33/33` Vitest tests (`10` files), `53/53` Web Playwright checks, `7/7` real Electron GUI checks, and `24/24` project-owner-reported manual Windows verification checks documented in `docs/PHASE6_MANUAL_VERIFICATION.md`, along with API worker DB resilience (`mediaWorker.service.ts` / `database.ts`), `API_UNREACHABLE` login error clarity (`@spotmypic/sdk` / `LoginPage.tsx`), and startup `retry_scheduled` offline recovery (`crashRecovery.ts`). Phase 6 marked completed for the tested Windows development environment; macOS testing, real-camera compatibility, production code signing, commercial licensing review, and live AWS integration remain explicitly pending.

## [0.4.0-phase5] - 2026-12-08

### Added & Improved
- **Storage Provider Architecture (`@spotmypic/api`):** Extended `IStorageProvider` with signed upload targets, multipart lifecycle, object metadata, SHA-256 checksums, byte-Range streaming, and health checks. Hardened `LocalStorageProvider` (`.local-storage/media/` root isolation, `lstatSync`/`realpathSync` symlink and Windows junction escape prevention, atomic staged writes, short-lived HMAC-SHA256 upload/stream tokens) and implemented full AWS SDK v3 `S3StorageProvider` (`ap-south-1`, `AES256` SSE, multipart/presigned URLs).
- **Upload Pipeline, Quotas & Background Worker:** Added `Media`, `MediaVariant`, `UploadSession`, `ProcessingJob`, and `MediaUsageRecord` models; atomic byte reservation counters on `StudioQuotaModel`; magic-byte signature validation (`inspectMediaSignature`); `ImageProcessorService` (`sharp`, EXIF rotation, GPS stripping, `<=480px` thumb & `<=2048px` preview, pixel/dimension limits); `VideoProcessorService` (`ffprobe`/`ffmpeg` detection + ISO BMFF/WebM fallback & poster rendering); `MediaWorkerService` (lease recovery, retries, dead-lettering); `UploadService` (preview-first contracts & event-scoped SHA-256 duplicates); and `MediaDeletionService` (safe copy-only deletion & post-confirm quota release).
- **Media Manager, Private Viewer & Admin Storage Monitor (`@spotmypic/web`):** Added `EventMediaTab` (drag-drop upload queue, filters, cursor pagination, bulk move/retry/unpublish/delete, format matrix modal), `MediaViewerModal` (zoom, metadata/variants drawer, HTTP `206` Range video playback), `MasterAdminStoragePage` (`/admin/storage`), and live `StudioDashboard` storage telemetry.
- **Verification & Documentation:** Added `phase5-media-and-storage.test.ts` and `tests/e2e/phase5-browser-verify.mjs` (bringing total verification to 27/27 automated Vitest tests and 44/44 Playwright browser checks), created 5 media/storage/format docs, and updated all existing project documentation and OpenAPI specs.

## [0.3.0-phase4] - 2026-12-08

### Added & Improved
- **Pre-Phase 4 Stabilization:**
  - Upgraded `scrypt` hashing parameters from `N=16384` to `N=65536, r=8, p=1` (explicit `maxmem > 128 MiB`) with transparent on-login migration (`needsPasswordRehash`) from legacy hashes.
  - Added concurrent last active `studio_owner` rollback invariant protection in `StudioTeamService` and custom-role bypass prevention (`requiresEventAssignment`) in `StudioRolesService`.
  - Introduced `React.lazy` + `Suspense` route-based code splitting across all `@spotmypic/web` routes and safe per-run synthetic DB cleanup (`cleanup-synthetic.mjs`) for Playwright E2E scripts.
- **Event Management, Sub-Events & Event Access Control (`@spotmypic/api`, `@spotmypic/web`):**
  - Added `EventModel`, `SubEventModel`, `EventAssignmentModel`, `EventAccessLinkModel`, `EventStatusHistoryModel`, atomic `StudioQuota.usedEvents` counter, explicit lifecycle state machine transitions, retention cap enforcement, `EventAccessPolicyService`, `EventService`, `SubEventService`, and `EventAssignmentService`.
  - Built `StudioEventsPage`, 7-step `EventCreationWizard`, 9-tab `EventDetailsPage`, `EventQrTab`, and Master Admin `MasterAdminEventsPage` (`/admin/events`).
- **Opaque QR Codes, Printable Posters & Public Landing:**
  - Added `EventQrService` (`crypto.randomBytes` opaque tokens, `qrcode` PNG/SVG generation, `pdfkit` A4/A5 `en`/`te`/`hi` posters with Unicode `Nirmala.ttc` support) and `PublicEventRouter` (`/api/v1/public/events/:token` + `PublicEventLandingPage` `/e/:token` strictly returning allowlisted public DTOs).
- **Verification & Documentation:**
  - Added `apps/api/tests/phase4-events-and-qr.test.ts` (including pixel-level `pngjs` + `jsqr` QR verification) and `tests/e2e/phase4-browser-verify.mjs` (10/10 checks), bringing automated tests to 24/24 across 7 files and E2E checks to 35/35 across 3 suites.
  - Added `docs/EVENT_MANAGEMENT.md`, `docs/EVENT_ACCESS_CONTROL.md`, `docs/QR_CODE_SYSTEM.md`, and updated existing specs and OpenAPI definitions.

## [0.2.0-phase3] - 2026-12-07

### Added
- **Categorized Permissions & Event Policy Foundation (`@spotmypic/permissions`, `@spotmypic/shared-types`):** Registered 51 studio permissions across 15 categories (marking planned Phases 4–12 permissions explicitly), 8 predefined protected studio roles, authority-ceiling checks, and Phase 4 event-level access interfaces (`EventAssignmentPolicyContext`, `IEventAccessResolver`, `canAccessStudioEvent`).
- **Studio Team & Invitation Backend (`@spotmypic/api`):** Added `TeamInvitationModel`, extended `UserModel`, `RoleModel`, `StudioMembershipModel`, `StudioQuotaModel`, and `AuditLogModel`; implemented `StudioTeamService`, `StudioRolesService`, `ensurePredefinedStudioRoles`, atomic concurrent team-quota reservation, single-use expiring SHA-256 invitation tokens (with dev-only URLs), prompt DB permission resolution, last active owner protection, and full OpenAPI updates.
- **Studio Team & Roles Frontend (`@spotmypic/web`):** Added `StudioTeamPage`, `StudioRolesPage`, `AcceptInvitationPage`, dynamic permission-gated `AppShell` navigation, team seat usage on `StudioDashboard`, and complete English, Telugu, and Hindi translations.
- **Verification:** Added 4 integration/security tests in `phase3-team-and-roles.test.ts` (20/20 total Vitest tests) and 10 live browser checks in `tests/e2e/phase3-browser-verify.mjs` (25/25 total Playwright E2E checks).

## [0.1.0-phase1] - 2026-12-07

### Added
- **Phase 0 Documentation:** Architecture & Data Flow Diagrams, Database Schema & ERD, STRIDE Threat Model, Cost Estimation & Budget Controls, Implementation Roadmap, Project Requirements, Role & Permission Matrix, Security Architecture, Privacy & Biometric Governance, Original File Protection Spec, API Docs, Testing Strategy, Retention Policy, Environment Variables, Deployment, AWS Setup, Desktop Sync Guide, Camera Compatibility, Progress Tracker, and Changelog.
- **Monorepo & Shared Packages:** `shared-types`, `permissions`, `configuration`, `validation`, `ui`, `sdk`, `docker-compose.yml`, `.env.example`, `eslint.config.mjs`, `vitest.config.ts`.
- **Backend (`@spotmypic/api`):** Express + TypeScript + Mongoose modular monolith with `scrypt` password hashing, JWT access + rotating refresh tokens with family reuse detection, RBAC + tenant-isolation middleware, Master Admin studio onboarding & suspend/activate endpoints, OpenAPI 3.0.3 endpoint, local dev adapters, seed/index scripts, and Supertest + MongoMemoryServer integration tests.
- **Frontend (`@spotmypic/web`):** React 19 + Vite + Tailwind + i18next (`en`, `te`, `hi`) SPA with dynamic centralized branding, dark/light themes, login page, Master Admin studio management dashboard, and tenant-scoped Studio workspace dashboard.
- **Stabilization & Browser Verification Update:**
  - Added `PATCH /api/v1/admin/studios/:studioId` (name, features, quotas) and studio quota configuration + edit modal in `MasterAdminDashboard`.
  - Added persistent local development MongoDB runner (`npm run db:dev`) via `mongodb-memory-server`.
  - Fixed `dotenv` `#` comment truncation by quoting hex colors in `.env.example`/`.env` and handling empty strings in `@spotmypic/configuration`.
  - Fixed Mongoose `sanitizeFilter: true` `CastError` in `AdminService.listStudios()` using `RegExp` + `mongoose.trusted`.
  - Fixed responsive mobile/tablet flexbox overflow (`min-w-0`, `max-md:w-16 md:w-64`), `/favicon.ico` 404, and Tailwind CSS v4 `@source` scanning for `@spotmypic/ui`.
  - Initialized Git repository (`main`) and added Playwright isolated-profile E2E verification (`tests/e2e/live-browser-verify.mjs`, 15/15 passing).
