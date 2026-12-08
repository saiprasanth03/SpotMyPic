import express, { Router, type RequestHandler } from 'express';
import {
  MEDIA_FORMAT_COMPATIBILITY_MATRIX,
  type ApiEnvConfig,
} from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import {
  bulkMediaActionSchema,
  completeUploadSchema,
  initializeUploadSchema,
  listEventMediaQuerySchema,
  mediaAccessRequestSchema,
  updateMediaMetadataSchema,
} from '@spotmypic/validation';
import type { IQueueProvider } from '../../providers/queue.provider.js';
import {
  LocalStorageProvider,
  verifyLocalStorageToken,
  type IStorageProvider,
} from '../../providers/storage.provider.js';
import { requireActorTypes, requirePermissions } from '../../middleware/authorize.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { sendCreated, sendOk } from '../../utils/response.js';
import { MediaDeletionService } from './mediaDeletion.service.js';
import { MediaService } from './media.service.js';
import { StorageQuotaService } from './storageQuota.service.js';
import { UploadService } from './upload.service.js';
import { detectVideoBinaries } from './videoProcessor.service.js';
import type { MediaWorkerService } from './mediaWorker.service.js';
import { StudioModel } from '../../models/studio.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { MediaModel } from '../../models/media.model.js';
import mongoose from 'mongoose';

