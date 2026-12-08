# Project Requirements & Acceptance Criteria

## 1. Core Non-Negotiable Requirements

1. Centralized master website serving 100+ independent studios without per-studio deployments.
2. Only Master Super Admin can register new studios; Studio Owners manage their own teams and custom roles within platform limits.
3. Strict tenant isolation (`studioId`) and event-level team restrictions (`eventAssignments`).
4. Unlimited event types (Weddings, Corporate, College Fests, Concerts, Sports, Custom) with multi-sub-event hierarchies.
5. Mobile-first guest gallery via opaque event QR codes, mobile OTP auth, explicit consent, biometric & non-biometric discovery, and multilingual UI (`en`, `te`, `hi`).
6. Universal Windows & macOS Desktop Auto Sync app supporting existing camera/editing folder workflows with **strict one-way non-destructive original file protection**.
7. Preview-first near-real-time photo availability; asynchronous FFmpeg video proxies, timestamped discovery, and personalized clips.
8. Temporary cloud media retention (configurable; default 7d originals/videos/clips, 15d compressed, 24h ZIPs) with automated cleanup that never touches photographer local files.
9. Provider-independent AI, storage, OTP, and notification abstractions; zero paid cloud spend during initial development (< ₹5,000 budget).

---

## 2. Phase 1 Acceptance Criteria

- [x] Monorepo builds cleanly (`packages/*`, `apps/api`, `apps/web`).
- [x] Centralized branding config in `@spotmypic/configuration` drives app name, colors, and metadata in both API and Web.
- [x] Master Admin and Studio User authentication works with password hashing, JWT access tokens, and rotating refresh tokens.
- [x] Role & permission enforcement middleware rejects unauthorized actions and prevents cross-tenant (`studioId`) access.
- [x] Automated tests verify auth flows, refresh token rotation/reuse detection, permission boundaries, and tenant isolation.
- [x] `docker-compose.yml` and `.env.example` allow zero-cost local startup.
