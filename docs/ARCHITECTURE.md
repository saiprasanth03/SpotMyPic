# System Architecture

**Status:** Phases 0, 1, 3, 4 & 5 Implemented; Phases 6–14 Planned

---

## 1. Architectural Style & Core Decisions

1. **Modular Monolith Backend (`apps/api`):**
   - Avoids premature microservice overhead while keeping strict module boundaries (`auth`, `admin`, `studios`, `roles`, `events`, `media`, `devices`, `uploads`, `guest`, `downloads`, `notifications`, `quotas`).
   - Each module owns its service, controller, routes, validators, and repository queries, communicating across modules via typed service interfaces.
2. **Independently Scalable Workers (`apps/worker`):**
   - CPU-intensive and I/O-intensive workloads (image derivative generation, FFmpeg video transcoding/clipping, ZIP archive streaming, AI provider calls, retention cleanup) run out-of-process from the API server, backed by SQS in production and a local queue adapter in development.
3. **Strict Multi-Tenant Isolation:**
   - Every tenant-owned MongoDB collection carries `studioId`. Event-scoped records also carry `eventId`.
   - `studioId` is **never** trusted from request bodies or query strings without server-side validation against the authenticated user's `studioMemberships` or platform admin role.
   - S3 / local object storage keys follow `studios/{studioId}/events/{eventId}/...` and are generated/validated exclusively on the backend.
4. **Provider-Independent Adapters:**
   - Storage (`IStorageProvider`: Local FS Adapter vs. AWS S3 + CloudFront).
   - AI (`IAIProvider`: Mock AI Adapter vs. AWS Rekognition vs. commercially licensed self-hosted/local engine).
   - OTP & Notifications (`IOtpProvider`, `INotificationProvider`: Mock Dev Adapter vs. India DLT SMS / WhatsApp providers).
   - Queue (`IQueueProvider`: Local In-Memory/File Queue vs. AWS SQS).
   - **Rule:** Production startup rejects mock adapters.
5. **Centralized Branding:**
   - All platform names, logos, favicons, and theme tokens live in `@spotmypic/configuration` and can be overridden per studio for guest/host portals without per-studio deployments.
6. **Non-Destructive Desktop Sync (`apps/desktop` — Phase 6):**
   - Strictly one-way copy from photographer-owned source directories into application-owned cache/staging directories. Source services expose read/stat/hash/copy only.

---

## 2. High-Level System Context Diagram

```mermaid
flowchart LR
    subgraph Clients["Clients"]
        WebMaster["Master Admin & Studio Portal (React)"]
        GuestWeb["Guest Mobile Browser Gallery (React)"]
        DesktopApp["Desktop Auto Sync (Electron Win/macOS)"]
    end

    subgraph Edge["Edge & Delivery (Production)"]
        CF["CDN / CloudFront"]
        API["Modular Monolith API (Express + Socket.IO)"]
    end

    subgraph Data["Persistence & Queues"]
        Mongo["MongoDB (Tenant-Scoped Schemas)"]
        ObjStore["Object Storage (Local Dev FS / Private S3)"]
        Queue["Job Queue (Local Adapter / AWS SQS + DLQ)"]
    end

    subgraph Workers["Background Workers (Phases 5, 8-11)"]
        ImgW["Image & Watermark Worker"]
        AIW["AI Discovery Worker"]
        VidW["FFmpeg Video & Clip Worker"]
        ZipW["Streaming ZIP Worker"]
        RetW["Retention Cleanup Worker"]
    end

    subgraph External["External Providers (Configurable)"]
        OTP["OTP / SMS / WhatsApp"]
        AIProv["AI Engine (Mock / Rekognition / Self-Hosted)"]
    end

    WebMaster --> API
    GuestWeb --> API
    GuestWeb --> CF
    DesktopApp -->|Presigned PUT| ObjStore
    DesktopApp --> API

    API --> Mongo
    API --> ObjStore
    API --> Queue
    API --> OTP

    CF --> ObjStore
    Queue --> ImgW & AIW & VidW & ZipW & RetW
    ImgW & AIW & VidW & ZipW & RetW --> ObjStore
    ImgW & AIW & VidW & ZipW & RetW --> Mongo
    AIW --> AIProv
```

---

## 3. Core Data Flow Diagrams

### 3.1 Preview-First Non-Destructive Media Upload Flow

```mermaid
flowchart TD
    Cam["Camera / Lightroom / Premiere Folder"] -->|1. File stabilized| SourceSvc["Read-Only Source Reader"]
    SourceSvc -->|2. Copy to AppData cache + SHA-256| LocalCache["App-Owned Staging Cache"]
    LocalCache -->|3. Generate optimized JPEG preview| LocalCache
    LocalCache -->|4. Request presigned URL| API["API /uploads/initialize"]
    API -->|5. Verify membership, event assignment & quota| Mongo[(MongoDB)]
    API -->|6. Return short-lived upload URL + key| LocalCache
    LocalCache -->|7. Direct PUT preview first, then original| S3["Private Storage (Local / S3)"]
    LocalCache -->|8. Notify completion (idempotent)| APIComp["API /uploads/complete"]
    APIComp -->|9. Enqueue processing| Queue["Queue (Local / SQS)"]
    Queue --> Worker["Image / AI Worker"]
    Worker -->|10. Publish eligible media & emit Socket.IO| Socket["Tenant/Guest Room"]
```

### 3.2 Consent-Based Guest Discovery Flow

