import type { NextFunction, Request, Response } from 'express';
import type { ActorType } from '@spotmypic/shared-types';
import { hasAllPermissions } from '@spotmypic/permissions';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function requireActorTypes(...allowed: ActorType[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.actor) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowed.includes(req.actor.actorType)) {
      next(new ForbiddenError('Actor type is not permitted for this resource'));
      return;
    }
    next();
  };
}

export function requirePermissions(...required: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.actor) {
      next(new UnauthorizedError());
      return;
    }
    if (!hasAllPermissions(req.actor.permissions, required)) {
      next(new ForbiddenError('Missing required permission(s)'));
      return;
    }
    next();
  };
}

/**
 * Prevents cross-tenant IDOR when routes include a :studioId parameter.
 */
export function requireSameStudioParam(paramName = 'studioId') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.actor) {
      next(new UnauthorizedError());
      return;
    }
    const targetStudioId = req.params[paramName];
    if (req.actor.actorType === 'studio_user') {
      if (!req.actor.studioId || req.actor.studioId !== targetStudioId) {
        next(new ForbiddenError('Cross-tenant studio access denied', 'TENANT_ISOLATION_VIOLATION'));
        return;
      }
    }
    next();
  };
}
