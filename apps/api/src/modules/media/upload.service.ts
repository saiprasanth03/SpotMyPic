import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type {
  AuthenticatedActor,
  UploadSessionInitResult,
  UploadSessionStatusSummary,
} from '@spotmypic/shared-types';
import type { CompleteUploadInput, InitializeUploadInput } from '@spotmypic/validation';
import type { IQueueProvider } from '../../providers/queue.provider.js';
import {
  LocalStorageProvider,
  verifyLocalStorageToken,
  type IStorageProvider,
} from '../../providers/storage.provider.js';
import { MediaModel } from '../../models/media.model.js';
import { MediaVariantModel } from '../../models/mediaVariant.model.js';
import { ProcessingJobModel } from '../../models/processingJob.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { StudioDeviceModel } from '../../models/studioDevice.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { SubEventModel } from '../../models/subEvent.model.js';
import { UploadSessionModel } from '../../models/uploadSession.model.js';
import { recordAudit } from '../../utils/audit.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { EventAccessPolicyService } from '../events/eventAccess.service.js';
import {
  extractLowerExtension,
  inspectMediaSignature,
  isDeclaredExtensionAllowedForType,
  sanitizeOriginalFilename,
} from './mediaValidation.service.js';
import { StorageQuotaService } from './storageQuota.service.js';

export class UploadService {
  private readonly env: ApiEnvConfig;
  private readonly storage: IStorageProvider;
  private readonly queue: IQueueProvider;
  private readonly accessPolicy = new EventAccessPolicyService();
  private readonly quotaService = new StorageQuotaService();

  constructor(env: ApiEnvConfig, storage: IStorageProvider, queue: IQueueProvider) {
    this.env = env;
    this.storage = storage;
    this.queue = queue;
  }

  private assertMediaPermissionForType(mediaType: 'photo' | 'video'): string {
    return mediaType === 'photo'
      ? STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO
      : STUDIO_PERMISSIONS.MEDIA_UPLOAD_VIDEO;
  }

  private async assertDeviceActiveIfScoped(
    studioId: string,
    userId: string,
    deviceId?: string
  ): Promise<void> {
    if (!deviceId) return;
    const device = await StudioDeviceModel.findOne({
      studioId,
      userId,
      deviceId,
    }).lean();
    if (!device || device.status === 'revoked') {
      throw new ForbiddenError('Desktop device authorization has been revoked', 'DEVICE_REVOKED');
    }
    if (device.status === 'suspended') {
      throw new ForbiddenError('Desktop device is suspended', 'DEVICE_SUSPENDED');
    }
  }

