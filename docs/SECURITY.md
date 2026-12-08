# Security Architecture

**Status:** Phases 1–6 Auth, Multi-Tenant, Event Access, Media Storage & Electron Desktop Controls Implemented; Phases 7–13 Controls Scheduled

---

## 1. Authentication & Session Security

- **Password Hashing:** Memory-hard `scrypt` (`N=65536, r=8, p=1`, explicit `maxmem` > 128 MiB, 64-byte derived key, 16-byte random salt) via Node's `node:crypto` with constant-time `timingSafeEqual` verification, plus transparent on-login migration (`needsPasswordRehash`) from legacy `N=16384` hashes.
- **JWT + Refresh Token Rotation:**
  - Short-lived Access Tokens (default `15m`) carrying `sub`, `actorType`, `studioId`, `tokenType`.
  - Rotating Refresh Tokens (default `7d`) stored as SHA-256 hashes inside `tokenFamilies`.
  - **Reuse Detection:** Presenting an already-rotated refresh token invalidates the entire token family immediately.
- **HTTP Security Headers & Hardening:** `helmet`, strict CORS origin allowlist, JSON body size limits (`1mb`), Express rate limiting on auth and general endpoints.

## 2. Multi-Tenant, RBAC & Object Isolation

- `studioId` is resolved from the authenticated user's verified `studioMemberships` or explicit platform-admin context — never trusted blindly from client payloads.
- Every tenant-scoped database query enforces `{ studioId }` filter predicates, with `mongoose.set('sanitizeFilter', true)` and `mongoose.trusted(...)` protecting against NoSQL `$` operator injection.
- **Live Permission Resolution:** `authenticate.ts` resolves the member's active membership, studio status, and role permissions from MongoDB on every request so role/permission changes and suspensions/removals take effect immediately without waiting for JWT expiry.
- **Invitation & Delegation Security:** Team invitations use 32-byte cryptographically random tokens stored only as SHA-256 hashes, expire after 72h, are single-use (`findOneAndUpdate` atomic consumption), and enforce atomic seat reservation (`StudioQuota.usedTeamMembers < maxTeamMembers`) compatible with standalone local MongoDB without requiring replica-set transactions. Existing multi-studio users must verify their existing password when accepting an invitation from another studio.
- **Audit Logging:** `AuditLogModel` records invitation creation/acceptance/resend/revocation, role creation/updates/deletion, member role assignments, suspensions, reactivations, removals, and denied privilege-escalation attempts with `requestId` and hashed IP (never logging passwords or raw tokens).
- **Event-Level Access Control & Opaque QR Security (Phase 4):** `EventAccessPolicyService` (`canAccessStudioEvent`) combines live RBAC permissions with active `EventAssignment` records for event-scoped roles, blocks custom-role bypasses of `requiresEventAssignment`, revokes active event assignments on member removal, issues high-entropy `crypto.randomBytes` QR tokens indexed by `sha256` hash (`tokenHash`), and strictly serves allowlisted `PublicEventLandingDto` payloads on `/api/v1/public/events/:token` without leaking contact PII or team rosters.

- **Media Storage & Upload Security (Phase 5):** Magic-byte content inspection (`inspectMediaSignature`), strict filename sanitization, `LocalStorageProvider` traversal/symlink/Windows-junction escape prevention via `lstatSync` + `realpathSync`, short-lived HMAC-SHA256 upload/stream tokens (`X-Content-Type-Options: nosniff`, `Cache-Control: private`), decompression-bomb pixel & dimension caps (`MEDIA_MAX_IMAGE_PIXELS`, `MEDIA_MAX_IMAGE_DIM`), GPS/EXIF stripping on derivatives while leaving source copies intact, no-shell external `ffprobe`/`ffmpeg` invocation, and strict tenant/event ownership validation prior to deleting any platform copy.

- **Desktop Auto Sync Security (Phase 6):** Electron main/preload/renderer process separation (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP without `unsafe-eval`), IPC sender URL + Zod input validation (`ipcSecurity.ts`), OS-backed credential encryption (`safeStorage` / AES-256-GCM headless vault), redacted NDJSON logs (`sanitizeDiagnostics`), `SourceReader` read-only `O_RDONLY` boundary preventing writes/deletions on source paths, canonical `realpath` + `nlink === 1` cache cleanup checks, and instant `DEVICE_REVOKED` token/upload termination across `/devices/*` and `/uploads/*`.

## 3. Planned Security Controls (Phases 7–13)

- Master Admin TOTP MFA enforcement (Phase 2 follow-up).
- Paid Authenticode / Apple Notarization signing for distributed desktop binaries (pending live release pipeline).
- India DLT / OTP rate limiting per IP & phone, hashed OTP storage (Phase 7).
- Live S3/CloudFront OAC & bucket public-access block verification in AWS (Phase 13–14).
