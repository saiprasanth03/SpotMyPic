import { Router, type RequestHandler } from 'express';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import type { PlatformBrandingConfig } from '@spotmypic/shared-types';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { mountStudioDevicesRoutes } from '../devices/device.routes.js';
import { mountStudioEventsRoutes } from '../events/events.routes.js';
import {
  PERMISSION_CATALOG,
  PERMISSION_CATEGORIES,
  STUDIO_PERMISSIONS,
} from '@spotmypic/permissions';
import {
  assignMemberRoleSchema,
  createInvitationSchema,
  createRoleSchema,
  roleQuerySchema,
  teamQuerySchema,
  updateRoleSchema,
  updateTeamMemberSchema,
} from '@spotmypic/validation';
import { StudioModel } from '../../models/studio.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import {
  requireActorTypes,
  requirePermissions,
  requireSameStudioParam,
} from '../../middleware/authorize.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { NotFoundError } from '../../utils/errors.js';
import { sendCreated, sendOk } from '../../utils/response.js';
import { StudioRolesService } from './studioRoles.service.js';
import { StudioTeamService } from './studioTeam.service.js';

export function createStudioRouter(
  env: ApiEnvConfig,
  branding: PlatformBrandingConfig,
  storage: IStorageProvider,
  authenticate: RequestHandler
): Router {
  const router = Router();
  const teamService = new StudioTeamService(env);
  const rolesService = new StudioRolesService();

  router.use(authenticate, requireActorTypes('studio_user'));

  router.get(
    '/profile',
    requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ),
    async (req, res, next) => {
      try {
        const studioId = req.actor!.studioId!;
        const [studio, quota, teamUsage] = await Promise.all([
          StudioModel.findById(studioId).lean(),
          StudioQuotaModel.findOne({ studioId }).lean(),
          teamService.getTeamUsage(studioId),
        ]);
        if (!studio) {
          throw new NotFoundError('Studio not found');
        }
        sendOk(res, {
          studio: {
            id: String(studio._id),
            name: studio.name,
            slug: studio.slug,
            status: studio.status,
            branding: studio.branding,
            enabledFeatures: studio.enabledFeatures,
          },
          quotas: quota,
          teamUsage,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/usage/team',
    requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ),
    async (req, res, next) => {
      try {
        const usage = await teamService.getTeamUsage(req.actor!.studioId!);
        sendOk(res, usage);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/permissions',
    requirePermissions(STUDIO_PERMISSIONS.ROLES_READ),
    (_req, res) => {
      sendOk(res, {
        permissions: PERMISSION_CATALOG,
        categories: PERMISSION_CATEGORIES,
      });
    }
  );

  // Team Management
  router.get(
    '/team',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_READ),
    validateQuery(teamQuerySchema),
    async (req, res, next) => {
      try {
        const result = await teamService.listTeam(req.actor!.studioId!, req.query as never);
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/team/invitations',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_INVITE),
    validateBody(createInvitationSchema),
    async (req, res, next) => {
      try {
        const result = await teamService.createInvitation(
          req.actor!.studioId!,
          req.actor!,
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendCreated(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/team/invitations/:invitationId/resend',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_INVITE),
    async (req, res, next) => {
      try {
        const result = await teamService.resendInvitation(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.invitationId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/team/invitations/:invitationId',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_INVITE),
    async (req, res, next) => {
      try {
        await teamService.revokeInvitation(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.invitationId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { revoked: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/team/:memberId',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_READ),
    async (req, res, next) => {
      try {
        const result = await teamService.getMember(
          req.actor!.studioId!,
          String(req.params.memberId)
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/team/:memberId',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_UPDATE),
    validateBody(updateTeamMemberSchema),
    async (req, res, next) => {
      try {
        const member = await teamService.updateMember(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.memberId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { member });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/team/:memberId/roles',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_ASSIGN_ROLES),
    validateBody(assignMemberRoleSchema),
    async (req, res, next) => {
      try {
        const member = await teamService.assignRole(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.memberId),
          req.body.roleId,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { member });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/team/:memberId/suspend',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_SUSPEND),
    async (req, res, next) => {
      try {
        const member = await teamService.suspendMember(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.memberId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { member });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/team/:memberId/activate',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_ACTIVATE),
    async (req, res, next) => {
      try {
        const member = await teamService.activateMember(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.memberId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { member });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/team/:memberId',
    requirePermissions(STUDIO_PERMISSIONS.TEAM_REMOVE),
    async (req, res, next) => {
      try {
        await teamService.removeMember(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.memberId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { removed: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // Roles Management
  router.get(
    '/roles',
    requirePermissions(STUDIO_PERMISSIONS.ROLES_READ),
    validateQuery(roleQuerySchema),
    async (req, res, next) => {
      try {
        const result = await rolesService.listRoles(req.actor!.studioId!, req.query as never);
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/roles',
    requirePermissions(STUDIO_PERMISSIONS.ROLES_CREATE),
    validateBody(createRoleSchema),
    async (req, res, next) => {
      try {
        const role = await rolesService.createRole(
          req.actor!.studioId!,
          req.actor!,
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendCreated(res, { role });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/roles/:roleId',
    requirePermissions(STUDIO_PERMISSIONS.ROLES_READ),
    async (req, res, next) => {
      try {
        const result = await rolesService.getRole(
          req.actor!.studioId!,
          String(req.params.roleId)
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/roles/:roleId',
    requirePermissions(STUDIO_PERMISSIONS.ROLES_UPDATE),
    validateBody(updateRoleSchema),
    async (req, res, next) => {
      try {
        const role = await rolesService.updateRole(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.roleId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { role });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/roles/:roleId',
    requirePermissions(STUDIO_PERMISSIONS.ROLES_DELETE),
    async (req, res, next) => {
      try {
        await rolesService.deleteRole(
          req.actor!.studioId!,
          req.actor!,
          String(req.params.roleId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { deleted: true });
      } catch (err) {
        next(err);
      }
    }
  );

  mountStudioEventsRoutes(router, env, branding, authenticate);
  mountStudioDevicesRoutes(router, env, storage);

  // Kept for tenant isolation verification
  router.get(
    '/:studioId/summary',
    requireSameStudioParam('studioId'),
    requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ),
    async (req, res, next) => {
      try {
        const studio = await StudioModel.findOne({ _id: req.actor!.studioId }).lean();
        if (!studio) {
          throw new NotFoundError('Studio not found');
        }
        sendOk(res, {
          id: String(studio._id),
          name: studio.name,
          slug: studio.slug,
          status: studio.status,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