  async initializeUpload(
    actor: AuthenticatedActor,
    input: InitializeUploadInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<UploadSessionInitResult> {
    const studioId = actor.studioId;
    if (!studioId) {
      throw new ForbiddenError('Studio context required', 'STUDIO_CONTEXT_REQUIRED');
    }

    const effectiveDeviceId = actor.deviceId ?? input.deviceId;
    if (actor.deviceId && input.deviceId && actor.deviceId !== input.deviceId) {
      throw new ForbiddenError('Device token mismatch', 'DEVICE_MISMATCH');
    }
    await this.assertDeviceActiveIfScoped(studioId, actor.id, effectiveDeviceId);

    const requiredPermission = this.assertMediaPermissionForType(input.mediaType);
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      input.eventId,
      requiredPermission,
      {
        subEventId: input.subEventId,
        requestId,
        ipAddress,
        auditAction: 'media.upload.initialize',
      }
    );

    if (['archived', 'cancelled', 'expired'].includes(event.status)) {
      throw new ConflictError(
        `Cannot upload media to an event with status "${event.status}"`,
        'EVENT_UPLOAD_LOCKED'
      );
    }

    if (input.subEventId) {
      if (!mongoose.isValidObjectId(input.subEventId)) {
        throw new NotFoundError('Sub-event not found', 'SUBEVENT_NOT_FOUND');
      }
      const sub = await SubEventModel.findOne({
        _id: input.subEventId,
        studioId,
        eventId: event._id,
      }).lean();
      if (!sub) {
        throw new NotFoundError('Sub-event does not belong to this event', 'SUBEVENT_NOT_FOUND');
      }
    }

    const sanitizedName = sanitizeOriginalFilename(input.originalFilename);
    if (!isDeclaredExtensionAllowedForType(sanitizedName, input.mediaType)) {
      throw new ValidationError(
        `File "${sanitizedName}" has an unsupported extension for media type "${input.mediaType}".`
      );
    }

    const maxAllowedBytes =
      input.mediaType === 'photo' ? this.env.MEDIA_MAX_IMAGE_BYTES : this.env.MEDIA_MAX_VIDEO_BYTES;
    if (input.declaredSizeBytes > maxAllowedBytes) {
      throw new ValidationError(
        `File size (${input.declaredSizeBytes} bytes) exceeds maximum allowed for ${input.mediaType} (${maxAllowedBytes} bytes).`
      );
    }

    // Idempotent initialization check scoped to studio + idempotencyKey
    const existingSess = await UploadSessionModel.findOne({
      studioId,
      idempotencyKey: input.idempotencyKey,
    });
    if (existingSess && ['initialized', 'uploading'].includes(existingSess.status)) {
      if (String(existingSess.authorizedUserId) !== actor.id) {
        throw new ForbiddenError('Idempotency key belongs to another user session');
      }
      const target = await this.storage.createUploadSessionUrl({
        key: existingSess.storageObjectKey,
        uploadId: String(existingSess._id),
        studioId,
        userId: actor.id,
        contentType: existingSess.declaredMimeType,
        contentLength: existingSess.expectedSizeBytes,
        expiresInSeconds: this.env.MEDIA_UPLOAD_SESSION_TTL_SECONDS,
      });
      return {
        uploadId: String(existingSess._id),
        mediaId: String(existingSess.mediaId),
        studioId,
        eventId: String(existingSess.eventId),
        targetVariantType: existingSess.targetVariantType,
        storageProvider: existingSess.storageProvider,
        objectKey: existingSess.storageObjectKey,
        method: target.method,
        uploadUrl: target.uploadUrl,
        multipart: existingSess.multipart,
        multipartUploadId: existingSess.multipartUploadId,
        partSizeBytes: 5 * 1024 * 1024,
        requiredHeaders: target.headers,
        reservedBytes: existingSess.reservedStorageBytes,
        expiresAt: existingSess.expiresAt.toISOString(),
        duplicateDetected: false,
        idempotentReplay: true,
      };
    }

    const membership = await StudioMembershipModel.findOne({
      studioId,
      userId: actor.id,
      status: 'active',
    }).lean();
    if (!membership) {
      throw new ForbiddenError('Active studio membership required', 'MEMBERSHIP_INACTIVE');
    }

    // Optional duplicate detection scoped strictly to (studioId, eventId)
    let duplicateOfMediaId: mongoose.Types.ObjectId | undefined;
    if (input.expectedSha256) {
      const dupMedia = await MediaModel.findOne({
        studioId,
        eventId: event._id,
        sha256Checksum: input.expectedSha256,
        deletedAt: mongoose.trusted({ $exists: false }),
        uploadStatus: 'uploaded',
      })
        .select('_id')
        .lean();
      if (dupMedia) {
        duplicateOfMediaId = dupMedia._id;
      }
    }

    // Preview-first or secondary variant attachment validation
    let mediaDoc = null;
    if (input.mediaId) {
      if (!mongoose.isValidObjectId(input.mediaId)) {
        throw new NotFoundError('Target media record not found', 'MEDIA_NOT_FOUND');
      }
      mediaDoc = await MediaModel.findOne({
        _id: input.mediaId,
        studioId,
        eventId: event._id,
        deletedAt: mongoose.trusted({ $exists: false }),
      });
      if (!mediaDoc) {
        throw new NotFoundError('Target media record not found in this event', 'MEDIA_NOT_FOUND');
      }
      // Prevent unauthorized attachment to another uploader's logical record unless actor can modify media/event
      const isSameUploader = String(mediaDoc.uploadedByUserId) === actor.id;
      const canModifyAny = actor.permissions.includes(STUDIO_PERMISSIONS.EVENTS_UPDATE);
      if (!isSameUploader && !canModifyAny) {
        throw new ForbiddenError(
          'Cannot attach variant to a media record created by another user',
          'MEDIA_VARIANT_FORBIDDEN'
        );
      }
      if (mediaDoc.mediaType !== input.mediaType) {
        throw new ValidationError('Variant mediaType must match parent media record');
      }
      const existingReadyVariant = await MediaVariantModel.exists({
        studioId,
        mediaId: mediaDoc._id,
        variantType: input.targetVariantType,
        status: 'ready',
      });
      if (existingReadyVariant) {
        throw new ConflictError(
          `Variant "${input.targetVariantType}" is already attached to this media record`,
          'VARIANT_ALREADY_EXISTS'
        );
      }
    }

    const reserveBytes = this.quotaService.calculateReservationBytes(
      input.declaredSizeBytes,
      input.mediaType
    );
    const provisionalMediaId = mediaDoc ? String(mediaDoc._id) : new mongoose.Types.ObjectId().toString();
    const reserveIdempotency = `res-${studioId}-${input.idempotencyKey}`;

    await this.quotaService.reserveUploadBytes({
      studioId,
      eventId: String(event._id),
      mediaId: provisionalMediaId,
      reserveBytes,
      idempotencyReference: reserveIdempotency,
    });

    const retention = {
      sourceCopyDays: event.retentionConfig?.originalPhotoDays ?? 7,
      previewDays: event.retentionConfig?.compressedPhotoDays ?? 15,
      thumbnailDays: event.retentionConfig?.compressedPhotoDays ?? 15,
      videoDays: event.retentionConfig?.videoDays ?? 7,
    };
    const maxVariantDays = Math.max(retention.previewDays, retention.sourceCopyDays, retention.videoDays);
    const expiresAt = new Date(Date.now() + maxVariantDays * 86400_000);
    const sessionExpiresAt = new Date(Date.now() + this.env.MEDIA_UPLOAD_SESSION_TTL_SECONDS * 1000);

    try {
      if (!mediaDoc) {
        mediaDoc = await MediaModel.create({
          _id: new mongoose.Types.ObjectId(provisionalMediaId),
          studioId,
          eventId: event._id,
          subEventId: input.subEventId ? new mongoose.Types.ObjectId(input.subEventId) : null,
          uploadedByMembershipId: membership._id,
          uploadedByUserId: actor.id,
          deviceId: effectiveDeviceId,
          uploadSource: input.uploadSource,
          mediaType: input.mediaType,
          originalFilename: sanitizedName,
          detectedMimeType: input.declaredMimeType,
          fileExtension: extractLowerExtension(sanitizedName) || '.bin',
          fileSizeBytes: input.declaredSizeBytes,
          sha256Checksum: input.expectedSha256,
          capturedAt: input.capturedAt,
          uploadStatus: 'pending',
          processingStatus: 'pending',
          publicationStatus: 'private',
          aiStatus: 'not_requested',
          duplicateOfMediaId,
          retentionSnapshot: retention,
          expiresAt,
        });
      }

      const category = input.targetVariantType === 'optimized_preview' ? 'preview' : 'source';
      const objectKey = this.storage.buildObjectKey({
        studioId,
        eventId: String(event._id),
        mediaId: String(mediaDoc._id),
        category,
        extension:
          category === 'preview' ? '.jpg' : extractLowerExtension(sanitizedName) || '.bin',
      });

      let multipartUploadId: string | undefined;
      if (input.multipart) {
        const mp = await this.storage.initiateMultipartUpload({
          key: objectKey,
          contentType: input.declaredMimeType,
        });
        multipartUploadId = mp.multipartUploadId;
      }

      const uploadId = new mongoose.Types.ObjectId();
      const target = await this.storage.createUploadSessionUrl({
        key: objectKey,
        uploadId: String(uploadId),
        studioId,
        userId: actor.id,
        contentType: input.declaredMimeType,
        contentLength: input.declaredSizeBytes,
        expiresInSeconds: this.env.MEDIA_UPLOAD_SESSION_TTL_SECONDS,
      });

      const session = await UploadSessionModel.create({
        _id: uploadId,
        studioId,
        eventId: event._id,
        subEventId: input.subEventId ? new mongoose.Types.ObjectId(input.subEventId) : null,
        mediaId: mediaDoc._id,
        authorizedUserId: actor.id,
        authorizedMembershipId: membership._id,
        deviceId: effectiveDeviceId,
        uploadSource: input.uploadSource,
        targetVariantType: input.targetVariantType,
        storageProvider: this.storage.name,
        storageObjectKey: objectKey,
        originalFilename: sanitizedName,
        declaredMimeType: input.declaredMimeType,
        expectedSizeBytes: input.declaredSizeBytes,
        reservedStorageBytes: reserveBytes,
        expectedSha256: input.expectedSha256,
        multipart: Boolean(input.multipart),
        multipartUploadId,
        idempotencyKey: input.idempotencyKey,
        status: 'initialized',
        expiresAt: sessionExpiresAt,
      });

      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'media.upload.initialize',
        resourceType: 'upload_session',
        resourceId: String(session._id),
        outcome: 'success',
        requestId,
        ipAddress,
        metadata: {
          eventId: String(event._id),
          mediaId: String(mediaDoc._id),
          mediaType: input.mediaType,
          targetVariantType: input.targetVariantType,
          duplicateDetected: Boolean(duplicateOfMediaId),
        },
      });

