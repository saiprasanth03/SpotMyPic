# Cost Estimation & Budget Control Plan

**Hard Constraint:** Initial prototype development budget must remain **below ₹5,000** (~USD 58–60). Zero paid AWS or SMS resources are provisioned during Phases 0–11 unless explicitly approved by the project owner.

---

## 1. Development Phase Budget (Phases 0–12)

| Resource | Development Adapter / Tool | Cost (INR) | Notes |
|---|---|---|---|
| Compute (API, Web, Worker) | Local developer workstation | ₹0 | Node.js + Vite + Vitest |
| Database | Local MongoDB / Docker MongoDB | ₹0 | MongoDB Community Edition |
| Object Storage | Local Filesystem Storage Adapter | ₹0 | Mimics S3 key hierarchy & signed token URLs locally |
| Job Queue | Local In-Memory / SQLite-backed Queue | ₹0 | Same `IQueueProvider` interface as SQS |
| OTP / SMS / WhatsApp | Mock OTP & Notification Provider | ₹0 | Logs codes only in `NODE_ENV=development`/`test` |
| AI Face Discovery | Mock AI Provider | ₹0 | Deterministic synthetic matching for dev & CI tests |
| Desktop Builds (Dev) | Local Electron dev build | ₹0 | Paid Apple Developer ($99/yr) & Windows Code Signing only when preparing public production installers (Phase 13) |
| **Total Prototype Development Cost** | | **₹0** | Well below the ₹5,000 cap |

---

## 2. Pilot Deployment Estimate (Phase 14 — 1 Studio, 1 Event, Mumbai Region `ap-south-1`)

*Note: Indicative estimates only; exact pricing must be verified via AWS Pricing Calculator before provisioning.*

| Service | Pilot Usage Assumption | Estimated Monthly Cost (INR) |
|---|---|---|
| AWS Lightsail (2 GB RAM Linux instance) | API + Web + Worker host | ~₹850 – ₹1,000 |
| MongoDB Atlas M0 (Free Tier, 512 MB) | Pilot metadata | ₹0 |
| AWS S3 Standard (`ap-south-1`, ~50 GB temp media, 7–15 day retention) | Previews + temp originals + videos | ~₹110 – ₹250 |
| AWS CloudFront (100 GB egress) | Gallery delivery | ~₹700 – ₹900 |
| AWS Rekognition (e.g., 5,000 images indexed + 500 guest searches) | Photo AI matching | ~₹450 – ₹600 |
| India DLT + SMS OTP (e.g., 1,000 OTPs) | Guest verification | ~₹200 – ₹400 |
| **Estimated Pilot Total** | | **~₹2,310 – ₹3,150 / event month** |

> **Approval Gate:** No AWS account resources, domain purchases, DLT registrations, or billable AI/SMS APIs will be activated without explicit user sign-off.

---

## 3. Built-In Technical Cost Controls (Non-Alert Hard Caps)

Relying on AWS billing alerts alone is unsafe because alerts are delayed and non-blocking. The platform enforces hard programmatic controls:

1. **Atomic Quota Reservation:** Before starting any AI indexing, video transcoding, or bulk ZIP job, the worker atomically reserves quota units in `studioQuotas` (`used + delta <= max`). On confirmed failure or cancellation, unused reservations are released.
2. **Idempotent Metering:** Every `usageRecords` entry carries a unique `idempotencyKey` (`jobType:mediaId:attemptScope`) so retried jobs never double-charge quotas.
3. **Three-Tier Kill Switches:**
   - Global emergency processing stop (`systemSettings.emergencyProcessingStop`).
   - Per-studio suspension/pause (`studios.status === 'suspended'` or `studioQuotas.processingPaused`).
   - Per-event processing pause (`events.status === 'paused'`).
4. **Automatic Retention Expiry:** Temporary cloud copies (7-day originals/videos, 15-day compressed photos, 24-hour ZIPs) are purged by the cleanup worker plus S3 lifecycle rules as a secondary safeguard.
5. **Preview-First & Quality Caps:** AI runs on optimized previews rather than 40 MB RAW files, avoiding redundant upload/processing costs.
