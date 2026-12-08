# Phase 5 — Event Media Management & Private Viewing

## 1. Overview
Phase 5 establishes a tenant-isolated, event-scoped Digital Asset Management (DAM) foundation inside SpotMyPic (temporary centralized brand: `LuminaSync`).

- **Event Media Workspace (`EventMediaTab`):** Uploaded photographs and videos appear under the event's `Media` tab with sub-tabs (`All`, `Photographs`, `Videos`, `Processing`, `Failed`, `Unpublished`, `Expired`), Grid and Table layouts, filename search, sub-event filters, capture/upload sort, cursor pagination (`limit` + `_id` cursor), and lazy thumbnail loading.
- **Independent Status Dimensions (`Media` model):**
  - `uploadStatus`: `pending | uploading | uploaded | failed | cancelled | expired`
  - `processingStatus`: `pending | validating | processing | ready | partially_ready | failed | unsupported`
  - `publicationStatus`: `private | pending_eligibility | eligible | published | unpublished | expired`
  - `aiStatus`: `not_requested | awaiting_eligibility | queued | processing | completed | failed` *(contract for Phases 7–8; zero AI execution occurs in Phase 5)*
- **Private Media Viewing (`MediaViewerModal`):** Authorized studio members request short-lived signed access grants via `POST /api/v1/media/:mediaId/access`. Local video playback supports HTTP Range (`206 Partial Content`) seeking without buffering entire files in server RAM.
- **Bulk Organization & Safe Copy Deletion:** Move media between authorized sub-events (updating metadata only—never moving physical storage objects or photographer local folders), retry failed processing jobs, unpublish media, or safely delete platform-owned cloud/local copies (`MediaDeletionService`).
- **Master Admin Monitoring (`/admin/storage`):** Displays aggregate platform stored/reserved bytes, media counts, processing queue/failed counts, local/S3 adapter configuration status, FFprobe availability, and per-studio storage consumption without exposing private event photographs or videos.
