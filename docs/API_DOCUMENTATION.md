# API Documentation (OpenAPI & Endpoints)

**Base Path:** `/api/v1`  
**Interactive OpenAPI Spec:** Served at `GET /api/v1/openapi.json` when running `apps/api`.

---

## Implemented in Phase 1

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | API & database connectivity status + centralized branding summary |
| `GET` | `/api/v1/branding` | Public | Centralized platform branding configuration (name, theme colors, logo) |
| `GET` | `/api/v1/openapi.json` | Public | OpenAPI 3.0 specification |
| `POST` | `/api/v1/auth/login` | Public | Authenticate platform admin or studio user; issues access + rotating refresh token |
| `POST` | `/api/v1/auth/refresh` | Public (Refresh Token) | Rotate refresh token with family reuse detection |
| `POST` | `/api/v1/auth/logout` | Authenticated | Revoke current refresh token family |
| `POST` | `/api/v1/auth/invitations/accept` | Public (Token) | Accept single-use expiring studio team invitation and issue session |
| `GET` | `/api/v1/auth/me` | Authenticated | Return authenticated user profile, memberships, and live permissions |
| `GET` | `/api/v1/admin/studios` | Master Admin (`platform.studios.read`) | List studios (tenant administration foundation) |
| `POST` | `/api/v1/admin/studios` | Master Admin (`platform.studios.create`) | Onboard a new studio with owner & configurable quotas |
| `PATCH` | `/api/v1/admin/studios/:studioId` | Master Admin (`platform.studios.update`) | Update studio name, enabled features, and quotas |
| `POST` | `/api/v1/admin/studios/:studioId/suspend` | Master Admin (`platform.studios.suspend`) | Suspend a studio and pause processing |
| `POST` | `/api/v1/admin/studios/:studioId/activate` | Master Admin (`platform.studios.suspend`) | Reactivate a suspended studio |
| `GET` | `/api/v1/studio/profile` | Studio User (`studio.read`) | Get authenticated studio profile, quotas, and live team usage |
| `GET` | `/api/v1/studio/usage/team` | Studio User (`studio.read`) | Get live occupied team seats against Master Admin quota |
| `GET` | `/api/v1/studio/permissions` | Studio User (`roles.read`) | Get categorized permission registry with planned/implemented flags |
| `GET` | `/api/v1/studio/team` | Studio User (`team.read`) | List/search/filter studio team members, invitations, and usage |
| `POST` | `/api/v1/studio/team/invitations` | Studio User (`team.invite`) | Invite team member (atomic quota reservation + single-use token) |
| `POST` | `/api/v1/studio/team/invitations/:invitationId/resend` | Studio User (`team.invite`) | Rotate invitation token and extend expiry |
| `DELETE` | `/api/v1/studio/team/invitations/:invitationId` | Studio User (`team.invite`) | Revoke pending invitation and release quota slot |
| `GET` | `/api/v1/studio/team/:memberId` | Studio User (`team.read`) | Get member details and recent studio audit activity |
| `PATCH` | `/api/v1/studio/team/:memberId` | Studio User (`team.update`) | Update member name, phone, or optional avatar URL |
| `POST` | `/api/v1/studio/team/:memberId/roles` | Studio User (`team.assign.roles`) | Assign or change member role within delegation authority |
| `POST` | `/api/v1/studio/team/:memberId/suspend` | Studio User (`team.suspend`) | Suspend member and revoke active refresh sessions |
| `POST` | `/api/v1/studio/team/:memberId/activate` | Studio User (`team.activate`) | Reactivate suspended member |
| `DELETE` | `/api/v1/studio/team/:memberId` | Studio User (`team.remove`) | Remove membership from this studio without deleting shared user account |
| `GET` | `/api/v1/studio/roles` | Studio User (`roles.read`) | List predefined and custom roles with member counts |
| `POST` | `/api/v1/studio/roles` | Studio User (`roles.create`) | Create custom role (optionally cloning predefined role) |
| `GET` | `/api/v1/studio/roles/:roleId` | Studio User (`roles.read`) | Get role details and assigned members |
| `PATCH` | `/api/v1/studio/roles/:roleId` | Studio User (`roles.update`) | Update custom role name, description, or permissions |
| `DELETE` | `/api/v1/studio/roles/:roleId` | Studio User (`roles.delete`) | Delete unassigned custom role |
| `GET` | `/api/v1/studio/:studioId/summary` | Studio User (`studio.read` + tenant check) | Get tenant-isolated studio summary (blocks cross-tenant access) |
| `GET` | `/api/v1/studio/usage/events` | Studio User (`studio.read`) | Live non-archived event count against `maxEvents` |
| `GET` | `/api/v1/studio/events` | Studio User (`events.read`) | List/filter events (restricted to assigned events for event-scoped roles) |
| `POST` | `/api/v1/studio/events` | Studio User (`events.create`) | Create event with atomic `maxEvents` quota reservation |
| `GET` / `PATCH` | `/api/v1/studio/events/:eventId` | Studio User (`events.read` / `events.update`) | Inspect details + status history or update event configuration |
| `POST` | `/api/v1/studio/events/:eventId/status` | Studio User (`events.update` / `events.archive`) | Transition event lifecycle status with audit trail |
| `GET` / `POST` / `PATCH` | `/api/v1/studio/events/:eventId/sub-events` (+ `/reorder`) | Studio User (`subevents.*`) | List, create, update, archive, and reorder sub-events |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/studio/events/:eventId/assignments` | Studio User (`events.assign.members`) | Assign/update/remove active studio members on events/sub-events |
| `GET` / `POST` | `/api/v1/studio/events/:eventId/qr-links` (+ `/revoke`, `/regenerate`) | Studio User (`qr.generate` / `qr.revoke`) | Generate, revoke, or regenerate opaque QR access links |
| `GET` | `/api/v1/studio/events/:eventId/qr-links/:linkId/{png,svg,poster}` | Studio User (`qr.download`) | Download PNG, SVG, or A4/A5 (`en`/`te`/`hi`) printable PDF poster |
| `GET` | `/api/v1/public/events/:token` | Public | Return allowlisted `PublicEventLandingDto` (covers valid/revoked/expired/suspended) |
| `GET` | `/api/v1/admin/events` & `/summary` | Master Admin (`platform.studios.read`) | Cross-studio platform event & QR monitoring |
| `GET` | `/api/v1/admin/storage` & `/summary` | Master Admin (`platform.usage.read`) | Cross-studio storage quotas & processing queue monitoring |
| `GET` | `/api/v1/studio/usage/storage` | Studio User (`studio.read`) | Live studio storage quota & derivative breakdown |
| `POST` | `/api/v1/uploads/initialize` | Studio User (`media.upload.photo\|video`) | Initialize single/multipart upload + atomic byte reservation |
| `PUT` | `/api/v1/uploads/:uploadId/local-binary` (+ `/parts`) | Studio User (Signed Local Token) | Authenticated local storage upload target |
| `POST` | `/api/v1/uploads/:uploadId/complete` / `abort` / `GET status` | Studio User (Session Owner) | Verify actual size/signature/SHA-256, settle quota & queue worker |
| `GET` | `/api/v1/events/:eventId/media` (+ `/summary`) | Studio User (`media.read`) | Cursor-paginated event media listing & DB-backed stats |
| `GET` / `PATCH` / `DELETE` | `/api/v1/events/:eventId/media/:mediaId` | Studio User (`media.*`) | Inspect media, move sub-event, or safely delete platform copies |
| `POST` | `/api/v1/events/:eventId/media/:mediaId/{retry-processing,unpublish}` & `/bulk` | Studio User (`media.*`) | Retry jobs, unpublish, or bulk organize/delete |
| `POST` | `/api/v1/media/:mediaId/access` & `/media/formats` | Studio User (`media.read`) | Issue signed viewing/download URLs (`206` Range video) & format matrix |

## Phase 6 Endpoints (Desktop Device Pairing, Sync & Releases)

| Method | Path | Actor / Permission | Summary |
|---|---|---|---|
| `POST` | `/api/v1/devices/pair` | Authenticated Studio User (`devices.register`) | Register/pair desktop device, enforce `maxDevices` quota, issue device-bound JWT (`deviceId`) + refresh family |
| `POST` | `/api/v1/devices/heartbeat` | Paired Desktop (`deviceId` + `devices.read`) | Report live sync status, active event, pending queue depth, and verify studio/membership/device active state |
| `POST` | `/api/v1/devices/refresh` | Paired Desktop | Rotate refresh token while re-validating `StudioDevice` not revoked/suspended |
| `POST` | `/api/v1/devices/logout` | Paired Desktop | Revoke current device session cleanly |
| `GET` | `/api/v1/studio/devices` | Studio User (`devices.read`) | List studio registered desktop devices & live sync status |
| `PATCH` | `/api/v1/studio/devices/:deviceId` | Studio User (`devices.register`) | Rename paired desktop device |
| `POST` | `/api/v1/studio/devices/:deviceId/revoke` | Studio User (`devices.revoke`) | Immediately revoke device & terminate active uploads (`DEVICE_REVOKED`) |
| `GET` | `/api/v1/studio/desktop-releases` | Studio User (`devices.read`) | Retrieve installer download manifest, checksum metadata, OS prerequisites & support status |
| `GET` | `/api/v1/studio/desktop-releases/download/:platform` | Studio User (`devices.read`) | Serve built local Windows portable executable (when present) |
| `GET` / `POST` | `/api/v1/admin/devices` (+ `/:deviceId/revoke`) | Master Super Admin | Cross-studio device telemetry & administrative revocation |

## Planned Endpoints (Phases 7–12)

- **Phase 7–9:** `/guest/auth/request-otp`, `/guest/auth/verify-otp`, `/guest/consent`, `/guest/discovery/session`, `/guest/gallery/photos`, `/guest/gallery/videos`, `/downloads/single`, `/downloads/bulk`
- **Phase 10:** `/videos/:mediaId/clips`
