import { Router } from 'express';
import mongoose from 'mongoose';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import type { PlatformBrandingConfig } from '@spotmypic/shared-types';
import { sendOk } from '../../utils/response.js';
import { buildOpenApiSpec } from './openapi.js';

export function createHealthRouter(env: ApiEnvConfig, branding: PlatformBrandingConfig): Router {
  const router = Router();
  const openApiDoc = buildOpenApiSpec(branding);

  router.get('/health', (_req, res) => {
    const dbStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
    const dbState = dbStates[mongoose.connection.readyState] ?? 'unknown';
    sendOk(res, {
      status: 'ok',
      database: dbState,
      platformName: branding.platformName,
      environment: env.NODE_ENV,
      adapters: {
        storage: env.STORAGE_PROVIDER,
        ai: env.AI_PROVIDER,
        otp: env.OTP_PROVIDER,
        queue: env.QUEUE_PROVIDER,
      },
    });
  });

  router.get('/branding', (_req, res) => {
    sendOk(res, branding);
  });

  router.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiDoc);
  });

  return router;
}
