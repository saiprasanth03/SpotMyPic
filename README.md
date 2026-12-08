# LuminaSync (Configurable Platform Name) — Multi-Tenant AI-Powered Event Media Distribution Platform

> **Note:** The final platform name is not yet finalized. All branding (application name, short name, logo, favicon, and color palette) is centralized in `packages/configuration` so it can be rebranded without modifying individual components.

## Current Status

- **Active Phase:** Phase 6 Complete (Universal Non-Destructive Desktop Auto Sync Application + Pre-Phase 6 Stabilization) -> Ready for Phase 7 (Guest Discovery, OTP & Biometric Consent)
- **Implemented:** Monorepo structure, shared packages (`configuration`, `shared-types`, `validation`, `permissions`, `ui`, `sdk`), Express + TypeScript + Mongoose API (`21` MongoDB models, `scrypt` `N=65536` + JWT refresh-token rotation + instant `DEVICE_REVOKED` enforcement), Master Admin studio/quota/event/storage/device monitors, Studio Team Management & Custom Roles, Event & Sub-Event Lifecycle Manager with team assignments & opaque QR PNG/SVG/PDF posters, Local (`LocalStorageProvider`) + S3 (`S3StorageProvider` contract) storage adapters, manual + desktop preview-first upload pipelines with bundled `ffmpeg-static`/`ffprobe-static` + `sharp` derivatives, Universal Non-Destructive `@spotmypic/desktop` Electron `35.7.5` Auto Sync app (`win32-x64` verified + packaged unsigned installer `LuminaSync-AutoSync-0.1.0-x64.exe`; `darwin` configured/untested on Mac hardware), React + Vite + Tailwind web application (`en`, `te`, `hi`), `33/33` Vitest tests (`10` files), and `60/60` Playwright E2E checks (`53` Web + `7` Electron GUI).
- **Not Yet Implemented (Planned in Phases 7–14):** Full Master Admin MFA/audit UI (Phase 2 follow-up), macOS DMG runtime verification on Apple hardware & paid Authenticode/Apple signing, Guest OTP & Consent gallery (Phase 7), AI provider matching (Phase 8), Downloads & Socket.IO (Phase 9), Video proxy FFmpeg worker (Phase 10), Retention cleanup worker (Phase 11), Production AWS provisioning (Phases 13–14).

See [docs/PROGRESS.md](./docs/PROGRESS.md) and [docs/IMPLEMENTATION_ROADMAP.md](./docs/IMPLEMENTATION_ROADMAP.md) for full phase-by-phase tracking.

---

## Architecture Overview

- **Monorepo:** npm workspaces (`apps/*`, `packages/*`)
- **Web Frontend (`apps/web`):** React 19, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, React Hook Form + Zod, i18next (`en`, `te`, `hi`), Lucide Icons.
- **API Backend (`apps/api`):** Node.js (v24 LTS), Express, TypeScript, Mongoose, Zod, JWT (access + rotating refresh tokens), Argon2id/scrypt/bcrypt password hashing, Helmet, CORS, rate limiting, structured logging, OpenAPI (`/api/v1/docs`).
- **Database:** MongoDB (local development / Docker MongoDB; MongoDB Atlas for future cloud deployment).
- **Local Development Adapters:** Local filesystem storage emulator, in-process/simulated queue, mock OTP provider, mock AI provider, mock notification provider — zero paid AWS or SMS spend required during development.

---

## Repository Structure

```text
SpotMyPic/
├── apps/
│   ├── web/                # React + Vite master website (Master Admin, Studio, Team, Guest, Host)
│   ├── api/                # Modular monolith Express + TypeScript REST & Socket.IO API
│   ├── desktop/            # (Phase 6 Impl) Electron Windows & macOS Auto Sync application
│   └── worker/             # (Phases 5, 8–11) Background workers (image, AI, video, ZIP, retention)
├── packages/
│   ├── configuration/      # Centralized branding, env schemas, default quotas & retention policies
│   ├── shared-types/       # Shared TypeScript interfaces, enums, DTOs
│   ├── validation/         # Shared Zod schemas for API & UI
│   ├── permissions/        # RBAC roles, permission matrix, and authorization helpers
│   ├── ui/                 # Shared accessible UI primitives
│   └── sdk/                # Typed API client SDK
├── infrastructure/         # Docker, Nginx, and future AWS IaC templates
├── tests/                  # Cross-package integration, security, and e2e test suites
├── docs/                   # Comprehensive architecture, security, privacy, and progress docs
├── scripts/                # Database index/seed scripts and developer utilities
├── .env.example
├── docker-compose.yml
└── package.json
```

---

## Local Development Quick Start

1. **Prerequisites:** Node.js >= 20 LTS (tested on v24.21.0), npm >= 10, MongoDB (local persistent dev MongoDB via `npm run db:dev`, Docker `docker compose up -d mongodb`, or system MongoDB).
2. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   Generate strong random secrets for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `SEED_ADMIN_PASSWORD` inside `.env`.
3. **Install dependencies:**
   ```bash
   npm install
   ```
4. **Start local MongoDB (if Docker/system `mongod` is not running) & seed Master Admin:**
   ```bash
   npm run db:dev
   npm run db:indexes
   npm run seed:admin
   ```
5. **Run checks & tests:**
   ```bash
   npm run build
   npm run typecheck
   npm run lint
   npm test
   ```
6. **Start API & Web development servers:**
   ```bash
   npm run dev
   ```
   - Web UI: `http://localhost:5173`
   - API: `http://localhost:4000` (OpenAPI spec at `/api/v1/openapi.json`)

---

## Key Documentation

- [Architecture & Data Flows](./docs/ARCHITECTURE.md)
- [Database Schema & ERD](./docs/DATABASE_SCHEMA.md)
- [Role & Permission Matrix](./docs/ROLE_PERMISSIONS.md)
- [Threat Model](./docs/THREAT_MODEL.md)
- [Security Architecture](./docs/SECURITY.md)
- [Privacy & Biometric Governance](./docs/PRIVACY.md)
- [Original File Protection Spec](./docs/ORIGINAL_FILE_PROTECTION.md)
- [Cost Estimation & Budget Controls](./docs/COST_ESTIMATION.md)
- [Implementation Roadmap](./docs/IMPLEMENTATION_ROADMAP.md)
- [Progress Tracker](./docs/PROGRESS.md)
