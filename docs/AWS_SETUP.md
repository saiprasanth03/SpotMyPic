# AWS Setup Guide (Future Cloud Provisioning)

**Status:** Not Provisioned (`Phase 13–14`, ₹0 AWS spend). Phase 5 implements `S3StorageProvider` (with `ServerSideEncryption: AES256`, presigned URLs, multipart, Mumbai `ap-south-1` compatibility) and `SqsQueueProvider` tested via mocked SDK v3 contract tests while local dev uses `LocalStorageProvider`.

### Recommended Production Bucket CORS & Lifecycle Rules (When Approved)
- **Bucket Public Access:** Block ALL Public Access ON.
- **CORS:** Allow `PUT` (direct presigned upload) and `GET`/`HEAD` (signed CloudFront/S3 delivery) strictly from configured `WEB_ORIGIN`.
- **Lifecycle Rule:** Abort incomplete multipart uploads after `1` day; expire `temporary/` prefixes after `2` days (complementary to Phase 11 retention cleanup worker).

## Planned Target Region & Services

- **Primary Region:** AWS Asia Pacific (Mumbai) `ap-south-1` (verify individual service availability such as Rekognition before provisioning).
- **Planned Services:**
  - Private S3 Bucket (Block Public Access ON, SSE-S3/KMS encryption, Lifecycle rules complementary to cleanup worker)
  - CloudFront Distribution with Origin Access Control (OAC) & Signed URLs
  - SQS Queues + Dead-Letter Queues (image, AI, video, ZIP, retention)
  - IAM Least-Privilege Roles (scoped to `studios/*` prefixes; zero root credentials in apps)
  - AWS Lightsail (initial lightweight compute)
  - AWS Budgets & CloudWatch Alarms (complementary to programmatic hard quota enforcement)
  - Optional AWS Rekognition (per-event isolated collections)
