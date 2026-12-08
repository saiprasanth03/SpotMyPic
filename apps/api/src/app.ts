import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import type { Logger } from 'pino';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import type { PlatformBrandingConfig } from '@spotmypic/shared-types';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createAuthenticateMiddleware } from './middleware/authenticate.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';
import { createStudioRouter } from './modules/studio/studio.routes.js';
import { createPublicEventRouter } from './modules/events/publicEvent.routes.js';
import { createMediaV1Router } from './modules/media/media.routes.js';
import { createDevicesPublicRouter } from './modules/devices/device.routes.js';
import type { MediaWorkerService } from './modules/media/mediaWorker.service.js';
import { LocalQueueProvider, SqsQueueProvider, type IQueueProvider } from './providers/queue.provider.js';
import { createStorageProvider } from './providers/storage.factory.js';
import type { IStorageProvider } from './providers/storage.provider.js';
import { NotFoundError } from './utils/errors.js';

export interface AppDependencies {
  env: ApiEnvConfig;
  branding: PlatformBrandingConfig;
  logger: Logger;
  storage?: IStorageProvider;
  queue?: IQueueProvider;
  worker?: MediaWorkerService;
}

export function createApp({
  env,
  branding,
  logger,
  storage: injectedStorage,
  queue: injectedQueue,
  worker,
}: AppDependencies): Express {
  const app = express();
  const storage = injectedStorage ?? createStorageProvider(env);
  const queue =
    injectedQueue ??
    (env.QUEUE_PROVIDER === 'sqs' && env.AWS_SQS_QUEUE_URL
      ? new SqsQueueProvider(env.AWS_REGION, env.AWS_SQS_QUEUE_URL)
      : new LocalQueueProvider());
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'data:', 'blob:'],
        },
      },
    })
  );

  const allowedOrigins = env.WEB_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS'));
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: env.NODE_ENV === 'test' ? 2000 : env.NODE_ENV === 'development' ? 600 : 180,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  const authenticate = createAuthenticateMiddleware(env.JWT_ACCESS_SECRET);

  const v1 = express.Router();
  v1.use('/', createHealthRouter(env, branding));
  v1.use('/auth', createAuthRouter(env, authenticate));
  v1.use('/admin', createAdminRouter(env, storage, authenticate));
  v1.use('/studio', createStudioRouter(env, branding, storage, authenticate));
  v1.use('/devices', createDevicesPublicRouter(env, storage, authenticate));
  v1.use('/public', createPublicEventRouter(branding));
  v1.use('/', createMediaV1Router({ env, storage, queue, worker, authenticate }));

  app.use('/api/v1', v1);

  app.use((_req, _res, next) => {
    next(new NotFoundError('API route not found', 'ROUTE_NOT_FOUND'));
  });

  app.use(createErrorHandler(logger, env.NODE_ENV));

  return app;
}
