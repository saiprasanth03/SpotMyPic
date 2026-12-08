# Deployment Guide

**Status:** Local Docker Compose & Dev Setup Implemented (Phase 1); Production AWS Deployment Planned (Phase 13–14).

## Local Development Deployment

1. Copy `.env.example` to `.env`.
2. Start MongoDB via Docker Compose: `docker compose up -d mongodb` (or run `npm run db:dev` for isolated local development).
3. Install dependencies: `npm install`.
4. Synchronize database indexes: `npm run db:indexes -w @spotmypic/api`.
5. Seed initial Master Super Admin: `npm run seed:admin`.
6. Run API & Web in dev mode: `npm run dev`.
   - Optional mobile QR scan testing over local Wi-Fi: set `DEV_LAN_PUBLIC_URL=http://<YOUR_LAN_IP>:5173` in `.env` and restart dev servers so generated QR URLs point to your LAN address instead of `localhost`.

## Production Deployment Gate

Production deployment requires explicit owner approval, non-default secrets, production adapters (`s3`, `sqs`, approved OTP/AI providers), TLS termination via Nginx/ALB, and passing Phase 13 security & load tests.
