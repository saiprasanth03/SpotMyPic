import { Router, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import { PLATFORM_PERMISSIONS, STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import {
  deviceHeartbeatSchema,
  deviceLogoutSchema,
  devicePairSchema,
  deviceRefreshSchema,
  deviceRegisterSchema,
  listDevicesQuerySchema,
  revokeDeviceSchema,
  updateDeviceSchema,
} from '@spotmypic/validation';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { requireActorTypes, requirePermissions } from '../../middleware/authorize.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { verifyAccessToken } from '../../utils/jwt.js';
import { sendCreated, sendOk } from '../../utils/response.js';
import { DeviceService } from './device.service.js';

export function createDevicesPublicRouter(env: ApiEnvConfig, storage: IStorageProvider, authenticate: RequestHandler): Router {
  const router = Router();
  const deviceService = new DeviceService(env, storage);

  const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 500 : 40,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Pair desktop app via email+password (or authenticated studio user Bearer token)
  router.post(
    '/pair',
    authRateLimiter,
    validateBody(devicePairSchema),
    async (req, res, next) => {
      try {
        // Optional bearer token path for already logged-in sessions
        const authHeader = req.header('authorization');
        let actor;
        if (authHeader && authHeader.startsWith('Bearer ')) {
          try {
            const payload = verifyAccessToken(
              authHeader.slice('Bearer '.length).trim(),
              env.JWT_ACCESS_SECRET
            );
            if (payload.actorType === 'studio_user' && payload.studioId) {
              actor = {
                id: payload.sub,
                email: '',
                name: '',
                actorType: 'studio_user' as const,
                studioId: payload.studioId,
                roleSlug: payload.roleSlug,
                permissions: [],
              };
            }
          } catch {
            // Fall through to credential-based pairing if Bearer absent/invalid
          }
        }
        const data = await deviceService.pairDevice(
          req.body,
          actor,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/register',
    authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.DEVICES_REGISTER),
    validateBody(deviceRegisterSchema),
    async (req, res, next) => {
      try {
        const data = await deviceService.registerDevice(
          req.actor!,
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendCreated(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/refresh',
    authRateLimiter,
    validateBody(deviceRefreshSchema),
    async (req, res, next) => {
      try {
        const data = await deviceService.refreshDeviceSession(
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/heartbeat',
    authenticate,
    requireActorTypes('studio_user'),
    validateBody(deviceHeartbeatSchema),
    async (req, res, next) => {
      try {
        const data = await deviceService.heartbeat(req.actor!, req.body);
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/logout',
    authenticate,
    requireActorTypes('studio_user'),
    validateBody(deviceLogoutSchema),
    async (req, res, next) => {
      try {
        await deviceService.logoutDevice(
          req.actor!,
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { loggedOut: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/me', authenticate, requireActorTypes('studio_user'), async (req, res, next) => {
    try {
      const device = await deviceService.getMyDevice(
        req.actor!,
        typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined
      );
      sendOk(res, { device });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/me/events',
    authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_READ),
    async (req, res, next) => {
      try {
        const data = await deviceService.getAuthorizedEvents(req.actor!);
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/me/usage',
    authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ),
    async (req, res, next) => {
      try {
        const data = await deviceService.getMyUsage(
          req.actor!,
          typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined
        );
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

export function mountStudioDevicesRoutes(
  router: Router,
  env: ApiEnvConfig,
  storage?: IStorageProvider
): void {
  const deviceService = new DeviceService(env, storage);

  router.get(
    '/devices',
    requirePermissions(STUDIO_PERMISSIONS.DEVICES_READ),
    validateQuery(listDevicesQuerySchema),
    async (req, res, next) => {
      try {
        const data = await deviceService.listStudioDevices(req.actor!.studioId!, req.query as never);
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/devices/:deviceId',
    requirePermissions(STUDIO_PERMISSIONS.DEVICES_READ),
    async (req, res, next) => {
      try {
        const data = await deviceService.getStudioDeviceDetail(
          req.actor!.studioId!,
          String(req.params.deviceId)
        );
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/devices/:deviceId',
    requirePermissions(STUDIO_PERMISSIONS.DEVICES_REGISTER),
    validateBody(updateDeviceSchema),
    async (req, res, next) => {
      try {
        const data = await deviceService.updateStudioDevice(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.deviceId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/devices/:deviceId/revoke',
    requirePermissions(STUDIO_PERMISSIONS.DEVICES_REVOKE),
    validateBody(revokeDeviceSchema),
    async (req, res, next) => {
      try {
        const data = await deviceService.revokeStudioDevice(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.deviceId),
          req.body.reason,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );

  // Desktop Releases Manifest (Authorized studio members only, zero fabricated installers)
  router.get('/desktop-releases', requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ), async (_req, res, next) => {
    try {
      const manifest = await deviceService.getDesktopReleaseManifest(env.PLATFORM_NAME);
      sendOk(res, manifest);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/desktop-releases/download/:filename',
    requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ),
    async (req, res, next) => {
      try {
        if (req.actor!.actorType !== 'studio_user') {
          throw new ForbiddenError('Studio membership required');
        }
        const resolved = await deviceService.resolveDesktopReleaseFile(String(req.params.filename));
        if (!resolved) {
          throw new NotFoundError('Installer file not built or unavailable on server');
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.download(resolved.absPath, resolved.safeName);
      } catch (err) {
        next(err);
      }
    }
  );
}

export function mountAdminDevicesRoutes(router: Router, env: ApiEnvConfig): void {
  const deviceService = new DeviceService(env);

  router.get(
    '/devices/summary',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_READ),
    async (_req, res, next) => {
      try {
        const summary = await deviceService.getAdminDeviceSummary();
        sendOk(res, summary);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/devices',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_READ),
    validateQuery(listDevicesQuerySchema),
    async (req, res, next) => {
      try {
        const data = await deviceService.listAdminDevices(req.query as never);
        sendOk(res, data);
      } catch (err) {
        next(err);
      }
    }
  );
}
