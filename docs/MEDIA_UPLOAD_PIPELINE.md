# Phase 5 — Secure Upload Pipeline, Quotas & Preview-First Contract

## 1. End-to-End Upload Lifecycle

```mermaid
flowchart TD
    UI[Studio Browser Dropzone] -->|1. SHA-256 + Metadata + idempotencyKey| Init[POST /uploads/initialize]
    Init -->|2. Auth, RBAC, Event/Sub-Event Scope, Atomic Byte Reserve| DB[(MongoDB StudioQuota + Media + UploadSession)]
    Init -->|3. Signed PUT target + key| UI
    UI -->|4. Bounded concurrency max 3 direct PUT| Store[LocalStorageProvider / S3]
    UI -->|5. POST /uploads/:id/complete| Comp[Complete Handler]
    Comp -->|6. Re-verify Auth, Actual Size, Magic Bytes, SHA-256| Store
    Comp -->|7. Settle Quota Reserve -> Used & Enqueue Job| Queue[ProcessingJob + QueueProvider]
    Queue -->|8. Asynchronous Worker Pool| Worker[MediaWorkerService]
    Worker -->|9. Sharp Thumbnails/Previews or Video Poster + Metadata| Store
```

## 2. Atomic Storage Quota & Recovery
- `StudioQuotaModel` maintains integer byte counters: `maxStorageBytes`, `usedStorageBytes`, `reservedStorageBytes`, `sourceCopyBytes`, `previewBytes`, `thumbnailBytes`, `videoBytes`, `processingTempBytes`.
- Initialization reserves `declaredSizeBytes` + derivative overhead atomically via `findOneAndUpdate` checking `usedStorageBytes + reservedStorageBytes + reserveBytes <= maxStorageBytes` (safe on standalone MongoDB without replica-set transactions).
- Stale or expired sessions (`expiresAt <= now`) release `reservedStorageBytes` automatically via `reconcileExpiredReservations`.
- Failed signature/checksum verification deletes temporary stored bytes and rolls back the reservation immediately.
- Deletion releases quota **only after** `storage.deleteObject(...)` confirms physical object deletion.

## 3. Event-Scoped Duplicate Detection
- Computed authoritatively from actual stored bytes (`actualSha256`) and checked scoped to `(studioId, eventId)`.
- Same filename with different bytes = treated as distinct media records.
- Identical content uploaded across different studios or different events = isolated per studio/event without exposing cross-tenant existence.

## 4. Preview-First Variant Contract (Web & Phase 6 Desktop Operational)
- `initializeUpload` accepts `mediaId`, `deviceId`, and `targetVariantType: 'optimized_preview' | 'source_copy'`.
- Desktop Auto Sync (`@spotmypic/desktop`, Phase 6) validates an active paired `StudioDevice` before every transfer, uploads an `optimized_preview` first (`processingStatus: 'partially_ready'`), and attaches `source_copy` (via single PUT or resumable multipart chunks) to the exact same logical `mediaId` — permitted only for the original uploader or `events.update` managers. If revoked mid-transfer (`DEVICE_REVOKED`), pending upload sessions are aborted cleanly and reserved quota is released immediately.
