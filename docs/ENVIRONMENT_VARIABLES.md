# Environment Variables Reference

Copy `.env.example` to `.env` at the repository root before starting local services. **Never commit `.env` files.**

| Variable | Required | Default (Dev) | Description |
|---|---|---|---|
| `NODE_ENV` | Yes | `development` | `development`, `test`, or `production` |
| `PORT` | No | `4000` | API HTTP port |
| `WEB_ORIGIN` | Yes | `http://localhost:5173` | Allowed CORS origin(s), comma-separated |
| `PUBLIC_APP_URL` | No | *(Derived from WEB_ORIGIN)* | Optional canonical public base URL for QR links |
| `DEV_LAN_PUBLIC_URL` | No | *(Empty)* | Optional LAN URL (`http://<LAN-IP>:5173`) for local mobile QR testing in dev |
| `MONGODB_URI` | Yes | `mongodb://localhost:27017/spotmypic_dev` | MongoDB connection string |
| `JWT_ACCESS_SECRET` | Yes | Dev secret (>=32 chars) | Signing secret for short-lived access JWTs (must be unique in prod) |
| `JWT_REFRESH_SECRET` | Yes | Dev secret (>=32 chars) | Signing secret for refresh JWTs (must be unique in prod) |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` | Access token lifetime |
| `JWT_REFRESH_EXPIRES_IN` | No | `7d` | Refresh token lifetime |
| `PLATFORM_NAME` | No | `LuminaSync` | Configurable platform brand name |
| `PLATFORM_PRIMARY_COLOR` | No | `"#0F172A"` | Configurable brand primary hex (quote `#` values in `.env`) |
| `PLATFORM_ACCENT_COLOR` | No | `"#D97706"` | Configurable brand accent hex (quote `#` values in `.env`) |
| `STORAGE_PROVIDER` | No | `local` | `local` (dev only) or `s3` |
| `AI_PROVIDER` | No | `mock` | `mock` (dev/test only) or `rekognition` / `self_hosted` |
| `OTP_PROVIDER` | No | `mock` | `mock` (dev/test only) or `sms_india` / `whatsapp` |
| `QUEUE_PROVIDER` | No | `local` | `local` (dev/test only) or `sqs` |
| `LOCAL_STORAGE_ROOT` | No | `./.local-storage` | Local object storage root (`.local-storage/media/` used for Phase 5 media) |
| `AWS_REGION` | No | `ap-south-1` | Target AWS region (Mumbai compatibility) |
| `AWS_S3_BUCKET` | No | *(Empty)* | Private S3 bucket when `STORAGE_PROVIDER=s3` |
| `AWS_S3_ENDPOINT` | No | *(Empty)* | Optional S3-compatible emulator endpoint |
| `AWS_SQS_QUEUE_URL` | No | *(Empty)* | SQS queue URL when `QUEUE_PROVIDER=sqs` |
| `MEDIA_MAX_IMAGE_BYTES` | No | `52428800` | Max single image upload size (50 MB default) |
| `MEDIA_MAX_VIDEO_BYTES` | No | `1073741824` | Max single video upload size (1 GB default) |
| `MEDIA_MAX_IMAGE_PIXELS` | No | `120000000` | Sharp decompression-bomb pixel cap (120 MP) |
| `MEDIA_WORKER_CONCURRENCY` | No | `2` | Background media worker concurrent jobs |
| `FFMPEG_PATH` / `FFPROBE_PATH` | No | *(Auto-resolved from bundled static pkgs)* | Optional override paths to FFmpeg/FFprobe (`ffmpeg-static` / `ffprobe-static` auto-resolved locally without altering global `PATH`) |
| `LUMINASYNC_VAULT_SECRET` | No | *(Derived/Desktop OS `safeStorage`)* | Optional test/headless encryption fallback key when OS DPAPI/Keychain GUI session is unavailable |
| `LUMINASYNC_APPDATA_DIR` | No | *(Electron `app.getPath('userData')`)* | Override for desktop staging/cache/SQLite WAL workspace during automated & isolated E2E runs |
| `SEED_ADMIN_EMAIL` | No | `admin@platform.local` | Master Super Admin email for `scripts/seed-admin` |
| `SEED_ADMIN_PASSWORD` | No | *(Set in `.env`)* | Initial Master Super Admin password for local seeding |

> **Production Guardrail:** `apps/api` refuses to boot in `NODE_ENV=production` if `mock` or `local` providers are configured, or if default dev JWT secrets are detected.
