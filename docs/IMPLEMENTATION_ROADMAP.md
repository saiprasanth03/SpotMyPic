# Implementation Roadmap

Development proceeds sequentially. A phase is complete only after linting, TypeScript checks, automated tests, and builds pass, and documentation is synchronized.

| Phase | Scope | Key Deliverables | Status |
|---|---|---|---|
| **Phase 0** | Planning & Architecture | Architecture, ERD/Schema, Data Flows, Threat Model, Cost Plan, Roadmap, Acceptance Criteria | **Complete** |
| **Phase 1** | MERN Foundation | npm workspaces monorepo, shared packages (`configuration`, `shared-types`, `validation`, `permissions`, `ui`, `sdk`), Express + Mongoose API, JWT refresh rotation, RBAC middleware, React + Vite + Tailwind + i18next web shell, Docker Compose, Master Admin seed | **Complete** |
| **Phase 2** | Master Admin Portal | Master Admin studio/quota onboarding, update, suspend/activate (MFA, email owner invites, audit UI deferred) | **Foundation Complete** |
| **Phase 3** | Studio & Roles | Studio dashboard, Team invitations & lifecycle, 8 predefined & custom roles, atomic team quota enforcement, strict RBAC & tenant isolation suite | **Complete** |
| **Phase 4** | Events & QR Codes | Multi-type Event wizard, Sub-events, Event-level team assignments, Opaque token QR codes & printable multilingual posters | **Complete** |
| **Phase 5** | Media Management | `IStorageProvider` (Local + S3), Secure upload pipeline, Manual web uploads, Sharp thumbnails/previews, Video inspection & Range playback, Safe deletion | **Complete** |
| **Phase 6** | Desktop Auto Sync | Electron (Win/macOS), Device pairing, Chokidar watchers, Non-destructive workspace copy, SQLite queue, Preview-first upload, Original file integrity tests | **Complete (Win verified; macOS config only)** |
| **Phase 7** | Guest Experience | QR landing page, Mobile OTP adapter, Consent screen, Non-biometric alternatives, Multilingual (`en`, `te`, `hi`) | Pending |
| **Phase 8** | AI Photo Discovery | `IAIProvider` (Mock + Rekognition interface), Eligibility pipeline, Tenant/event-isolated indexing, Incremental matching, False-match & consent withdrawal | Pending |
| **Phase 9** | Downloads & Real-Time | Individual & streaming bulk ZIP downloads, Quality & watermark enforcement, Socket.IO tenant/session channels | Pending |
| **Phase 10** | Video Processing | Resumable video uploads, FFmpeg worker, Proxies, Timestamped video AI, Late-arriving guest strategy, On-demand clips | Pending |
| **Phase 11** | Retention & Cost Controls | Cleanup worker, S3 lifecycle alignment, Atomic quota reservation, Usage metering, Expiry notifications | Pending |
| **Phase 12** | Advanced Integrations | Isolated local FTP receiver, Mobile web upload, Optional Studio Google Drive / S3 backup, WhatsApp/SMS notifications | Pending |
| **Phase 13** | Production Preparation | Security/privacy/dependency audits, k6 load testing (100+ studio simulation), Win/macOS installers, AWS Mumbai IaC & backup/restore tests | Pending |
| **Phase 14** | Pilot Deployment | 1 authorized studio, 1 real event telemetry & cost review (requires explicit owner approval) | Pending |
