# Phase 4 — Opaque QR Codes, Printable Posters & Public Landing

## 1. Cryptographically Opaque Access Tokens
- Event and sub-event guest QR links (`eventAccessLinks` collection) generate 192-bit URL-safe random tokens via `crypto.randomBytes(24).toString('base64url')`.
- Indexed lookups verify `sha256Hex(token)` against `tokenHash` (`unique` index).
- URLs never leak internal MongoDB ObjectIds, studio slugs, team emails, or sequential counters.

## 2. Public URL Resolution & Local LAN Mobile Testing
- Base URL resolution (`resolvePublicEventBaseUrl` in `@spotmypic/configuration`):
  1. `PUBLIC_APP_URL` (production / staged public domain)
  2. `DEV_LAN_PUBLIC_URL` (non-production override for scanning from a phone on local Wi-Fi, e.g., `http://192.168.1.42:5173`)
  3. Primary `WEB_ORIGIN` (default `http://localhost:5173`)

## 3. Scannable QR Generation & Printable PDF Posters (₹0 Local Cost)
- **QR PNG & SVG**: Generated server-side via open-source `qrcode` (`512x512`, error correction `M`).
- **Pixel Verification**: Verified in automated tests (`apps/api/tests/phase4-events-and-qr.test.ts`) by parsing generated PNGs with `pngjs` and decoding with `jsqr` to assert an exact byte match with `targetUrl`.
- **Printable PDF Posters**: Generated on demand via `pdfkit` supporting:
  - Sizes: **A4 Portrait** and **A5 Standee**
  - Locales: **English (`en`)**, **Telugu (`te`)**, and **Hindi (`hi`)** using Windows `Nirmala.ttc` Unicode collection (`NirmalaUI`) when available, with `Helvetica` fallback in minimal Linux environments.
  - Content: Studio branding header, Event Title, optional Sub-Event header, Date & Venue, embedded `H`-correction QR image, scan instructions, fallback URL, and centralized `LuminaSync` footer.

## 4. Public Guest Landing Endpoint Security (`/api/v1/public/events/:token`)
Returns a strictly **allowlisted `PublicEventLandingDto`** handling all states cleanly (`valid`, `revoked`, `expired`, `not_found`, `studio_suspended`, and all 8 event statuses):
- **Never exposes** host emails, phone numbers, internal user IDs, studio quota stats, team rosters, or sibling QR tokens.
- Revoking or regenerating a QR link marks old tokens `revoked` immediately so scanned old posters display a clean unavailable notice.
