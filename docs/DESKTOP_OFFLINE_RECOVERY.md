# Desktop Offline Operation & Crash Recovery

## Offline Capture Continuity
At live venues without cellular or Wi-Fi connectivity:
1. Monitored folders remain watched continuously via `MultiFolderWatcher`.
2. Eligible media passes readiness verification, is copied read-only into `staging/`, hashed with SHA-256, and Sharp-converted into <=2048px previews locally (while within `maxCacheBytes` and `minFreeDiskBytes`).
3. Network failures (`ECONNREFUSED`, `ETIMEDOUT`, `ENOTFOUND`, `fetch failed`) transition the scheduler into `offline` mode cleanly: network loops back off (`10s` connectivity probes) instead of burning CPU/battery.
4. If local staging reaches `maxCacheBytes` or `minFreeDiskBytes`, new staging pauses cleanly (`disk_paused`), preserving all originals and pending queue files.

## Authorization Revalidation on Reconnect
Queued jobs **never** bypass server authorization when internet returns:
- `UploadQueueScheduler.reverifyOnlineAuthorization()` calls `GET /api/v1/devices/me/events` and `GET /api/v1/devices/me/usage` before resuming transfers.
- Any queued job whose target event assignment, photo/video permission, device status, membership, or studio was suspended or revoked offline is immediately transitioned to `failed` with an explicit authorization error.

## Forced Restart & Crash Recovery (`CrashRecoveryService`)
On startup (`recoverOnStartup()`):
1. Interrupted pre-staging jobs (`copying`, `verifying`) discard only incomplete `.tmp` / staging artifacts and reset cleanly to `waiting_for_file`.
2. Staged copies are re-hashed against their recorded SHA-256 checksum; corrupted incomplete copies are re-read cleanly from source.
3. Interrupted `uploading_preview`, `uploading_original`, or `uploading_video` jobs check `GET /api/v1/uploads/:uploadId/status`:
   - If the backend already completed the upload, state advances cleanly without re-uploading or duplicating gallery records (`preview_uploaded` or `completed`).
   - If multipart parts were persisted in `multipart_checkpoints`, transfer resumes strictly from the remaining unuploaded parts.
   - If the upload session expired (`410` / past `expiresAt`), checkpoints clear and a new upload session starts cleanly reusing the existing logical `mediaId` if preview-first already succeeded.
4. Verified `autoCleanupVerifiedStaging` cleanup only runs for jobs confirmed `completed` or `cancelled`.
