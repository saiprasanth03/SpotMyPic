# Persistent SQLite Upload Queue & Scheduling

## Local Database Engine
`apps/desktop/src/local-database/localDb.ts` uses embedded `node:sqlite` (`DatabaseSync`, WAL journaling mode, foreign-key enforcement) stored in `AppData/LuminaSync/database/lumina-sync.sqlite`.

### Schema Tables
- `monitored_folders`: Folder policy, event/sub-event binding, media type filters, `existing_policy` (`new_only` | `import_existing_and_new`).
- `upload_jobs`: Durable queue state machine, priority, attempt counters, byte transfer progress, `multipart_upload_id`, serialized `multipart_checkpoints` (`[{ partNumber, etag, sizeBytes }]`), SHA-256 digest, staging/preview paths, media ID & upload session ID, retry timestamp, and sanitized last error.
- `upload_history`: Completed verified uploads (`verified_sha256` / `duplicate_skipped`), uploaded variants, and backend `mediaId`.
- `tracked_cache_objects`: Every staging copy, preview, and thumbnail generated inside `AppData/LuminaSync` for ownership-verified cleanup.
- `app_settings`: Bandwidth limit, concurrency, cache cap, preview sizing, theme/locale, and tray preferences.

### Integrity Check & Corruption Recovery
- Startup executes `PRAGMA integrity_check;`.
- If corruption is detected, `LocalSyncDatabase` quarantines the damaged database (`lumina-sync.sqlite.corrupt-<timestamp>`), initializes a clean schema, and **never** alters or deletes photographer source folders.

## Explicit 17-State Upload Machine
```text
detected -> waiting_for_file -> copying -> verifying -> staged -> generating_preview -> queued
  -> uploading_preview -> preview_uploaded -> uploading_original / uploading_video -> completed
With safe transitions for: retry_scheduled, paused, expired, failed, cancelled
```

## Priority-Weighted Fair Scheduler
`UploadQueueScheduler` (`apps/desktop/src/upload-queue/uploadQueueScheduler.ts`) drains up to `maxConcurrentUploads` jobs ordered by priority:
1. Newly captured photo `optimized_preview` (Priority `1`)
2. Pending photo `optimized_preview` (Priority `2`)
3. Background full-resolution `source_copy` (Priority `3`)
4. Completed video uploads (Priority `4`)
5. Historical folder imports (Priority `5`)

Anti-starvation aging (`-min(2.5, ageSec / 120)`) prevents low-priority videos or full-res originals from starving indefinitely. Photographers can independently pause Full-Res or Video queues while continuing real-time preview sync.

## Real Token-Bucket Bandwidth Throttling
`BandwidthLimiter` (`apps/desktop/src/upload-client/resumableUploader.ts`) enforces configured `maxBandwidthKbps` across bounded 64 KB buffer slices using refilled byte tokens — measured upload speed reflects actual throttled throughput.
