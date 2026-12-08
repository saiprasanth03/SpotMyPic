import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import {
  acceptInvitationSchema,
  loginSchema,
  refreshTokenSchema,
} from '@spotmypic/validation';
import { validateBody } from '../../middleware/validate.js';
import { sendOk } from '../../utils/response.js';
import { StudioTeamService } from '../studio/studioTeam.service.js';
import { AuthService } from './auth.service.js';
import type { RequestHandler } from 'express';

export function createAuthRouter(env: ApiEnvConfig, authenticate: RequestHandler): Router {
  const router = Router();
  const authService = new AuthService(env);
  const studioTeamService = new StudioTeamService(env);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 1000 : 30,
    standardHeaders: true,
    legacyHeaders: false,
  });

  router.post('/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const result = await authService.login(req.body, req.ip);
      sendOk(res, result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', authLimiter, validateBody(refreshTokenSchema), async (req, res, next) => {
    try {
      const result = await authService.refresh(req.body.refreshToken);
      sendOk(res, result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', validateBody(refreshTokenSchema), async (req, res, next) => {
    try {
      await authService.logout(req.body.refreshToken);
      sendOk(res, { loggedOut: true });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/invitations/accept',
    authLimiter,
    validateBody(acceptInvitationSchema),
    async (req, res, next) => {
      try {
        const result = await studioTeamService.acceptInvitation(
          req.body,
          req.ip,
          res.locals.requestId as string | undefined
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/me', authenticate, (req, res) => {
    sendOk(res, req.actor);
  });

  return router;
}
