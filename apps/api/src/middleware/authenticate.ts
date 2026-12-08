import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedActor } from '@spotmypic/shared-types';
import { STUDIO_WIDE_EVENT_ROLE_SLUGS, SYSTEM_ROLE_DEFINITIONS } from '@spotmypic/permissions';
import { PlatformAdminModel } from '../models/platformAdmin.model.js';
import { UserModel } from '../models/user.model.js';
import { StudioMembershipModel } from '../models/studioMembership.model.js';
import { StudioModel } from '../models/studio.model.js';
import { StudioDeviceModel } from '../models/studioDevice.model.js';
import { RoleModel } from '../models/role.model.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/jwt.js';

declare module 'express-serve-static-core' {
  interface Request {
    actor?: AuthenticatedActor;
  }
}

export function createAuthenticateMiddleware(accessSecret: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.header('authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing or malformed authorization header');
      }
      const token = authHeader.slice('Bearer '.length).trim();
      let payload;
      try {
        payload = verifyAccessToken(token, accessSecret);
      } catch {
        throw new UnauthorizedError('Invalid or expired access token', 'TOKEN_INVALID');
      }

      if (payload.actorType === 'platform_admin') {
        const admin = await PlatformAdminModel.findById(payload.sub).lean();
        if (!admin || admin.status !== 'active') {
          throw new UnauthorizedError('Platform administrator account is inactive');
        }
        const roleDef = SYSTEM_ROLE_DEFINITIONS[admin.roleSlug];
        req.actor = {
          id: String(admin._id),
          email: admin.email,
          name: admin.name,
          actorType: 'platform_admin',
          studioId: null,
          roleSlug: admin.roleSlug,
          permissions: [...roleDef.permissions],
        };
        next();
        return;
      }

      if (payload.actorType === 'studio_user') {
        if (!payload.studioId) {
          throw new UnauthorizedError('Missing tenant studio context');
        }
        const [user, studio, membership] = await Promise.all([
          UserModel.findById(payload.sub).lean(),
          StudioModel.findById(payload.studioId).lean(),
          StudioMembershipModel.findOne({
            userId: payload.sub,
            studioId: payload.studioId,
          }).lean(),
        ]);

        if (!user || user.status !== 'active') {
          throw new UnauthorizedError('User account is inactive');
        }
        if (!studio) {
          throw new UnauthorizedError('Studio not found');
        }
        if (studio.status !== 'active') {
          throw new ForbiddenError('Studio is suspended or inactive', 'STUDIO_SUSPENDED');
        }
        if (!membership || membership.status !== 'active') {
          throw new ForbiddenError('Active studio membership required', 'MEMBERSHIP_INACTIVE');
        }

        if (payload.deviceId) {
          const device = await StudioDeviceModel.findOne({
            deviceId: payload.deviceId,
            studioId: payload.studioId,
            userId: payload.sub,
          }).lean();
          if (!device || device.status === 'revoked') {
            throw new ForbiddenError(
              'Desktop device session has been revoked',
              'DEVICE_REVOKED'
            );
          }
          if (device.status === 'suspended') {
            throw new ForbiddenError('Desktop device is suspended', 'DEVICE_SUSPENDED');
          }
        }

        const role = await RoleModel.findById(membership.roleId).lean();
        const permissions = role
          ? role.permissions
          : SYSTEM_ROLE_DEFINITIONS[membership.roleSlug as keyof typeof SYSTEM_ROLE_DEFINITIONS]
              ?.permissions ?? [];

        req.actor = {
          id: String(user._id),
          email: user.email,
          name: user.name,
          actorType: 'studio_user',
          studioId: String(studio._id),
          roleSlug: membership.roleSlug,
          deviceId: payload.deviceId,
          requiresEventAssignment:
            role?.requiresEventAssignment ??
            !STUDIO_WIDE_EVENT_ROLE_SLUGS.includes(membership.roleSlug),
          permissions: [...permissions],
        };
        next();
        return;
      }

      throw new UnauthorizedError('Unsupported actor type');
    } catch (err) {
      next(err);
    }
  };
}
