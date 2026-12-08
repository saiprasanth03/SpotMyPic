# Phase 5 — Background Processing Worker & Derivative Generation

## 1. Background Queue Architecture
- Persistent `processingJobs` collection paired with `IQueueProvider` (`LocalQueueProvider` in dev/test; `SqsQueueProvider` contract for AWS SQS).
- **Idempotency:** Unique `idempotencyKey` (`job-{mediaId}-{targetVariantType}`) prevents duplicate processing on retry/replay.
- **Worker Leases & Crash Recovery:** Claims jobs atomically (`status: 'queued'` -> `'leased'` with 60s `leaseExpiresAt` and `MEDIA_WORKER_CONCURRENCY`, default `2`). Expired leases are recovered automatically on worker startup/tick, applying exponential retry backoff up to `maxAttempts: 3` before moving to `dead_letter`.
- **Timeouts:** Each job enforces a 30s execution guard (`PROCESSING_TIMEOUT`) to prevent stuck workers.

## 2. Photograph Processing (`ImageProcessorService` via `sharp`)
- Preserves uploaded `source_copy` untouched (SHA-256 unchanged).
- Rejects executables (`MZ`, `ELF`), archives (`PK`), scripts/HTML/SVG, corrupted files, dimensions exceeding `MEDIA_MAX_IMAGE_DIM` (`16000px` default), or pixel counts exceeding `MEDIA_MAX_IMAGE_PIXELS` (`120 MP` decompression-bomb cap).
- Applies EXIF orientation (`.rotate()`) on derivatives without carrying GPS/EXIF metadata onto generated JPEGs.
- Emits non-upscaled (`withoutEnlargement: true`):
  - **Thumbnail:** max `480px` JPEG
  - **Optimized Preview:** max `2048px` JPEG

## 3. Video Processing (`VideoProcessorService`)
- Probes host for `FFPROBE_PATH`/`ffprobe` and `FFMPEG_PATH`/`ffmpeg` at runtime via `execFile` **without shell interpolation**.
- When `ffprobe`/`ffmpeg` are installed, extracts full stream metadata and representative JPEG video poster frames.
- When external binaries are absent (default zero-download local environment), validates container signatures via pure-Node ISO BMFF (`mvhd`/`tkhd`) + WebM header parsing and renders a representative JPEG `video_poster` via `sharp`, reporting `ffprobeAvailable: false` honestly in admin/format diagnostics.