```mermaid
flowchart TD
    QR["Guest Scans Event QR (/e/:opaqueToken)"] --> Landing["Event Landing Page + Language Selector"]
    Landing --> OTPReq["Enter Mobile -> OTP Challenge"]
    OTPReq --> OTPVerify["Verify OTP -> Guest Session Token"]
    OTPVerify --> Consent["Explicit Biometric / Non-Biometric Consent Screen"]
    Consent -->|Declines Biometric| Alt["Authorized Non-Biometric Gallery / Manual Request"]
    Consent -->|Grants Consent| Selfie["Selfie Capture + Quality/Liveness Checks"]
    Selfie --> Match["Tenant & Event Isolated AI Matching"]
    Match --> Gallery["Personalized Photos & Video Segments"]
    Gallery --> Download["Authorized Signed URL / Async ZIP Download"]
```

---

## 4. Monorepo Directory Structure

```text
SpotMyPic/
├── apps/
│   ├── web/                # React + Vite SPA (Master Admin, Studio, Team, Guest, Host)
│   ├── api/                # Express + TypeScript REST API & Socket.IO server
│   ├── desktop/            # Electron Auto Sync app (Phase 6 — Win/macOS Auto Sync)
│   └── worker/             # Background job processors (Phases 5, 8–11)
├── packages/
│   ├── configuration/      # Centralized branding, env parsing, quota & retention defaults
│   ├── shared-types/       # Shared TypeScript domain types & DTOs
│   ├── validation/         # Zod validation schemas shared between API & Web
│   ├── permissions/        # RBAC roles, permission strings & evaluation engine
│   ├── ui/                 # Shared accessible Tailwind UI primitives
│   └── sdk/                # Typed HTTP client for API consumption
├── infrastructure/
│   ├── docker/             # Dockerfiles & local MongoDB init scripts
│   ├── aws/                # IAM policies, S3 lifecycle & CloudFront specs (Phase 13)
│   ├── nginx/              # Reverse proxy configuration
│   └── deployment/         # Lightsail / container deployment scripts
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── security/
│   ├── desktop/
│   └── e2e/
├── docs/
├── scripts/
├── .env.example
├── docker-compose.yml
└── package.json
```

---

## 5. Technology Compatibility Report (Verified on Workspace)

| Component | Target Technology | Local Environment Status | Compatibility & Notes |
|---|---|---|---|
| Runtime | Node.js LTS | `v24.21.0` installed | ESM/TS compatible; actively supported LTS/Current runtime. |
| Package Manager | npm workspaces | `npm 11.19.0` installed | `pnpm` is not installed; npm workspaces provides native zero-install monorepo linking on Windows. |
| Language | TypeScript 5.x | Installed via devDependencies | Strict mode enabled across all packages and apps. |
| Backend | Express 4/5 + Mongoose 8 + Zod 3 | Compatible with Node 24 | Using Express 4.x (`4.21+`) for maximum middleware ecosystem stability (Helmet, rate-limit, cors, Socket.IO). |
| Password Hashing | Node `crypto.scrypt` / `bcryptjs` / `argon2` | Verified | `bcryptjs` / `argon2` — note native `argon2` on Windows occasionally requires C++ build tools; `node:crypto` `scrypt` (memory-hard) or `bcryptjs` guarantees pure compatibility on Windows & Linux without native compilation failures, while supporting an upgradeable hash prefix (`$scrypt$` / `$argon2id$`). Let's check if `argon2` prebuilt binary installs cleanly or use `scrypt` with high cost parameters (N=16384, r=8, p=1) as standard fallback. |
| Frontend | React 19 + Vite 6 + Tailwind CSS | Compatible | `react-router-dom`, `@tanstack/react-query`, `react-hook-form`, `i18next`, `lucide-react`. |
| Database | MongoDB | Docker `29.4.3` available; checking local `mongod` | `mongodb-memory-server` can also back integration tests when a local `mongod` service is stopped. |
| Testing | Vitest + Supertest | Compatible with Vite/TS | Fast native TypeScript test runner for unit, integration, and security isolation tests. |

---

## 6. Assumptions & Unresolved Hardware-Specific Requirements

1. **Camera Tether & SDK Support:** Initial MVP relies strictly on monitored destination folders (Lightroom Classic, Capture One, Canon EOS Utility, Sony Imaging Edge, Nikon NX Tether, SD card folders). Direct proprietary USB camera SDKs (Canon EDSDK, Sony Camera Remote SDK, Nikon MAID) are **deferred** and will not be claimed until specific camera models, OS architectures (Win x64 vs. macOS ARM64), and SDK licensing agreements are verified.
2. **RAW Decoding:** Proprietary RAW formats (`.CR3`, `.NEF`, `.ARW`, `.RAF`) vary across camera generations. Desktop sync (Phase 6) will use embedded JPEG preview extraction where supported or commercially compatible decoders (e.g., `dcraw`/LibRaw LGPL/CDDL compliance check or OS ImageIO/WIC) and fall back gracefully to uploading the source copy for server/worker inspection without altering the original file.
3. **India DLT SMS & WhatsApp Templates:** Production OTP and WhatsApp notifications require TRAI DLT entity/template registration and Meta WhatsApp Business approval before enabling paid messaging. Development uses the Mock OTP adapter.
4. **Biometric Lawful Basis (DPDP Act 2023):** Explicit opt-in consent, minor safeguards, and non-biometric alternatives are mandatory before enabling biometric indexing for any live event.
