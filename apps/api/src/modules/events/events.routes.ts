import { Router, type RequestHandler } from 'express';
import mongoose from 'mongoose';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { PlatformBrandingConfig } from '@spotmypic/shared-types';
import {
  createEventAssignmentSchema,
  createEventQrLinkSchema,
  createEventSchema,
  createSubEventSchema,
  eventListQuerySchema,
  posterQuerySchema,
  reorderSubEventsSchema,
  transitionEventStatusSchema,
  updateEventAssignmentSchema,
  updateEventSchema,
  updateSubEventSchema,
} from '@spotmypic/validation';
import { RoleModel } from '../../models/role.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { UserModel } from '../../models/user.model.js';
import { requirePermissions } from '../../middleware/authorize.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendCreated, sendOk } from '../../utils/response.js';
import { EventAccessPolicyService } from './eventAccess.service.js';
import { EventService } from './event.service.js';
import { SubEventService } from './subEvent.service.js';
import { EventAssignmentService } from './eventAssignment.service.js';
import { EventQrService } from './eventQr.service.js';

export function mountStudioEventsRoutes(
  router: Router,
  env: ApiEnvConfig,
  branding: PlatformBrandingConfig,
  _authenticate: RequestHandler
): void {
  const eventService = new EventService();
  const subEventService = new SubEventService();
  const assignmentService = new EventAssignmentService();
  const qrService = new EventQrService(env, branding);
  const accessPolicy = new EventAccessPolicyService();

  router.get(
    '/usage/events',
    requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ),
    async (req, res, next) => {
      try {
        const usage = await eventService.getEventUsage(req.actor!.studioId!);
        sendOk(res, usage);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_READ),
    validateQuery(eventListQuerySchema),
    async (req, res, next) => {
      try {
        const result = await eventService.listEvents(
          req.actor!.studioId!,
          req.actor!,
          req.query as never
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/events',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_CREATE),
    validateBody(createEventSchema),
    async (req, res, next) => {
      try {
        const result = await eventService.createEvent(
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

  router.get(
    '/events/:eventId',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_READ),
    async (req, res, next) => {
      try {
        const result = await eventService.getEvent(
          req.actor!,
          String(req.params.eventId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/events/:eventId',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_UPDATE),
    validateBody(updateEventSchema),
    async (req, res, next) => {
      try {
        const result = await eventService.updateEvent(
          req.actor!,
          String(req.params.eventId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/events/:eventId/status',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_UPDATE),
    validateBody(transitionEventStatusSchema),
    async (req, res, next) => {
      try {
        const result = await eventService.transitionStatus(
          req.actor!,
          String(req.params.eventId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Assignable studio members helper (gated by events.assign.members without requiring full team.read)
  router.get(
    '/events/:eventId/assignable-members',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS),
    async (req, res, next) => {
      try {
        await accessPolicy.assertCanAccessEvent(
          req.actor!,
          String(req.params.eventId),
          STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS,
          { requestId: res.locals.requestId as string | undefined, ipAddress: req.ip }
        );
        const studioId = req.actor!.studioId!;
        const memberships = await StudioMembershipModel.find({
          studioId,
          status: 'active',
        }).lean();
        const userIds = memberships.map((m) => m.userId);
        const roleIds = memberships.map((m) => m.roleId);
        const [users, roles] = await Promise.all([
          UserModel.find({ _id: mongoose.trusted({ $in: userIds }) })
            .select('_id name email')
            .lean(),
          RoleModel.find({ studioId, _id: mongoose.trusted({ $in: roleIds }) })
            .select('_id name slug')
            .lean(),
        ]);
        const userMap = new Map(users.map((u) => [String(u._id), u]));
        const roleMap = new Map(roles.map((r) => [String(r._id), r]));
        const candidates = memberships
          .map((m) => {
            const u = userMap.get(String(m.userId));
            const r = roleMap.get(String(m.roleId));
            if (!u) return null;
            return {
              userId: String(u._id),
              membershipId: String(m._id),
              name: u.name,
              email: u.email,
              roleSlug: r?.slug ?? m.roleSlug,
              roleName: r?.name ?? m.roleSlug,
            };
          })
          .filter(Boolean);
        sendOk(res, { members: candidates });
      } catch (err) {
        next(err);
      }
    }
  );

  // Sub-Events
  router.get(
    '/events/:eventId/sub-events',
    requirePermissions(STUDIO_PERMISSIONS.SUBEVENTS_READ),
    async (req, res, next) => {
      try {
        const result = await subEventService.listSubEvents(
          req.actor!,
          String(req.params.eventId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/events/:eventId/sub-events',
    requirePermissions(STUDIO_PERMISSIONS.SUBEVENTS_CREATE),
    validateBody(createSubEventSchema),
    async (req, res, next) => {
      try {
        const result = await subEventService.createSubEvent(
          req.actor!,
          String(req.params.eventId),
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
    '/events/:eventId/sub-events/reorder',
    requirePermissions(STUDIO_PERMISSIONS.SUBEVENTS_UPDATE),
    validateBody(reorderSubEventsSchema),
    async (req, res, next) => {
      try {
        const result = await subEventService.reorderSubEvents(
          req.actor!,
          String(req.params.eventId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/events/:eventId/sub-events/:subEventId',
    requirePermissions(STUDIO_PERMISSIONS.SUBEVENTS_UPDATE),
    validateBody(updateSubEventSchema),
    async (req, res, next) => {
      try {
        const result = await subEventService.updateSubEvent(
          req.actor!,
          String(req.params.eventId),
          String(req.params.subEventId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Event Team Assignments
  router.get(
    '/events/:eventId/assignments',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_READ),
    async (req, res, next) => {
      try {
        const result = await assignmentService.listAssignments(
          req.actor!,
          String(req.params.eventId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/events/:eventId/assignments',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS),
    validateBody(createEventAssignmentSchema),
    async (req, res, next) => {
      try {
        const result = await assignmentService.assignMember(
          req.actor!,
          String(req.params.eventId),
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

  router.patch(
    '/events/:eventId/assignments/:assignmentId',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS),
    validateBody(updateEventAssignmentSchema),
    async (req, res, next) => {
      try {
        const result = await assignmentService.updateAssignment(
          req.actor!,
          String(req.params.eventId),
          String(req.params.assignmentId),
          req.body,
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
    '/events/:eventId/assignments/:assignmentId',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS),
    async (req, res, next) => {
      try {
        await assignmentService.removeAssignment(
          req.actor!,
          String(req.params.eventId),
          String(req.params.assignmentId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { removed: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // Event QR Codes & Posters
  router.get(
    '/events/:eventId/qr-links',
    requirePermissions(STUDIO_PERMISSIONS.EVENTS_READ),
    async (req, res, next) => {
      try {
        const result = await qrService.listQrLinks(
          req.actor!,
          String(req.params.eventId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/events/:eventId/qr-links',
    requirePermissions(STUDIO_PERMISSIONS.QR_GENERATE),
    validateBody(createEventQrLinkSchema),
    async (req, res, next) => {
      try {
        const result = await qrService.createQrLink(
          req.actor!,
          String(req.params.eventId),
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
    '/events/:eventId/qr-links/:linkId/revoke',
    requirePermissions(STUDIO_PERMISSIONS.QR_REVOKE),
    async (req, res, next) => {
      try {
        const result = await qrService.revokeQrLink(
          req.actor!,
          String(req.params.eventId),
          String(req.params.linkId),
          typeof req.body?.reason === 'string' ? req.body.reason : undefined,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/events/:eventId/qr-links/:linkId/regenerate',
    requirePermissions(STUDIO_PERMISSIONS.QR_REVOKE),
    async (req, res, next) => {
      try {
        const result = await qrService.regenerateQrLink(
          req.actor!,
          String(req.params.eventId),
          String(req.params.linkId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events/:eventId/qr-links/:linkId/png',
    requirePermissions(STUDIO_PERMISSIONS.QR_DOWNLOAD),
    async (req, res, next) => {
      try {
        const { buffer, filename } = await qrService.getQrPngBuffer(
          req.actor!,
          String(req.params.eventId),
          String(req.params.linkId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(buffer);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events/:eventId/qr-links/:linkId/svg',
    requirePermissions(STUDIO_PERMISSIONS.QR_DOWNLOAD),
    async (req, res, next) => {
      try {
        const { svg, filename } = await qrService.getQrSvgString(
          req.actor!,
          String(req.params.eventId),
          String(req.params.linkId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(svg);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events/:eventId/qr-links/:linkId/poster',
    requirePermissions(STUDIO_PERMISSIONS.QR_DOWNLOAD),
    validateQuery(posterQuerySchema),
    async (req, res, next) => {
      try {
        const q = req.query as unknown as { format: 'a4' | 'a5'; locale: 'en' | 'te' | 'hi' };
        const { buffer, filename } = await qrService.getQrPosterPdfBuffer(
          req.actor!,
          String(req.params.eventId),
          String(req.params.linkId),
          q.format,
          q.locale,
          res.locals.requestId as string | undefined,
          req.ip
        );
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(buffer);
      } catch (err) {
        next(err);
      }
    }
  );
}
