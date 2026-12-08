# Phase 5 — Storage Provider Architecture (`IStorageProvider`)

## 1. Provider Contract
All backend upload, derivative generation, private viewing, and safe deletion flows communicate exclusively through the typed `IStorageProvider` contract (`apps/api/src/providers/storage.provider.ts`), selected via `STORAGE_PROVIDER=local|s3` (`apps/api/src/providers/storage.factory.ts`).

| Capability | `LocalStorageProvider` (Dev/Test) | `S3StorageProvider` (AWS / Compatible) |
|---|---|---|
| Storage Root / Bucket | `.local-storage/media/` (gitignored, non-public) | Private AWS S3 bucket (`AWS_S3_BUCKET`, region `ap-south-1`) |
| Key Generation | `studios/{studioId}/events/{eventId}/media/{mediaId}/{category}/{objectId}{ext}` | Identical key schema; server-generated only |
| Direct Upload Auth | Short-lived HMAC-SHA256 signed local upload token (`PUT /api/v1/uploads/:uploadId/local-binary`) | Presigned `PutObjectCommand` / `UploadPartCommand` (`ServerSideEncryption: AES256`) |
| Multipart Uploads | `.tmp/{multipartUploadId}` staged assembly -> atomic rename | S3 `CreateMultipartUpload`, presigned parts, `CompleteMultipartUpload` / `AbortMultipartUpload` |
| Viewing & Range Seeking | Signed local stream endpoint (`206 Partial Content`, `nosniff`, short TTL) | Presigned `GetObjectCommand` (`ResponseContentDisposition`, short TTL) |
| Path Security | `path.isAbsolute`, `..`, backslash, symlink, and Windows junction escape blocking via `lstatSync` + `realpathSync` | Backend-only validated key construction & tenant prefix verification |

## 2. Verification Status Distinction
- **`LocalStorageProvider`:** Live end-to-end tested in automated integration tests (`phase5-media-and-storage.test.ts`) and browser E2E (`phase5-browser-verify.mjs`).
- **`S3StorageProvider`:** Verified against mocked AWS SDK v3 (`S3Client` + `@aws-sdk/s3-request-presigner`) contract tests covering presigning, `AES256` SSE headers, multipart assembly, object head, and deletion. Live AWS S3 buckets have **not** been provisioned (`₹0` cloud spend).
- **Revocation Caveat:** Once a short-lived signed S3 URL or local stream token is issued (`MEDIA_URL_TTL_SECONDS`, default `300s`), it remains valid until expiration; keeping TTL short (`<= 300s`) limits exposure windows.
