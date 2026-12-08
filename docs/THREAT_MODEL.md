# Threat Model

**Methodology:** STRIDE applied across Multi-Tenant SaaS API, Guest Mobile Portal, Desktop Auto Sync (Electron), and Background Media Workers.

---

## 1. Critical Assets

1. **Photographer Original Media:** Raw/original files on photographer disks — *zero tolerance for modification or deletion*.
2. **Private Cloud Media & Biometric References:** Event photos, videos, guest selfies, face collection/index IDs.
3. **Tenant Boundaries:** Studio data, quotas, team lists, event galleries, and download logs.
4. **Authentication & Session Material:** Master Admin MFA credentials, JWT signing secrets, rotating refresh tokens, device tokens, OTP challenges.
5. **Cloud Budget:** AWS S3, Rekognition/AI, video processing, and SMS/WhatsApp spend.

---

## 2. STRIDE Threat Matrix & Mitigations

| Threat Category | Attack / Failure Vector | Mitigation Controls | Implementation Phase |
|---|---|---|---|
| **Spoofing** | Forged `studioId` or `eventId` in API payload (IDOR) | Derive `studioId` from authenticated membership/token; enforce tenant-scoped Mongoose queries; verify `eventAssignments` for non-owner team roles. | Phase 1 (Core), Phase 3–4 |
| **Spoofing** | Guest OTP brute force / phone enumeration | Rate limit per IP and per phone number; hash OTPs before persistence; short expiry (5 min); max 5 attempts; exponential backoff; no OTP logging in production. | Phase 7 |
| **Spoofing** | Stolen refresh token replay | Refresh-token rotation with token family tracking; reuse of a rotated token revokes the entire session family. | Phase 1 |
| **Tampering** | Desktop Auto Sync or cleanup corrupting/deleting photographer originals | Read-only source reader (`read`, `stat`, `sha256`, `copy` only); all processing in AppData cache; canonical path validation rejecting source dirs, symlinks/junctions, and traversal before any cache deletion. | Phase 6 |
| **Tampering** | Malicious file upload disguising executable as image/video | Enforce MIME + magic-byte signature validation; reject unapproved types; isolate processing in worker containers; never execute uploaded files. | Phase 5 |
| **Repudiation** | Unattributed studio suspension, role change, or exceptional admin access | Immutable `auditLogs` recording actor, action, tenant, resource, outcome, timestamp, and hashed IP. | Phase 1–2 |
| **Information Disclosure** | Cross-studio or cross-event biometric searching | Partition AI collections per `studioId + eventId`; never expose raw embeddings or open face-search APIs; require verified OTP + explicit consent. | Phase 8 |
| **Information Disclosure** | Public S3 bucket or guessable URL leaking private photos | Block all S3 public access; backend-generated non-sequential keys; short-lived signed URLs issued only after authorization checks. | Phase 5 & 9 |
| **Information Disclosure** | Electron renderer XSS escalating to local filesystem access | `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, strict preload allowlist, validated IPC schemas, OS keystore token storage. | Phase 6 |
| **Denial of Service / Wallet Attack** | Duplicate upload completions or retry storms triggering runaway AI/video charges | Idempotency keys on `uploadSessions`, `processingJobs`, and `usageRecords`; atomic quota reservation before chargeable jobs; global & per-studio emergency stop flags. | Phase 5, 8, 11 |
| **Elevation of Privilege** | Studio Admin creating a custom role with Master Admin permissions or exceeding own authority | Permission catalog separates platform-level vs. studio-level permissions; role creation validates `requestedPermissions ⊆ actorPermissions` and `⊆ studioEnabledFeatures`. | Phase 1 & 3 |