      return {
        uploadId: String(session._id),
        mediaId: String(mediaDoc._id),
        studioId,
        eventId: String(event._id),
        targetVariantType: session.targetVariantType,
        storageProvider: session.storageProvider,
        objectKey: session.storageObjectKey,
        method: target.method,
        uploadUrl: target.uploadUrl,
        multipart: session.multipart,
        multipartUploadId,
        partSizeBytes: 5 * 1024 * 1024,
        requiredHeaders: target.headers,
        reservedBytes: session.reservedStorageBytes,
        expiresAt: session.expiresAt.toISOString(),
        duplicateDetected: Boolean(duplicateOfMediaId),
        existingMediaId: duplicateOfMediaId ? String(duplicateOfMediaId) : undefined,
        idempotentReplay: false,
      };
    } catch (err) {
      await this.quotaService.releaseReservation({
        studioId,
        eventId: String(event._id),
        mediaId: provisionalMediaId,
        bytes: reserveBytes,
        idempotencyReference: `rollback-${reserveIdempotency}`,
      });
      throw err;
    }
  }

  async uploadLocalBinary(
    actor: AuthenticatedActor,
    uploadId: string,
    token: string,
    rawBody: Buffer
  ): Promise<{ sizeBytes: number; sha256: string }> {
    if (!(this.storage instanceof LocalStorageProvider)) {
      throw new AppError(400, 'LOCAL_UPLOAD_NOT_ENABLED', 'Local upload endpoint requires local storage.');
    }

    let payload;
    try {
      payload = verifyLocalStorageToken(token, this.env.JWT_ACCESS_SECRET);
    } catch {
      throw new ForbiddenError('Invalid or expired upload token', 'UPLOAD_TOKEN_INVALID');
    }

    if (
      payload.action !== 'upload' ||
      payload.uploadId !== uploadId ||
      payload.studioId !== actor.studioId
    ) {
      throw new ForbiddenError('Upload token scope mismatch', 'UPLOAD_TOKEN_SCOPE_MISMATCH');
    }

    const session = await UploadSessionModel.findOne({
      _id: uploadId,
      studioId: actor.studioId,
    });
    if (!session) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    if (String(session.authorizedUserId) !== actor.id) {
      throw new ForbiddenError('Cannot upload to another user session', 'UPLOAD_SESSION_FORBIDDEN');
    }
    await this.assertDeviceActiveIfScoped(
      String(session.studioId),
      actor.id,
      actor.deviceId ?? session.deviceId
    );
    if (['aborted', 'failed', 'expired', 'completed'].includes(session.status)) {
      throw new ConflictError(`Upload session is "${session.status}"`, 'UPLOAD_SESSION_CLOSED');
    }
    if (session.expiresAt <= new Date()) {
      session.status = 'expired';
      await session.save();
      await this.quotaService.releaseReservation({
        studioId: String(session.studioId),
        eventId: String(session.eventId),
        mediaId: String(session.mediaId),
        bytes: session.reservedStorageBytes,
        idempotencyReference: `expire-${String(session._id)}`,
      });
      throw new AppError(410, 'UPLOAD_SESSION_EXPIRED', 'Upload session has expired');
    }

    session.status = 'uploading';
    await session.save();

    const stored = await this.storage.putObject(session.storageObjectKey, rawBody, {
      contentType: session.declaredMimeType,
    });
    return { sizeBytes: stored.sizeBytes, sha256: stored.sha256 };
  }

  async createMultipartPartTarget(
    actor: AuthenticatedActor,
    uploadId: string,
    partNumber: number
  ): Promise<{ method: 'PUT'; uploadUrl: string }> {
    const session = await UploadSessionModel.findOne({
      _id: uploadId,
      studioId: actor.studioId,
    });
    if (!session || !session.multipart || !session.multipartUploadId) {
      throw new NotFoundError('Multipart upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    if (String(session.authorizedUserId) !== actor.id) {
      throw new ForbiddenError('Cannot upload parts to another user session');
    }
    return this.storage.createMultipartPartUploadUrl({
      key: session.storageObjectKey,
      uploadId: String(session._id),
      studioId: String(session.studioId),
      userId: actor.id,
      multipartUploadId: session.multipartUploadId,
      partNumber,
      expiresInSeconds: this.env.MEDIA_UPLOAD_SESSION_TTL_SECONDS,
    });
  }

  async uploadLocalMultipartPart(
    actor: AuthenticatedActor,
    uploadId: string,
    partNumber: number,
    token: string,
    rawBody: Buffer
  ): Promise<{ partNumber: number; etag: string; sizeBytes: number }> {
    if (!(this.storage instanceof LocalStorageProvider)) {
      throw new AppError(400, 'LOCAL_UPLOAD_NOT_ENABLED', 'Local upload endpoint requires local storage.');
    }
    let payload;
    try {
      payload = verifyLocalStorageToken(token, this.env.JWT_ACCESS_SECRET);
    } catch {
      throw new ForbiddenError('Invalid or expired part token', 'UPLOAD_TOKEN_INVALID');
    }
    if (
      payload.action !== 'part' ||
      payload.uploadId !== uploadId ||
      payload.partNumber !== partNumber ||
      payload.studioId !== actor.studioId
    ) {
      throw new ForbiddenError('Part token scope mismatch');
    }

    const session = await UploadSessionModel.findOne({ _id: uploadId, studioId: actor.studioId });
    if (!session || !session.multipartUploadId || String(session.authorizedUserId) !== actor.id) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    await this.assertDeviceActiveIfScoped(
      String(session.studioId),
      actor.id,
      actor.deviceId ?? session.deviceId
    );
    const res = await this.storage.writeMultipartPart(session.multipartUploadId, partNumber, rawBody);
    session.status = 'uploading';
    session.uploadedParts = [
      ...session.uploadedParts.filter((p) => p.partNumber !== partNumber),
      { partNumber, etag: res.etag, sizeBytes: res.sizeBytes },
    ];
    await session.save();
    return { partNumber, etag: res.etag, sizeBytes: res.sizeBytes };
  }

  async completeUpload(
    actor: AuthenticatedActor,
    uploadId: string,
    input: CompleteUploadInput,
    requestId?: string,
    ipAddress?: string
  ) {
    if (!mongoose.isValidObjectId(uploadId)) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    const session = await UploadSessionModel.findOne({
      _id: uploadId,
      studioId: actor.studioId,
    });
    if (!session) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }

    if (String(session.authorizedUserId) !== actor.id) {
      throw new ForbiddenError(
        'Cannot complete another user upload session',
        'UPLOAD_SESSION_FORBIDDEN'
      );
    }

    // Revalidate studio status, device status, membership, and event access ON completion
    const studio = await StudioModel.findById(session.studioId).lean();
    if (!studio || studio.status !== 'active') {
      throw new ForbiddenError('Studio was suspended while upload was in progress', 'STUDIO_SUSPENDED');
    }

    const effectiveDeviceId = actor.deviceId ?? session.deviceId;
    if (effectiveDeviceId) {
      try {
        await this.assertDeviceActiveIfScoped(String(session.studioId), actor.id, effectiveDeviceId);
      } catch (err) {
        if (session.status !== 'completed' && session.status !== 'aborted') {
          await this.storage.deleteObject(session.storageObjectKey).catch(() => {});
          session.status = 'aborted';
          await session.save();
          await this.quotaService.releaseReservation({
            studioId: String(session.studioId),
            eventId: String(session.eventId),
            mediaId: String(session.mediaId),
            bytes: session.reservedStorageBytes,
            idempotencyReference: `devrev-${String(session._id)}`,
          });
        }
        throw err;
      }
    }

    const media = await MediaModel.findOne({
      _id: session.mediaId,
      studioId: session.studioId,
      deletedAt: mongoose.trusted({ $exists: false }),
    });
    if (!media) {
      throw new NotFoundError('Associated media record no longer exists', 'MEDIA_NOT_FOUND');
    }

    const requiredPermission = this.assertMediaPermissionForType(media.mediaType);
    await this.accessPolicy.assertCanAccessEvent(actor, String(session.eventId), requiredPermission, {
      subEventId: session.subEventId ? String(session.subEventId) : undefined,
      requestId,
      ipAddress,
      auditAction: 'media.upload.complete',
    });

    // Idempotent completion: if already completed, return current state without creating duplicate jobs!
    if (session.status === 'completed') {
      const variants = await MediaVariantModel.find({
        studioId: session.studioId,
        mediaId: media._id,
      }).lean();
      return { media, variants, session };
    }

    if (['aborted', 'failed'].includes(session.status)) {
      throw new ConflictError(`Cannot complete "${session.status}" upload session`, 'UPLOAD_SESSION_CLOSED');
    }
    if (session.status === 'expired' || session.expiresAt <= new Date()) {
      session.status = 'expired';
      await session.save();
      await this.quotaService.releaseReservation({
        studioId: String(session.studioId),
        eventId: String(session.eventId),
        mediaId: String(session.mediaId),
        bytes: session.reservedStorageBytes,
        idempotencyReference: `expire-${String(session._id)}`,
      });
      throw new AppError(410, 'UPLOAD_SESSION_EXPIRED', 'Upload session has expired');
    }

    if (session.multipart && session.multipartUploadId) {
      const partsToCommit =
        input.parts && input.parts.length > 0
          ? input.parts
          : session.uploadedParts.map((p) => ({ partNumber: p.partNumber, etag: p.etag }));
      await this.storage.completeMultipartUpload({
        key: session.storageObjectKey,
        multipartUploadId: session.multipartUploadId,
        parts: partsToCommit,
      });
    }

    // Verify ACTUAL stored object size & bytes rather than trusting client declarations
    const head = await this.storage.headObject(session.storageObjectKey);
    if (!head.exists || !head.sizeBytes || head.sizeBytes <= 0) {
      session.status = 'failed';
      await session.save();
      await this.quotaService.releaseReservation({
        studioId: String(session.studioId),
        eventId: String(session.eventId),
        mediaId: String(session.mediaId),
        bytes: session.reservedStorageBytes,
        idempotencyReference: `fail-${String(session._id)}`,
      });
      throw new ValidationError('Uploaded object missing or empty in storage');
    }

    const maxAllowedBytes =
      media.mediaType === 'photo' ? this.env.MEDIA_MAX_IMAGE_BYTES : this.env.MEDIA_MAX_VIDEO_BYTES;
    if (head.sizeBytes > maxAllowedBytes) {
      await this.storage.deleteObject(session.storageObjectKey).catch(() => {});
      session.status = 'failed';
      await session.save();
      await this.quotaService.releaseReservation({
        studioId: String(session.studioId),
        eventId: String(session.eventId),
        mediaId: String(session.mediaId),
        bytes: session.reservedStorageBytes,
        idempotencyReference: `oversize-${String(session._id)}`,
      });
      throw new ValidationError('Actual stored object size exceeds maximum allowed limit.');
    }

    // Inspect signature & compute authoritative SHA-256 directly from stored object
    const objBuffer = await this.storage.getObjectBuffer(session.storageObjectKey);
    const sig = inspectMediaSignature(objBuffer.subarray(0, 64), session.originalFilename);
    if (!sig.valid || !sig.detectedMimeType || sig.mediaType !== media.mediaType) {
      await this.storage.deleteObject(session.storageObjectKey).catch(() => {});
      session.status = 'failed';
      await session.save();
      media.uploadStatus = 'failed';
      media.processingStatus = 'unsupported';
      media.processingErrorCode = sig.errorCode || 'MIME_SIGNATURE_MISMATCH';
      media.processingErrorMessage =
        sig.errorMessage || 'File contents do not match declared photo/video type.';
      await media.save();
      await this.quotaService.releaseReservation({
        studioId: String(session.studioId),
        eventId: String(session.eventId),
        mediaId: String(session.mediaId),
        bytes: session.reservedStorageBytes,
        idempotencyReference: `sigfail-${String(session._id)}`,
      });
      throw new ValidationError(media.processingErrorMessage, { code: media.processingErrorCode });
    }

    const actualSha256 = crypto.createHash('sha256').update(objBuffer).digest('hex');
    if (session.expectedSha256 && session.expectedSha256 !== actualSha256) {
      await this.storage.deleteObject(session.storageObjectKey).catch(() => {});
      session.status = 'failed';
      await session.save();
      await this.quotaService.releaseReservation({
        studioId: String(session.studioId),
        eventId: String(session.eventId),
        mediaId: String(session.mediaId),
        bytes: session.reservedStorageBytes,
        idempotencyReference: `hashfail-${String(session._id)}`,
      });
      throw new ValidationError('Uploaded checksum does not match expectedSha256.');
    }

    // Event-scoped duplicate detection on final verified SHA-256
    const existingDup = await MediaModel.findOne({
      studioId: session.studioId,
      eventId: session.eventId,
      _id: mongoose.trusted({ $ne: media._id }),
      sha256Checksum: actualSha256,
      uploadStatus: 'uploaded',
      deletedAt: mongoose.trusted({ $exists: false }),
    })
      .select('_id')
      .lean();

    const variantDays =
      session.targetVariantType === 'optimized_preview'
        ? media.retentionSnapshot.previewDays
        : media.mediaType === 'video'
          ? media.retentionSnapshot.videoDays
          : media.retentionSnapshot.sourceCopyDays;
    const variantExpiresAt = new Date(Date.now() + variantDays * 86400_000);

    await MediaVariantModel.create({
      studioId: session.studioId,
      eventId: session.eventId,
      mediaId: media._id,
      variantType: session.targetVariantType,
      storageProvider: session.storageProvider,
      storageObjectKey: session.storageObjectKey,
      mimeType: sig.detectedMimeType,
      fileSizeBytes: head.sizeBytes,
      checksumSha256: actualSha256,
      status: 'ready',
      expiresAt: variantExpiresAt,
    });

    session.status = 'completed';
    session.completedAt = new Date();
    await session.save();

    media.detectedMimeType = sig.detectedMimeType;
    media.fileExtension = sig.extension;
    if (session.targetVariantType === 'source_copy') {
      media.fileSizeBytes = head.sizeBytes;
      media.sha256Checksum = actualSha256;
    } else if (!media.sha256Checksum) {
      media.sha256Checksum = actualSha256;
    }
    media.uploadedAt = new Date();
    media.uploadStatus = 'uploaded';
    if (existingDup) media.duplicateOfMediaId = existingDup._id;
    await media.save();

    const bucketField =
      session.targetVariantType === 'optimized_preview'
        ? 'previewBytes'
        : media.mediaType === 'video'
          ? 'videoBytes'
          : 'sourceCopyBytes';

    await this.quotaService.settleUploadBytes({
      studioId: String(session.studioId),
      eventId: String(session.eventId),
      mediaId: String(media._id),
      reservedBytesToRelease: session.reservedStorageBytes,
      actualBytesAdded: head.sizeBytes,
      bucketField,
      idempotencyReference: `settle-${String(session._id)}`,
    });

    // Enqueue idempotent background processing job
    const jobType = media.mediaType === 'video' ? 'process_video' : 'process_image';
    const jobKey = `job-${String(media._id)}-${session.targetVariantType}`;
    try {
      const job = await ProcessingJobModel.create({
        studioId: session.studioId,
        eventId: session.eventId,
        mediaId: media._id,
        jobType,
        idempotencyKey: jobKey,
        status: 'queued',
        maxAttempts: 3,
      });
      await this.queue.enqueue('media-processing', {
        jobId: String(job._id),
        mediaId: String(media._id),
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code !== 11000) throw err;
    }

    await recordAudit({
      studioId: String(session.studioId),
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'media.upload.complete',
      resourceType: 'media',
      resourceId: String(media._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: {
        uploadId: String(session._id),
        actualSizeBytes: head.sizeBytes,
        detectedMimeType: sig.detectedMimeType,
        duplicateOfMediaId: existingDup ? String(existingDup._id) : undefined,
      },
    });

    const variants = await MediaVariantModel.find({
      studioId: session.studioId,
      mediaId: media._id,
    }).lean();
    return { media, variants, session };
  }

  async abortUpload(
    actor: AuthenticatedActor,
    uploadId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<void> {
    if (!mongoose.isValidObjectId(uploadId)) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    const session = await UploadSessionModel.findOne({ _id: uploadId, studioId: actor.studioId });
    if (!session) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    if (String(session.authorizedUserId) !== actor.id) {
      throw new ForbiddenError('Cannot abort another user upload session');
    }

    if (session.status === 'aborted' || session.status === 'completed') return;

    if (session.multipart && session.multipartUploadId) {
      await this.storage
        .abortMultipartUpload({
          key: session.storageObjectKey,
          multipartUploadId: session.multipartUploadId,
        })
        .catch(() => {});
    }
    await this.storage.deleteObject(session.storageObjectKey).catch(() => {});

    session.status = 'aborted';
    await session.save();

    await MediaModel.updateOne(
      { _id: session.mediaId, studioId: session.studioId, uploadStatus: 'pending' },
      { $set: { uploadStatus: 'cancelled' } }
    );

    await this.quotaService.releaseReservation({
      studioId: String(session.studioId),
      eventId: String(session.eventId),
      mediaId: String(session.mediaId),
      bytes: session.reservedStorageBytes,
      idempotencyReference: `abort-${String(session._id)}`,
    });

    await recordAudit({
      studioId: String(session.studioId),
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'media.upload.abort',
      resourceType: 'upload_session',
      resourceId: String(session._id),
      outcome: 'success',
      requestId,
      ipAddress,
    });
  }

  async getUploadStatus(
    actor: AuthenticatedActor,
    uploadId: string
  ): Promise<UploadSessionStatusSummary> {
    if (!mongoose.isValidObjectId(uploadId)) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    const session = await UploadSessionModel.findOne({
      _id: uploadId,
      studioId: actor.studioId,
    }).lean();
    if (!session) {
      throw new NotFoundError('Upload session not found', 'UPLOAD_SESSION_NOT_FOUND');
    }
    return {
      uploadId: String(session._id),
      mediaId: String(session.mediaId),
      eventId: String(session.eventId),
      targetVariantType: session.targetVariantType,
      status: session.status,
      expectedSizeBytes: session.expectedSizeBytes,
      reservedBytes: session.reservedStorageBytes,
      multipart: session.multipart,
      uploadedPartsCount: session.uploadedParts?.length ?? 0,
      expiresAt: session.expiresAt.toISOString(),
      completedAt: session.completedAt?.toISOString(),
    };
  }
}
