import { Router, type RequestHandler } from 'express';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import { PLATFORM_PERMISSIONS } from '@spotmypic/permissions';
import {
  adminEventsQuerySchema,
  adminStorageQuerySchema,
  createStudioSchema,
  paginationQuerySchema,
  updateStudioSchema,
} from '@spotmypic/validation';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { requireActorTypes, requirePermissions } from '../../middleware/authorize.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendCreated, sendOk } from '../../utils/response.js';
import { AdminService } from './admin.service.js';
import { AdminEventsService } from './adminEvents.service.js';
import { AdminStorageService } from './adminStorage.service.js';
import { mountAdminDevicesRoutes } from '../devices/device.routes.js';

export function createAdminRouter(
  env: ApiEnvConfig,
  storage: IStorageProvider,
  authenticate: RequestHandler
): Router {
  const router = Router();
  const adminService = new AdminService();
  const adminEventsService = new AdminEventsService();
  const adminStorageService = new AdminStorageService(env, storage);

  router.use(authenticate, requireActorTypes('platform_admin'));

  router.get(
    '/studios',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_READ),
    validateQuery(paginationQuerySchema),
    async (req, res, next) => {
      try {
        const result = await adminService.listStudios(req.query as never);
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/studios',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_CREATE),
    validateBody(createStudioSchema),
    async (req, res, next) => {
      try {
        const studio = await adminService.createStudio(req.body, req.actor!.id);
        sendCreated(res, { studio });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/studios/:studioId',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_UPDATE),
    validateBody(updateStudioSchema),
    async (req, res, next) => {
      try {
        const studio = await adminService.updateStudio(
          String(req.params.studioId),
          req.body,
          req.actor!.id
        );
        sendOk(res, { studio });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/studios/:studioId/suspend',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_SUSPEND),
    async (req, res, next) => {
      try {
        const studio = await adminService.setStudioStatus(
          String(req.params.studioId),
          'suspended',
          req.actor!.id
        );
        sendOk(res, { studio });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/studios/:studioId/activate',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_SUSPEND),
    async (req, res, next) => {
      try {
        const studio = await adminService.setStudioStatus(
          String(req.params.studioId),
          'active',
          req.actor!.id
        );
        sendOk(res, { studio });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events/summary',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_READ),
    async (_req, res, next) => {
      try {
        const summary = await adminEventsService.getSummary();
        sendOk(res, summary);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events',
    requirePermissions(PLATFORM_PERMISSIONS.STUDIOS_READ),
    validateQuery(adminEventsQuerySchema),
    async (req, res, next) => {
      try {
        const result = await adminEventsService.listEvents(req.query as never);
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/storage/summary',
    requirePermissions(PLATFORM_PERMISSIONS.USAGE_READ),
    async (_req, res, next) => {
      try {
        const summary = await adminStorageService.getSummary();
        sendOk(res, summary);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/storage',
    requirePermissions(PLATFORM_PERMISSIONS.USAGE_READ),
    validateQuery(adminStorageQuerySchema),
    async (req, res, next) => {
      try {
        const result = await adminStorageService.listStudiosStorage(req.query as never);
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  mountAdminDevicesRoutes(router, env);

  return router;
}
