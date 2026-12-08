# Desktop Device Authentication & Authorization

## Overview
Desktop Auto Sync devices authenticate using the same multi-tenant RBAC and studio membership model introduced in Phases 1–4, bound specifically to a registered `StudioDevice` (`apps/api/src/models/studioDevice.model.ts`).

## Pairing Workflow
1. User enters studio email, password, and workstation display name in the Desktop Login screen (`POST /api/v1/devices/pair`).
2. If the user holds active memberships across multiple studios and did not provide `studioId`/`studioSlug`, the backend returns `{ requiresStudioSelection: true, studios: [...] }` so the user selects the active target studio explicitly.
3. Backend verifies active user account, active studio (`status === 'active'`), active `StudioMembership`, `DEVICES_REGISTER` permission, and enforces the studio `maxDevices` quota (`StudioQuota.maxDevices`).
4. Backend creates or reactivates a unique `StudioDevice` record (`deviceId = dev_<hex>`), creates a device-scoped `RefreshTokenFamily`, and signs a short-lived JWT access token (`deviceId` embedded) plus rotating refresh token.
5. Backend issues periodic heartbeats (`POST /api/v1/devices/heartbeat`) updating `lastHeartbeatAt`, active event metadata, and pending queue counts.

## OS Credential Storage (No Plaintext Tokens)
- When running inside Electron GUI (`safeStorage.isEncryptionAvailable()`), credentials (`accessToken`, `refreshToken`, `deviceSummary`) are encrypted using Windows DPAPI / macOS Keychain via Electron's `safeStorage` and persisted to `AppData/LuminaSync/device-vault.enc`.
- In headless unit tests without Chromium GUI, `MachineFallbackCipherAdapter` encrypts the vault using AES-256-GCM.
- **SQLite tables (`upload_jobs`, `monitored_folders`, `app_settings`) NEVER store JWTs, refresh tokens, passwords, or AWS credentials.**

## Instant Device Revocation & Mid-Upload Enforcement
- Authorized studio admins/owners (`DEVICES_REVOKE`) can revoke any paired device from `/studio/devices` (`POST /api/v1/studio/devices/:deviceId/revoke`).
- Revocation:
  1. Marks `StudioDevice.status = 'revoked'` with audit trail (`revokedByUserId`, `revokedAt`, `revokedReason`).
  2. Revokes all `RefreshTokenFamily` rows bound to that `deviceId`.
  3. Aborts active uncompleted `UploadSession` rows for that device and releases their reserved storage quota bytes.
- Every protected route (`authenticate.ts`) and upload endpoint (`UploadService.assertDeviceActiveIfScoped`) checks `StudioDevice.status` live, rejecting revoked device requests with `403 DEVICE_REVOKED`.

## Signed URL Limitation & Mitigation
Previously issued short-lived upload URLs are mitigated via:
1. Short expiry windows (`MEDIA_UPLOAD_SESSION_TTL_SECONDS`)
2. Live device/membership/studio authorization re-check on `/uploads/:id/complete`, `/uploads/:id/local-binary`, `/uploads/:id/parts`, and `/media/:id/local-stream`
3. Orphaned upload session abortion & storage object deletion when revoking a device.