export function createMediaV1Router(deps: {
  env: ApiEnvConfig;
  storage: IStorageProvider;
  queue: IQueueProvider;
  worker?: MediaWorkerService;
  authenticate: RequestHandler;
}): Router {
  const router = Router();
  const uploadService = new UploadService(deps.env, deps.storage, deps.queue);
  const mediaService = new MediaService(deps.env, deps.storage);
  const deletionService = new MediaDeletionService(deps.storage);
  const quotaService = new StorageQuotaService();

  const binaryBodyParser = express.raw({
    type: '*/*',
    limit: '100mb',
  });

  // Compatibility matrix endpoint (authenticated studio users)
  router.get(
    '/media/formats',
    deps.authenticate,
    requireActorTypes('studio_user'),
    async (_req, res, next) => {
      try {
        const bins = await detectVideoBinaries(deps.env);
        sendOk(res, {
          formats: MEDIA_FORMAT_COMPATIBILITY_MATRIX,
          ffprobeAvailable: bins.ffprobeAvailable,
          ffmpegAvailable: bins.ffmpegAvailable,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Studio Storage Usage
  router.get(
    '/studio/usage/storage',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.STUDIO_READ),
    async (req, res, next) => {
      try {
        const usage = await quotaService.getStudioStorageUsage(req.actor!.studioId!, deps.storage);
        sendOk(res, usage);
      } catch (err) {
        next(err);
      }
    }
  );

  // Upload Session Endpoints
  router.post(
    '/uploads/initialize',
    deps.authenticate,
    requireActorTypes('studio_user'),
    validateBody(initializeUploadSchema),
    async (req, res, next) => {
      try {
        const data = await uploadService.initializeUpload(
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

  router.put(
    '/uploads/:uploadId/local-binary',
    deps.authenticate,
    requireActorTypes('studio_user'),
    binaryBodyParser,
    async (req, res, next) => {
      try {
        const token = String(req.query.token || '');
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const result = await uploadService.uploadLocalBinary(
          req.actor!,
          String(req.params.uploadId),
          token,
          rawBody
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/uploads/:uploadId/parts',
    deps.authenticate,
    requireActorTypes('studio_user'),
    async (req, res, next) => {
      try {
        const partNumber = Number(req.body?.partNumber ?? req.query.partNumber ?? 1);
        const result = await uploadService.createMultipartPartTarget(
          req.actor!,
          String(req.params.uploadId),
          partNumber
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/uploads/:uploadId/parts',
    deps.authenticate,
    requireActorTypes('studio_user'),
    binaryBodyParser,
    async (req, res, next) => {
      try {
        const token = String(req.query.token || '');
        const partNumber = Number(req.query.partNumber || 1);
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const result = await uploadService.uploadLocalMultipartPart(
          req.actor!,
          String(req.params.uploadId),
          partNumber,
          token,
          rawBody
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/uploads/:uploadId/complete',
    deps.authenticate,
    requireActorTypes('studio_user'),
    validateBody(completeUploadSchema),
    async (req, res, next) => {
      try {
        const completed = await uploadService.completeUpload(
          req.actor!,
          String(req.params.uploadId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        // Trigger background worker tick promptly without blocking the request
        if (deps.worker) {
          void deps.worker.tick().catch(() => {});
        }
        const { media } = await mediaService.getMediaItem(
          req.actor!,
          String(completed.media.eventId),
          String(completed.media._id)
        );
        const status = await uploadService.getUploadStatus(
          req.actor!,
          String(req.params.uploadId)
        );
        sendOk(res, { media, upload: status });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/uploads/:uploadId/abort',
    deps.authenticate,
    requireActorTypes('studio_user'),
    async (req, res, next) => {
      try {
        await uploadService.abortUpload(
          req.actor!,
          String(req.params.uploadId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, { aborted: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/uploads/:uploadId/status',
    deps.authenticate,
    requireActorTypes('studio_user'),
    async (req, res, next) => {
      try {
        const status = await uploadService.getUploadStatus(
          req.actor!,
          String(req.params.uploadId)
        );
        sendOk(res, status);
      } catch (err) {
        next(err);
      }
    }
  );

  // Event Media Management
  router.get(
    '/events/:eventId/media/summary',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_READ),
    async (req, res, next) => {
      try {
        const summary = await mediaService.getEventMediaSummary(
          req.actor!,
          String(req.params.eventId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, summary);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events/:eventId/media',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_READ),
    validateQuery(listEventMediaQuerySchema),
    async (req, res, next) => {
      try {
        const data = await mediaService.listEventMedia(
          req.actor!,
          String(req.params.eventId),
          req.query as never,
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
    '/events/:eventId/media/bulk',
    deps.authenticate,
    requireActorTypes('studio_user'),
    validateBody(bulkMediaActionSchema),
    async (req, res, next) => {
      try {
        const result = await mediaService.bulkAction(
          req.actor!,
          String(req.params.eventId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        if (req.body.action === 'retry_processing' && deps.worker) {
          void deps.worker.tick().catch(() => {});
        }
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/events/:eventId/media/:mediaId',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_READ),
    async (req, res, next) => {
      try {
        const result = await mediaService.getMediaItem(
          req.actor!,
          String(req.params.eventId),
          String(req.params.mediaId)
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/events/:eventId/media/:mediaId',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_READ),
    validateBody(updateMediaMetadataSchema),
    async (req, res, next) => {
      try {
        const result = await mediaService.updateMediaItem(
          req.actor!,
          String(req.params.eventId),
          String(req.params.mediaId),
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
    '/events/:eventId/media/:mediaId/retry-processing',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_READ),
    async (req, res, next) => {
      try {
        const result = await mediaService.retryProcessing(
          req.actor!,
          String(req.params.eventId),
          String(req.params.mediaId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        if (deps.worker) {
          void deps.worker.tick().catch(() => {});
        }
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/events/:eventId/media/:mediaId/unpublish',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_UNPUBLISH),
    async (req, res, next) => {
      try {
        const result = await mediaService.unpublishMediaItem(
          req.actor!,
          String(req.params.eventId),
          String(req.params.mediaId),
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
    '/events/:eventId/media/:mediaId',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_DELETE_COPY),
    async (req, res, next) => {
      try {
        const result = await deletionService.deletePlatformMediaCopy(
          req.actor!,
          String(req.params.eventId),
          String(req.params.mediaId),
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Private Media Access Token Issuer
  router.post(
    '/media/:mediaId/access',
    deps.authenticate,
    requireActorTypes('studio_user'),
    requirePermissions(STUDIO_PERMISSIONS.MEDIA_READ),
    validateBody(mediaAccessRequestSchema),
    async (req, res, next) => {
      try {
        const grant = await mediaService.requestMediaAccess(
          req.actor!,
          String(req.params.mediaId),
          req.body,
          res.locals.requestId as string | undefined,
          req.ip
        );
        sendOk(res, grant);
      } catch (err) {
        next(err);
      }
    }
  );

  // Local Signed Streaming Endpoint (supports HTTP Range for video seeking, never exposes root directory)
  router.get('/media/:mediaId/local-stream', async (req, res, next) => {
    try {
      if (!(deps.storage instanceof LocalStorageProvider)) {
        throw new NotFoundError('Local streaming disabled', 'LOCAL_STREAM_DISABLED');
      }
      const token = String(req.query.token || '');
      let payload;
      try {
        payload = verifyLocalStorageToken(token, deps.env.JWT_ACCESS_SECRET);
      } catch {
        throw new ForbiddenError('Invalid or expired media access token', 'MEDIA_TOKEN_INVALID');
      }
      if (payload.action !== 'stream' || payload.mediaId !== String(req.params.mediaId)) {
        throw new ForbiddenError('Media token scope mismatch', 'MEDIA_TOKEN_SCOPE_MISMATCH');
      }

      if (!mongoose.isValidObjectId(payload.mediaId)) {
        throw new NotFoundError('Media file not found', 'MEDIA_OBJECT_NOT_FOUND');
      }

      const [studioDoc, mediaDoc, memberDoc] = await Promise.all([
        StudioModel.findById(payload.studioId).select('status').lean(),
        MediaModel.findOne({
          _id: payload.mediaId,
          studioId: payload.studioId,
          deletedAt: mongoose.trusted({ $exists: false }),
        })
          .select('expiresAt')
          .lean(),
        payload.userId
          ? StudioMembershipModel.findOne({
              studioId: payload.studioId,
              userId: payload.userId,
            })
              .select('status')
              .lean()
          : null,
      ]);

      if (!studioDoc || studioDoc.status !== 'active') {
        throw new ForbiddenError('Studio is suspended or inactive', 'STUDIO_SUSPENDED');
      }
      if (payload.userId && (!memberDoc || memberDoc.status !== 'active')) {
        throw new ForbiddenError('Active studio membership required', 'MEMBERSHIP_INACTIVE');
      }
      if (!mediaDoc || mediaDoc.expiresAt <= new Date()) {
        throw new NotFoundError('Media file is unavailable or expired', 'MEDIA_OBJECT_NOT_FOUND');
      }

      const head = await deps.storage.headObject(payload.key);
      if (!head.exists || head.sizeBytes === undefined) {
        throw new NotFoundError('Media file not found', 'MEDIA_OBJECT_NOT_FOUND');
      }

      const totalSize = head.sizeBytes;
      const mimeType = payload.contentType || 'application/octet-stream';
      const safeName = (payload.filename || 'media').replace(/["\r\n]/g, '_');

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        `${payload.disposition ?? 'inline'}; filename="${safeName}"`
      );

      const rangeHeader = req.header('range');
      if (rangeHeader && rangeHeader.startsWith('bytes=')) {
        const [rawStart, rawEnd] = rangeHeader.replace('bytes=', '').split('-');
        const start = rawStart ? Number(rawStart) : 0;
        const end = rawEnd ? Math.min(totalSize - 1, Number(rawEnd)) : totalSize - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalSize) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
          return;
        }
        const chunkLen = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(chunkLen));
        const stream = await deps.storage.getObjectStream(payload.key, { start, end });
        stream.pipe(res);
        return;
      }

      res.status(200);
      res.setHeader('Content-Length', String(totalSize));
      const stream = await deps.storage.getObjectStream(payload.key);
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
