# Phase 4 — Event Management & Lifecycle Architecture

## 1. Event Categorization & Generic Model
SpotMyPic (temporary branding: `LuminaSync`) supports **22 built-in event categories** plus studio-defined custom categories (`eventType: 'custom'` with `customEventTypeLabel`):

- Wedding, Engagement, Haldi, Mehendi, Sangeet, Reception
- Birthday Party, Anniversary Celebration, Private Party
- Corporate Event, Conference, Seminar, Product Launch, Exhibition
- College Festival, School Function, Graduation
- Sports Event, Concert, Cultural Event, Religious Ceremony
- Custom Event (`custom` + free-text label)

The event schema (`events` collection) uses generic `hosts` contacts (`{ name, roleLabel, email?, phone? }`), venue metadata, and timezone fields (`Asia/Kolkata` default) without hardcoding ceremony-specific fields.

## 2. Explicit Lifecycle State Machine
Valid transitions enforced by `isValidEventStatusTransition` (`@spotmypic/configuration`):

| From Status | Allowed Next Statuses |
|---|---|
| `draft` | `scheduled`, `live`, `cancelled` |
| `scheduled` | `draft`, `live`, `paused`, `cancelled` |
| `live` | `paused`, `completed`, `cancelled` |
| `paused` | `live`, `completed`, `cancelled` |
| `completed` | `expired`, `archived` |
| `expired` | `archived`, `completed` |
| `archived` | `completed` (re-checks quota) |
| `cancelled` | `draft` (re-checks quota), `archived` |

Every transition appends an immutable record in `eventStatusHistories` and logs an `AuditLog` entry.

## 3. Atomic Event Quota Policy (`maxEvents`)
- `maxEvents` on `studioQuotas` governs **simultaneous non-archived, non-cancelled events** (`draft`, `scheduled`, `live`, `paused`, `completed`, `expired`).
- Archiving or cancelling an event releases a quota slot atomically (`usedEvents: { $gt: 0 }` + `$inc: -1`).
- Event creation and restoring an archived/cancelled event use conditional atomic increments (`$expr: { $lt: ['$usedEvents', '$maxEvents'] }`), preventing race conditions on standalone MongoDB without replica sets.
- If creation fails after reservation (e.g., slug collision), `usedEvents` rolls back immediately.

## 4. Retention Policy Bounds
Each event configures `retentionConfig` (either inheriting the studio's `retentionPolicies` or specifying custom day counts). All retention day fields are strictly capped on the backend at `studioQuota.maxRetentionDays`.

## 5. Upcoming Modules Clearly Labeled Non-Operational
Gallery settings, download limits, retention rules, and branding configs are persisted and validated in Phase 4, while actual media ingestion (Phase 5), Desktop Auto Sync (Phase 6), guest selfie/OTP login & AI matching (Phases 7–8), download delivery (Phase 9), automated expiry deletion (Phase 11), and WhatsApp/email notifications (Phase 12) remain explicitly marked as upcoming in both API DTOs and UI tabs.
