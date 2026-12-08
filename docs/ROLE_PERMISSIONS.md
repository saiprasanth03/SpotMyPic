# Role-Based Access Control & Permissions

## 1. Platform vs. Studio Role Separation

Platform-level roles (`master_super_admin`, `platform_support`) and guest/host roles (`event_host`, `guest`) are strictly isolated from studio-level roles. Studio users can never view, create, or assign platform-level roles or `platform.*` permissions.

### 1.1 Predefined Studio Roles (Protected System Roles)

| Slug | Name | Scope | Event-Assigned | Key Responsibilities |
|---|---|---|---|---|
| `studio_owner` | Studio Owner | Studio | No | Full studio authority across all 51 studio permissions (protected; last active owner cannot be suspended, demoted, or removed). |
| `studio_admin` | Studio Admin | Studio | No | Day-to-day team, role, and operations admin; holds 48 studio permissions (excludes `studio.update`, `studio.settings.update`, `roles.delete`). |
| `event_manager` | Event Manager | Studio | No | Manages events, sub-events, event team assignments, QR codes, approvals, and guest requests. |
| `photographer` | Photographer | Event | Yes | Event-scoped photo uploads and device pairing (`requiresEventAssignment: true`). |
| `videographer` | Videographer | Event | Yes | Event-scoped video uploads and device pairing (`requiresEventAssignment: true`). |
| `editor` | Editor | Event | Yes | Event-scoped deliverable uploads and media approval/publication (`requiresEventAssignment: true`). |
| `media_manager` | Media Manager | Studio | No | Manages publication, platform-owned cloud copy deletion (`media.delete.copy` never touches local originals), and guest requests. |
| `viewer` | Viewer | Event | Yes | Read-only event-scoped viewer for media, galleries, and analytics (`requiresEventAssignment: true`). |

> **Ownership Transfer:** Transferring primary Studio Owner responsibility to another team member is deferred to a dedicated future secured multi-step workflow; currently, a Studio Owner may promote another member to `studio_owner` (since they hold all studio permissions) before stepping down.

---

## 2. Categorized Studio Permission Registry

- **Studio management:** `studio.read` (Impl), `studio.update` (Phase 4), `studio.branding.update` (Phase 4), `studio.settings.update` (Phase 4)
- **Team management (Phase 3 — Impl):** `team.read`, `team.invite`, `team.update`, `team.suspend`, `team.activate`, `team.remove`, `team.assign.roles`
- **Role management (Phase 3 — Impl):** `roles.read`, `roles.create`, `roles.update`, `roles.delete`
- **Event management (Phase 4 — Impl):** `events.read`, `events.create`, `events.update`, `events.archive`, `events.assign.members`
- **Sub-event management (Phase 4 — Impl):** `subevents.read`, `subevents.create`, `subevents.update`
- **Media management (Phase 5 — Impl):** `media.read`, `media.upload.photo`, `media.upload.video`, `media.unpublish`, `media.delete.copy` *(strictly platform-owned cloud/local copies only)*; `media.approve`, `media.publish` *(Planned Phase 7)*
- **Gallery management (Phase 7 — Planned):** `gallery.read`, `gallery.configure`, `gallery.host.manage`
- **QR management (Phase 4 — Impl):** `qr.generate`, `qr.download`, `qr.revoke`
- **Downloads (Phase 9 — Planned):** `downloads.configure`, `downloads.view.logs`
- **Device management (Phase 6 — Impl):** `devices.read`, `devices.register`, `devices.revoke`
- **Storage & retention:** `storage.read` (Phase 5 — Impl); `retention.read`, `retention.configure` (Planned Phase 11)
- **Analytics:** `analytics.read` (Phase 8), `usage.read` (Phase 3 — Impl)
- **Notifications (Phase 12 — Planned):** `notifications.read`, `notifications.configure`
- **Guest management (Phase 7 — Planned):** `guests.read`, `guests.manage.requests`
- **Audit logs (Phase 3 — Impl):** `audit.read`

---

## 3. Delegation, Enforcement & Event-Level Foundation

1. **Prompt Resolution (No Stale JWT Permissions):** Every API request resolves the authenticated user's live `StudioMembership`, `Studio` status, and `Role.permissions` directly from MongoDB (`authenticate.ts`). Suspending/removing a member or modifying a custom role's permissions takes effect immediately on existing access tokens, and suspended/removed members have their refresh token families revoked.
2. **Delegation Authority Ceiling (`canAssignStudioRolePermissions`):**
   - A studio actor creating/updating a custom role or inviting/assigning a role to a member can only grant permissions they personally hold (`requestedPermissions ⊆ actorPermissions`) and never `platform.*` permissions.
   - An actor cannot edit, suspend, demote, or remove a member whose current role holds permissions outside the actor's authority (e.g., a `studio_admin` cannot demote or suspend a `studio_owner`).
   - Actors cannot modify their own role, suspension, or membership status.
- **Event-Level Access Control (Phase 4 — Impl):** Event-scoped roles (`photographer`, `videographer`, `editor`, `viewer`, and event-scoped custom roles with `requiresEventAssignment: true`) can access only events with active `EventAssignment` records via `canAccessStudioEvent`. Event-scoped actors cannot clear `requiresEventAssignment` when creating/updating custom roles.
3. **Protected & In-Use Roles:** Predefined system roles (`isProtected: true`) cannot be modified or deleted. Custom roles cannot be deleted while active, suspended, or invited members remain assigned (`409 ROLE_IN_USE`).
4. **Event-Level Access Foundation (Ready for Phase 4):** `@spotmypic/permissions` exports `EventAssignmentPolicyContext`, `IEventAccessResolver`, and `canAccessStudioEvent(...)` so Phase 4 Event routes can enforce per-event team assignments for event-scoped roles without duplicating RBAC logic.
