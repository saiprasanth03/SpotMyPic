# Phase 4 — Event-Level Access Control & Tenant Isolation

## 1. Studio-Wide vs. Event-Scoped Roles
Authorization on `/api/v1/studio/events*` combines **two independent checks**:
1. **RBAC Permission Check (`requirePermissions`)**: Actor's current database `RoleModel.permissions` (or system role defaults) must include the required permission (`events.read`, `events.create`, `events.update`, `events.archive`, `events.assign.members`, `subevents.*`, `qr.*`).
2. **Event Scope Policy (`EventAccessPolicyService` implementing `IEventAccessResolver` from `@spotmypic/permissions`)**:
   - Roles with `requiresEventAssignment: false` (`studio_owner`, `studio_admin`, `event_manager`, `media_manager`, or explicitly authorized custom studio-wide roles) can access any event within their `studioId`.
   - Roles with `requiresEventAssignment: true` (`photographer`, `videographer`, `editor`, `viewer`, and event-scoped custom roles) can **only** view/access events (and sub-events) for which they hold an active `EventAssignment` AND an active `StudioMembership` in the same `studioId`.

## 2. Custom Role Privilege Escalation Safeguards
- An event-scoped user (`requiresEventAssignment: true`) is strictly blocked (`403 PRIVILEGE_ESCALATION_DENIED`) from creating or updating any custom role with `requiresEventAssignment: false`.
- Cloning a predefined role (e.g., `photographer`) preserves `requiresEventAssignment: true` by default unless explicitly configured otherwise by an authorized studio-wide role holder.

## 3. Immediate Access Revocation
- Removing an `EventAssignment` immediately blocks subsequent event, sub-event, and QR requests (`403 EVENT_ACCESS_DENIED`).
- Suspending a studio team member immediately revokes their refresh token families and causes `createAuthenticateMiddleware` (`MEMBERSHIP_INACTIVE`) and `EventAccessPolicyService` to reject requests.
- Removing a team member revokes refresh tokens AND automatically marks all active `EventAssignment` records for that `(studioId, userId)` as `status: 'removed'`.

## 4. Multi-Tenant Enforcement
- Every query filters explicitly by authenticated `actor.studioId`. Spoofed `studioId` parameters in body/query strings are ignored.
- Cross-studio event IDs return `404 EVENT_NOT_FOUND` (zero cross-tenant existence leakage).
- Master Super Admin monitors cross-studio events exclusively through `/api/v1/admin/events` and `/api/v1/admin/events/summary` gated on `platform.studios.read`.
