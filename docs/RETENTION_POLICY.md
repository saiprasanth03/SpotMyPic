# Retention Policy Specification

**Status:** Retention snapshot deadlines stamped per media/variant on upload (`Phase 5`); expired media retrieval blocked (`410`); safe copy deletion primitive live (`MediaDeletionService`); automated recurring cleanup scheduler slated for `Phase 11`.

## Default Retention Windows (Configurable within Platform Caps)

| Asset Category | Default Retention | Notes |
|---|---|---|
| Full-resolution photo copies | `7 days` | Platform temporary copy only; photographer local original is never deleted |
| Compressed / preview photos | `15 days` | Allows guest browsing after full-res expiry where configured |
| Full videos | `7 days` | Cloud temporary copy |
| Personalized video clips | `7 days` | Generated on demand via FFmpeg |
| Temporary ZIP downloads | `24 hours` | Cleaned up automatically after generation |
| Biometric index records (`aiIndexes`) | Minimum necessary (event expiry or immediate upon consent withdrawal) | Purged independently from user records |

## Safeguards

- Cleanup deletes **only** validated platform-owned storage keys (`studios/{studioId}/events/{eventId}/...`) or expired app-managed local staging files inside `%AppData%/LuminaSync/staging` that satisfy `lstatSync(nlink === 1)` + canonical `realpathSync` + tracked-SQLite completion checks.
- Cleanup never deletes or modifies photographer-owned Desktop Auto Sync source folders or studio-owned backup drives (`docs/ORIGINAL_FILE_PROTECTION.md`).
- MongoDB TTL indexes are **never** used alone for S3 object removal; explicit cleanup jobs record `cleanupJobs` outcomes and update `studioQuotas.usedStorageBytes`.
