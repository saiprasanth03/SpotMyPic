import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import {
  STUDIO_PERMISSIONS,
  STUDIO_WIDE_EVENT_ROLE_SLUGS,
  SYSTEM_ROLE_DEFINITIONS,
} from '@spotmypic/permissions';
import type {
  AdminDeviceSummary,
  AuthenticatedActor,
  DesktopInstallerArtifactDto,
  DesktopReleaseManifestDto,
  DeviceAuthorizedEventDto,
  DevicePairResponseData,
  DeviceRecentUploadMetadata,
  DeviceStudioChoice,
  StudioDeviceSummary,
} from '@spotmypic/shared-types';
import type {
  DeviceHeartbeatInput,
  DeviceLogoutInput,
  DevicePairInput,
  DeviceRefreshInput,
  DeviceRegisterInput,
  ListDevicesQuery,
  UpdateDeviceInput,
} from '@spotmypic/validation';
import type { IStorageProvider } from '../../providers/storage.provider.js';
import { EventModel } from '../../models/event.model.js';
import { MediaModel } from '../../models/media.model.js';
import { RefreshTokenFamilyModel } from '../../models/refreshTokenFamily.model.js';
import { RoleModel } from '../../models/role.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { StudioDeviceModel, type StudioDeviceDocument } from '../../models/studioDevice.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import { UploadSessionModel } from '../../models/uploadSession.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAudit } from '../../utils/audit.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../utils/errors.js';
import {
  parseDurationToSeconds,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../utils/jwt.js';
import { sha256Hex, verifyPassword } from '../../utils/password.js';
import { EventAccessPolicyService } from '../events/eventAccess.service.js';
import { EventService } from '../events/event.service.js';
import { SubEventService } from '../events/subEvent.service.js';
import { StorageQuotaService } from '../media/storageQuota.service.js';
import { detectVideoBinaries } from '../media/videoProcessor.service.js';

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MONOREPO_ROOT = path.resolve(__dirname, '../../../../..');

export class DeviceService {
  private readonly env: ApiEnvConfig;
  private readonly storage?: IStorageProvider;
  private readonly accessPolicy = new EventAccessPolicyService();
  private readonly eventService = new EventService();
  private readonly subEventService = new SubEventService();
  private readonly quotaService = new StorageQuotaService();

  constructor(env: ApiEnvConfig, storage?: IStorageProvider) {
    this.env = env;
    this.storage = storage;
  }

  private async hydrateDevices(
    docs: StudioDeviceDocument[]
  ): Promise<StudioDeviceSummary[]> {
    if (docs.length === 0) return [];

    const studioIds = [...new Set(docs.map((d) => String(d.studioId)))];
    const userIds = [...new Set(docs.map((d) => String(d.userId)))];
    const eventIds = [
      ...new Set(docs.map((d) => (d.activeEventId ? String(d.activeEventId) : null)).filter(Boolean)),
    ] as string[];
    const deviceIds = docs.map((d) => d.deviceId);

    const [studios, users, events, mediaAgg] = await Promise.all([
      StudioModel.find({ _id: mongoose.trusted({ $in: studioIds }) })
        .select('_id name slug')
        .lean(),
      UserModel.find({ _id: mongoose.trusted({ $in: userIds }) })
        .select('_id name email')
        .lean(),
      eventIds.length === 0
        ? []
        : EventModel.find({ _id: mongoose.trusted({ $in: eventIds }) })
            .select('_id title')
            .lean(),
      MediaModel.aggregate<{ _id: string; count: number; totalBytes: number }>([
        {
          $match: {
            deviceId: mongoose.trusted({ $in: deviceIds }),
            deletedAt: mongoose.trusted({ $exists: false }),
          },
        },
        {
          $group: {
            _id: '$deviceId',
            count: { $sum: 1 },
            totalBytes: { $sum: '$fileSizeBytes' },
          },
        },
      ]),
    ]);

    const studioMap = new Map(studios.map((s) => [String(s._id), s]));
    const userMap = new Map(users.map((u) => [String(u._id), u]));
    const eventMap = new Map(events.map((e) => [String(e._id), e]));
    const mediaMap = new Map(mediaAgg.map((m) => [m._id, m]));
    const cutoff = Date.now() - ONLINE_WINDOW_MS;

    return docs.map((doc) => {
      const studio = studioMap.get(String(doc.studioId));
      const user = userMap.get(String(doc.userId));
      const evt = doc.activeEventId ? eventMap.get(String(doc.activeEventId)) : undefined;
      const stats = mediaMap.get(doc.deviceId);
      const hbTime = doc.lastHeartbeatAt?.getTime() ?? 0;
      const isOnline = doc.status === 'active' && hbTime >= cutoff;

      return {
        id: String(doc._id),
        deviceId: doc.deviceId,
        studioId: String(doc.studioId),
        studioName: studio?.name,
        studioSlug: studio?.slug,
        membershipId: String(doc.membershipId),
        userId: String(doc.userId),
        userName: user?.name,
        userEmail: user?.email,
        deviceName: doc.deviceName,
        platform: doc.platform,
        osVersion: doc.osVersion,
        appVersion: doc.appVersion,
        status: doc.status,
        isOnline,
        activeEventId: doc.activeEventId ? String(doc.activeEventId) : undefined,
        activeEventTitle: evt?.title,
        pendingUploadCount: doc.pendingUploadCount,
        uploadedFilesCount: stats?.count ?? 0,
        uploadedBytesCount: stats?.totalBytes ?? 0,
        lastHeartbeatAt: doc.lastHeartbeatAt?.toISOString(),
        lastAuthenticatedAt: doc.lastAuthenticatedAt.toISOString(),
        registeredAt: doc.registeredAt.toISOString(),
        revokedAt: doc.revokedAt?.toISOString(),
        revokedReason: doc.revokedReason,
      };
    });
  }

  private async issueDeviceSession(actor: AuthenticatedActor, deviceDoc: StudioDeviceDocument) {
    const familyId = crypto.randomUUID();
    const accessToken = signAccessToken(
      {
        sub: actor.id,
        actorType: 'studio_user',
        studioId: actor.studioId,
        roleSlug: actor.roleSlug,
        deviceId: deviceDoc.deviceId,
      },
      this.env.JWT_ACCESS_SECRET,
      this.env.JWT_ACCESS_EXPIRES_IN
    );

    const refreshToken = signRefreshToken(
      {
        sub: actor.id,
        actorType: 'studio_user',
        studioId: actor.studioId,
        deviceId: deviceDoc.deviceId,
        familyId,
      },
      this.env.JWT_REFRESH_SECRET,
      this.env.JWT_REFRESH_EXPIRES_IN
    );

    const refreshSeconds = parseDurationToSeconds(this.env.JWT_REFRESH_EXPIRES_IN, 7 * 86400);
    await RefreshTokenFamilyModel.create({
      familyId,
      actorId: actor.id,
      actorType: 'studio_user',
      studioId: actor.studioId,
      deviceId: deviceDoc.deviceId,
      currentTokenHash: sha256Hex(refreshToken),
      revoked: false,
      expiresAt: new Date(Date.now() + refreshSeconds * 1000),
    });

    const [device] = await this.hydrateDevices([deviceDoc]);
    return {
      device: device!,
      actor: { ...actor, deviceId: deviceDoc.deviceId },
      tokens: {
        accessToken,
        refreshToken,
        expiresInSeconds: parseDurationToSeconds(this.env.JWT_ACCESS_EXPIRES_IN, 900),
      },
    };
  }

  private async buildStudioActor(userId: string, studioId: string): Promise<{
    actor: AuthenticatedActor;
    membershipId: mongoose.Types.ObjectId;
  }> {
    const [user, studio, membership] = await Promise.all([
      UserModel.findById(userId).lean(),
      StudioModel.findById(studioId).lean(),
      StudioMembershipModel.findOne({ userId, studioId, status: 'active' }).lean(),
    ]);

    if (!user || user.status !== 'active') {
      throw new ForbiddenError('User account is suspended or inactive', 'ACCOUNT_SUSPENDED');
    }
    if (!studio || studio.status !== 'active') {
      throw new ForbiddenError('Studio is suspended or archived', 'STUDIO_SUSPENDED');
    }
    if (!membership) {
      throw new ForbiddenError('No active membership for selected studio', 'MEMBERSHIP_INACTIVE');
    }

    const role = await RoleModel.findById(membership.roleId).lean();
    const permissions = role
      ? role.permissions
      : SYSTEM_ROLE_DEFINITIONS[membership.roleSlug as keyof typeof SYSTEM_ROLE_DEFINITIONS]
          ?.permissions ?? [];

    if (!permissions.includes(STUDIO_PERMISSIONS.DEVICES_REGISTER)) {
      throw new ForbiddenError(
        'Your role does not permit pairing Desktop Auto Sync devices.',
        'DEVICE_REGISTER_FORBIDDEN'
      );
    }

    const actor: AuthenticatedActor = {
      id: String(user._id),
      email: user.email,
      name: user.name,
      actorType: 'studio_user',
      studioId: String(studio._id),
      roleSlug: membership.roleSlug,
      requiresEventAssignment:
        role?.requiresEventAssignment ?? !STUDIO_WIDE_EVENT_ROLE_SLUGS.includes(membership.roleSlug),
      permissions: [...permissions],
    };

    return { actor, membershipId: membership._id };
  }

  private async upsertDeviceRecord(params: {
    actor: AuthenticatedActor;
    membershipId: mongoose.Types.ObjectId;
    deviceName: string;
    platform: StudioDeviceDocument['platform'];
    osVersion?: string;
    appVersion: string;
    deviceFingerprintHash?: string;
    existingDeviceId?: string;
  }): Promise<StudioDeviceDocument> {
    const studioId = params.actor.studioId!;

    if (params.existingDeviceId) {
      const existing = await StudioDeviceModel.findOne({
        deviceId: params.existingDeviceId,
        studioId,
        userId: params.actor.id,
      });
      if (existing) {
        if (existing.status === 'revoked') {
          throw new ForbiddenError(
            'This device was revoked by a studio administrator. Pair as a new device registration.',
            'DEVICE_REVOKED'
          );
        }
        if (existing.status === 'suspended') {
          throw new ForbiddenError('This device is suspended', 'DEVICE_SUSPENDED');
        }
        existing.deviceName = params.deviceName;
        existing.platform = params.platform;
        existing.osVersion = params.osVersion;
        existing.appVersion = params.appVersion;
        existing.status = 'active';
        existing.lastAuthenticatedAt = new Date();
        existing.lastHeartbeatAt = new Date();
        await existing.save();
        return existing;
      }
    }

    // Enforce studio maxDevices quota against active/offline registered devices
    const [quota, currentCount] = await Promise.all([
      StudioQuotaModel.findOne({ studioId }).lean(),
      StudioDeviceModel.countDocuments({
        studioId,
        status: mongoose.trusted({ $in: ['active', 'offline', 'suspended'] }),
      }),
    ]);

    if (quota && quota.maxDevices > 0 && currentCount >= quota.maxDevices) {
      throw new ForbiddenError(
        `Studio device quota (${quota.maxDevices}) reached. Revoke an unused device before pairing a new one.`,
        'DEVICE_QUOTA_EXCEEDED'
      );
    }

    const newDeviceId = `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const now = new Date();
    return StudioDeviceModel.create({
      deviceId: newDeviceId,
      studioId,
      membershipId: params.membershipId,
      userId: params.actor.id,
      deviceName: params.deviceName,
      platform: params.platform,
      osVersion: params.osVersion,
      appVersion: params.appVersion,
      deviceFingerprintHash: params.deviceFingerprintHash,
      status: 'active',
      pendingUploadCount: 0,
      lastAuthenticatedAt: now,
      lastHeartbeatAt: now,
      registeredAt: now,
    });
  }

  async pairDevice(
    input: DevicePairInput,
    authenticatedActor?: AuthenticatedActor,
    requestId?: string,
    ipAddress?: string
  ): Promise<DevicePairResponseData> {
    let targetUserId: string;
    let targetStudioId: string | undefined = input.studioId;

    if (authenticatedActor) {
      if (authenticatedActor.actorType !== 'studio_user' || !authenticatedActor.studioId) {
        throw new ForbiddenError('Desktop pairing requires an active studio user session');
      }
      targetUserId = authenticatedActor.id;
      targetStudioId = authenticatedActor.studioId;
    } else {
      if (!input.email || !input.password) {
        throw new ValidationError('Email and password are required to pair this device');
      }
      const user = await UserModel.findOne({ email: input.email });
      if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }
      if (user.status !== 'active') {
        throw new ForbiddenError('User account is suspended', 'ACCOUNT_SUSPENDED');
      }
      targetUserId = String(user._id);

      const memberships = await StudioMembershipModel.find({
        userId: user._id,
        status: 'active',
      }).lean();

      if (memberships.length === 0) {
        throw new ForbiddenError('No active studio membership found', 'NO_ACTIVE_MEMBERSHIP');
      }

      if (input.studioSlug) {
        const s = await StudioModel.findOne({ slug: input.studioSlug }).lean();
        if (!s || !memberships.some((m) => String(m.studioId) === String(s._id))) {
          throw new UnauthorizedError('Invalid studio or credentials', 'INVALID_CREDENTIALS');
        }
        targetStudioId = String(s._id);
      } else if (targetStudioId) {
        if (!memberships.some((m) => String(m.studioId) === targetStudioId)) {
          throw new ForbiddenError('No active membership in selected studio', 'NO_ACTIVE_MEMBERSHIP');
        }
      } else if (memberships.length === 1) {
        targetStudioId = String(memberships[0]!.studioId);
      } else {
        const studios = await StudioModel.find({
          _id: mongoose.trusted({ $in: memberships.map((m) => m.studioId) }),
          status: 'active',
        })
          .select('_id name slug')
          .lean();
        const studioMap = new Map(studios.map((s) => [String(s._id), s]));
        const choices: DeviceStudioChoice[] = memberships
          .map((m) => {
            const st = studioMap.get(String(m.studioId));
            if (!st) return null;
            return {
              studioId: String(st._id),
              studioName: st.name,
              studioSlug: st.slug,
              roleSlug: m.roleSlug,
            };
          })
          .filter((c): c is DeviceStudioChoice => c !== null);

        if (choices.length === 0) {
          throw new ForbiddenError('No active studios available for this account', 'STUDIO_SUSPENDED');
        }
        if (choices.length === 1) {
          targetStudioId = choices[0]!.studioId;
        } else {
          return {
            requiresStudioSelection: true,
            studios: choices,
          };
        }
      }
    }

    const { actor, membershipId } = await this.buildStudioActor(targetUserId, targetStudioId!);
    const deviceDoc = await this.upsertDeviceRecord({
      actor,
      membershipId,
      deviceName: input.deviceName,
      platform: input.platform,
      osVersion: input.osVersion,
      appVersion: input.appVersion,
      deviceFingerprintHash: input.deviceFingerprintHash,
      existingDeviceId: input.existingDeviceId,
    });

    const session = await this.issueDeviceSession(actor, deviceDoc);

    await recordAudit({
      studioId: actor.studioId,
      actorType: 'studio_user',
      actorId: actor.id,
      action: 'device.pair',
      resourceType: 'studio_device',
      resourceId: deviceDoc.deviceId,
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: {
        deviceName: deviceDoc.deviceName,
        platform: deviceDoc.platform,
        appVersion: deviceDoc.appVersion,
      },
    });

    return {
      requiresStudioSelection: false,
      ...session,
    };
  }

  async registerDevice(
    actor: AuthenticatedActor,
    input: DeviceRegisterInput,
    requestId?: string,
    ipAddress?: string
  ) {
    if (!actor.studioId) {
      throw new ForbiddenError('Studio context required', 'STUDIO_CONTEXT_REQUIRED');
    }
    const { actor: freshActor, membershipId } = await this.buildStudioActor(actor.id, actor.studioId);
    const deviceDoc = await this.upsertDeviceRecord({
      actor: freshActor,
      membershipId,
      deviceName: input.deviceName,
      platform: input.platform,
      osVersion: input.osVersion,
      appVersion: input.appVersion,
      deviceFingerprintHash: input.deviceFingerprintHash,
      existingDeviceId: input.existingDeviceId,
    });
    const session = await this.issueDeviceSession(freshActor, deviceDoc);

    await recordAudit({
      studioId: freshActor.studioId,
      actorType: 'studio_user',
      actorId: freshActor.id,
      action: 'device.register',
      resourceType: 'studio_device',
      resourceId: deviceDoc.deviceId,
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: {
        deviceName: deviceDoc.deviceName,
        platform: deviceDoc.platform,
      },
    });

    return session;
  }

  async refreshDeviceSession(input: DeviceRefreshInput, requestId?: string, ipAddress?: string) {
    let payload;
    try {
      payload = verifyRefreshToken(input.refreshToken, this.env.JWT_REFRESH_SECRET);
    } catch {
      throw new UnauthorizedError('Invalid or expired device refresh token', 'REFRESH_TOKEN_INVALID');
    }

    if (!payload.studioId || payload.deviceId !== input.deviceId) {
      throw new ForbiddenError('Device token binding mismatch', 'DEVICE_MISMATCH');
    }

    const family = await RefreshTokenFamilyModel.findOne({ familyId: payload.familyId });
    if (!family || family.revoked) {
      throw new UnauthorizedError('Device session expired or revoked', 'SESSION_REVOKED');
    }

    const tokenHash = sha256Hex(input.refreshToken);
    if (family.currentTokenHash !== tokenHash) {
      family.revoked = true;
      family.revokedReason = 'refresh_token_replay_detected';
      await family.save();
      throw new UnauthorizedError('Refresh token replay detected; device session revoked', 'TOKEN_REPLAY');
    }

    const device = await StudioDeviceModel.findOne({
      deviceId: input.deviceId,
      studioId: payload.studioId,
      userId: payload.sub,
    });
    if (!device || device.status === 'revoked') {
      family.revoked = true;
      family.revokedReason = 'device_revoked';
      await family.save();
      throw new ForbiddenError('Desktop device authorization was revoked', 'DEVICE_REVOKED');
    }
    if (device.status === 'suspended') {
      throw new ForbiddenError('Desktop device is suspended', 'DEVICE_SUSPENDED');
    }

    const { actor } = await this.buildStudioActor(payload.sub, payload.studioId);

    const newAccessToken = signAccessToken(
      {
        sub: actor.id,
        actorType: 'studio_user',
        studioId: actor.studioId,
        roleSlug: actor.roleSlug,
        deviceId: device.deviceId,
      },
      this.env.JWT_ACCESS_SECRET,
      this.env.JWT_ACCESS_EXPIRES_IN
    );

    const newRefreshToken = signRefreshToken(
      {
        sub: actor.id,
        actorType: 'studio_user',
        studioId: actor.studioId,
        deviceId: device.deviceId,
        familyId: family.familyId,
      },
      this.env.JWT_REFRESH_SECRET,
      this.env.JWT_REFRESH_EXPIRES_IN
    );

    const refreshSeconds = parseDurationToSeconds(this.env.JWT_REFRESH_EXPIRES_IN, 7 * 86400);
    family.currentTokenHash = sha256Hex(newRefreshToken);
    family.expiresAt = new Date(Date.now() + refreshSeconds * 1000);
    await family.save();

    device.lastAuthenticatedAt = new Date();
    device.status = 'active';
    await device.save();

    await recordAudit({
      studioId: actor.studioId,
      actorType: 'studio_user',
      actorId: actor.id,
      action: 'device.auth.refresh',
      resourceType: 'studio_device',
      resourceId: device.deviceId,
      outcome: 'success',
      requestId,
      ipAddress,
    });

    const [hydrated] = await this.hydrateDevices([device]);
    return {
      device: hydrated!,
      actor: { ...actor, deviceId: device.deviceId },
      tokens: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        expiresInSeconds: parseDurationToSeconds(this.env.JWT_ACCESS_EXPIRES_IN, 900),
      },
    };
  }

  async heartbeat(
    actor: AuthenticatedActor,
    input: DeviceHeartbeatInput
  ): Promise<{ device: StudioDeviceSummary; serverTime: string }> {
    const deviceId = actor.deviceId ?? input.deviceId;
    if (!deviceId || !actor.studioId) {
      throw new ValidationError('Device ID is required for heartbeat');
    }

    const device = await StudioDeviceModel.findOne({
      deviceId,
      studioId: actor.studioId,
      userId: actor.id,
    });
    if (!device || device.status === 'revoked') {
      throw new ForbiddenError('Device has been revoked', 'DEVICE_REVOKED');
    }
    if (device.status === 'suspended') {
      throw new ForbiddenError('Device is suspended', 'DEVICE_SUSPENDED');
    }

    if (input.activeEventId === null) {
      device.activeEventId = null;
    } else if (input.activeEventId) {
      await this.accessPolicy.assertCanAccessEvent(
        actor,
        input.activeEventId,
        STUDIO_PERMISSIONS.EVENTS_READ
      );
      device.activeEventId = new mongoose.Types.ObjectId(input.activeEventId);
    }

    device.status = 'active';
    device.lastHeartbeatAt = new Date();
    device.pendingUploadCount = input.pendingUploadCount ?? 0;
    if (input.appVersion) device.appVersion = input.appVersion;
    if (input.osVersion) device.osVersion = input.osVersion;
    await device.save();

    const [hydrated] = await this.hydrateDevices([device]);
    return {
      device: hydrated!,
      serverTime: new Date().toISOString(),
    };
  }

  async logoutDevice(
    actor: AuthenticatedActor,
    input: DeviceLogoutInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<void> {
    const deviceId = actor.deviceId ?? input.deviceId;
    if (input.refreshToken) {
      try {
        const p = verifyRefreshToken(input.refreshToken, this.env.JWT_REFRESH_SECRET);
        await RefreshTokenFamilyModel.updateMany(
          { familyId: p.familyId },
          { $set: { revoked: true, revokedReason: 'device_logout' } }
        );
      } catch {
        // Best-effort token revocation
      }
    }

    if (deviceId && actor.studioId) {
      await RefreshTokenFamilyModel.updateMany(
        { studioId: actor.studioId, deviceId, actorId: actor.id, revoked: false },
        { $set: { revoked: true, revokedReason: 'device_logout' } }
      );
      await StudioDeviceModel.updateOne(
        { deviceId, studioId: actor.studioId, userId: actor.id, status: 'active' },
        { $set: { status: 'offline' } }
      );
      await recordAudit({
        studioId: actor.studioId,
        actorType: 'studio_user',
        actorId: actor.id,
        action: 'device.logout',
        resourceType: 'studio_device',
        resourceId: deviceId,
        outcome: 'success',
        requestId,
        ipAddress,
      });
    }
  }

  async getMyDevice(actor: AuthenticatedActor, queryDeviceId?: string): Promise<StudioDeviceSummary> {
    const deviceId = actor.deviceId ?? queryDeviceId;
    if (!deviceId || !actor.studioId) {
      throw new NotFoundError('No active desktop device session', 'DEVICE_NOT_FOUND');
    }
    const device = await StudioDeviceModel.findOne({
      deviceId,
      studioId: actor.studioId,
      userId: actor.id,
    });
    if (!device) {
      throw new NotFoundError('Device not found', 'DEVICE_NOT_FOUND');
    }
    const [hydrated] = await this.hydrateDevices([device]);
    return hydrated!;
  }

  async getAuthorizedEvents(actor: AuthenticatedActor): Promise<{
    events: DeviceAuthorizedEventDto[];
    canUploadPhoto: boolean;
    canUploadVideo: boolean;
  }> {
    const listRes = await this.eventService.listEvents(actor.studioId!, actor, {
      page: 1,
      limit: 100,
    });
    const uploadableEvents = listRes.events.filter(
      (ev) => !['archived', 'cancelled', 'expired'].includes(ev.status)
    );

    const canUploadPhoto = actor.permissions.includes(STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO);
    const canUploadVideo = actor.permissions.includes(STUDIO_PERMISSIONS.MEDIA_UPLOAD_VIDEO);

    const results: DeviceAuthorizedEventDto[] = await Promise.all(
      uploadableEvents.map(async (event) => {
        const subRes = actor.permissions.includes(STUDIO_PERMISSIONS.SUBEVENTS_READ)
          ? await this.subEventService.listSubEvents(actor, event.id).catch(() => ({ subEvents: [] }))
          : { subEvents: [] };
        return {
          event,
          subEvents: subRes.subEvents,
          canUploadPhoto,
          canUploadVideo,
        };
      })
    );

    return {
      events: results,
      canUploadPhoto,
      canUploadVideo,
    };
  }

  async getMyUsage(actor: AuthenticatedActor, queryDeviceId?: string) {
    if (!this.storage) {
      throw new NotFoundError('Storage provider unavailable');
    }
    const storage = await this.quotaService.getStudioStorageUsage(actor.studioId!, this.storage);
    const device =
      actor.deviceId || queryDeviceId ? await this.getMyDevice(actor, queryDeviceId).catch(() => null) : null;
    return { storage, device };
  }

  // Studio Dashboard Device Management
  async listStudioDevices(studioId: string, query: ListDevicesQuery) {
    const filter: Record<string, unknown> = { studioId };
    if (query.status) filter.status = query.status;
    if (query.search) {
      const safeRegex = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = mongoose.trusted([{ deviceName: safeRegex }, { deviceId: safeRegex }]);
    }

    const skip = (query.page - 1) * query.limit;
    const [docs, total, quota, activeRegisteredCount] = await Promise.all([
      StudioDeviceModel.find(filter)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(query.limit),
      StudioDeviceModel.countDocuments(filter),
      StudioQuotaModel.findOne({ studioId }).select('maxDevices').lean(),
      StudioDeviceModel.countDocuments({
        studioId,
        status: mongoose.trusted({ $in: ['active', 'offline', 'suspended'] }),
      }),
    ]);

    return {
      items: await this.hydrateDevices(docs),
      total,
      page: query.page,
      limit: query.limit,
      usage: {
        activeDevices: activeRegisteredCount,
        maxDevices: quota?.maxDevices ?? 10,
      },
    };
  }

  async getStudioDeviceDetail(
    studioId: string,
    deviceId: string
  ): Promise<{ device: StudioDeviceSummary; recentUploads: DeviceRecentUploadMetadata[] }> {
    const device = await StudioDeviceModel.findOne({ studioId, deviceId });
    if (!device) {
      throw new NotFoundError('Registered device not found', 'DEVICE_NOT_FOUND');
    }

    const [hydrated] = await this.hydrateDevices([device]);
    const recentMedia = await MediaModel.find({
      studioId,
      deviceId: device.deviceId,
      deletedAt: mongoose.trusted({ $exists: false }),
    })
      .sort({ createdAt: -1 })
      .limit(25)
      .lean();

    const eventIds = [...new Set(recentMedia.map((m) => String(m.eventId)))];
    const events =
      eventIds.length > 0
        ? await EventModel.find({ studioId, _id: mongoose.trusted({ $in: eventIds }) })
            .select('_id title')
            .lean()
        : [];
    const evMap = new Map(events.map((e) => [String(e._id), e.title]));

    const recentUploads: DeviceRecentUploadMetadata[] = recentMedia.map((m) => ({
      mediaId: String(m._id),
      eventId: String(m.eventId),
      eventTitle: evMap.get(String(m.eventId)),
      originalFilename: m.originalFilename,
      mediaType: m.mediaType,
      fileSizeBytes: m.fileSizeBytes,
      uploadStatus: m.uploadStatus,
      processingStatus: m.processingStatus,
      createdAt: m.createdAt.toISOString(),
    }));

    return { device: hydrated!, recentUploads };
  }

  async updateStudioDevice(
    studioId: string,
    actor: AuthenticatedActor,
    deviceId: string,
    input: UpdateDeviceInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ device: StudioDeviceSummary }> {
    const device = await StudioDeviceModel.findOne({ studioId, deviceId });
    if (!device) {
      throw new NotFoundError('Registered device not found', 'DEVICE_NOT_FOUND');
    }
    device.deviceName = input.deviceName;
    await device.save();

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'device.rename',
      resourceType: 'studio_device',
      resourceId: device.deviceId,
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { deviceName: device.deviceName },
    });

    const [hydrated] = await this.hydrateDevices([device]);
    return { device: hydrated! };
  }

  async revokeStudioDevice(
    studioId: string,
    actor: AuthenticatedActor,
    deviceId: string,
    reason?: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ device: StudioDeviceSummary; abortedUploadsCount: number }> {
    const device = await StudioDeviceModel.findOne({ studioId, deviceId });
    if (!device) {
      throw new NotFoundError('Registered device not found', 'DEVICE_NOT_FOUND');
    }
    if (device.status === 'revoked') {
      throw new ConflictError('Device is already revoked', 'DEVICE_ALREADY_REVOKED');
    }

    device.status = 'revoked';
    device.revokedAt = new Date();
    device.revokedByUserId = new mongoose.Types.ObjectId(actor.id);
    device.revokedReason = reason || 'Revoked by studio administrator';
    await device.save();

    // Revoke all refresh token families tied to this device
    await RefreshTokenFamilyModel.updateMany(
      { studioId, deviceId: device.deviceId, revoked: false },
      { $set: { revoked: true, revokedReason: 'device_revoked' } }
    );

    // Abort in-flight upload sessions for this device & release reserved quota
    const pendingSessions = await UploadSessionModel.find({
      studioId,
      deviceId: device.deviceId,
      status: mongoose.trusted({ $in: ['initialized', 'uploading'] }),
    });

    for (const sess of pendingSessions) {
      if (this.storage) {
        if (sess.multipart && sess.multipartUploadId) {
          await this.storage
            .abortMultipartUpload({
              key: sess.storageObjectKey,
              multipartUploadId: sess.multipartUploadId,
            })
            .catch(() => {});
        }
        await this.storage.deleteObject(sess.storageObjectKey).catch(() => {});
      }
      sess.status = 'aborted';
      await sess.save();
      if (sess.reservedStorageBytes > 0) {
        await this.quotaService.releaseReservation({
          studioId,
          eventId: String(sess.eventId),
          mediaId: String(sess.mediaId),
          bytes: sess.reservedStorageBytes,
          idempotencyReference: `revdev-${String(sess._id)}`,
        });
      }
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'device.revoke',
      resourceType: 'studio_device',
      resourceId: device.deviceId,
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: {
        reason: device.revokedReason,
        abortedUploadsCount: pendingSessions.length,
      },
    });

    const [hydrated] = await this.hydrateDevices([device]);
    return {
      device: hydrated!,
      abortedUploadsCount: pendingSessions.length,
    };
  }

  // Master Admin Device Monitor
  async getAdminDeviceSummary(): Promise<AdminDeviceSummary> {
    const cutoff = new Date(Date.now() - ONLINE_WINDOW_MS);
    const [totalDevices, activeDevices, onlineDevices, revokedDevices, suspendedDevices, pendingAgg, studiosAgg] =
      await Promise.all([
        StudioDeviceModel.countDocuments({}),
        StudioDeviceModel.countDocuments({ status: 'active' }),
        StudioDeviceModel.countDocuments({
          status: 'active',
          lastHeartbeatAt: mongoose.trusted({ $gte: cutoff }),
        }),
        StudioDeviceModel.countDocuments({ status: 'revoked' }),
        StudioDeviceModel.countDocuments({ status: 'suspended' }),
        StudioDeviceModel.aggregate<{ totalPending: number }>([
          { $match: { status: 'active' } },
          { $group: { _id: null, totalPending: { $sum: '$pendingUploadCount' } } },
        ]),
        StudioDeviceModel.distinct('studioId'),
      ]);

    return {
      totalDevices,
      activeDevices,
      onlineDevices,
      offlineDevices: Math.max(0, totalDevices - onlineDevices - revokedDevices - suspendedDevices),
      revokedDevices,
      suspendedDevices,
      studiosWithDevices: studiosAgg.length,
      totalPendingUploads: pendingAgg[0]?.totalPending ?? 0,
    };
  }

  async listAdminDevices(query: ListDevicesQuery) {
    const filter: Record<string, unknown> = {};
    if (query.studioId && mongoose.isValidObjectId(query.studioId)) {
      filter.studioId = query.studioId;
    }
    if (query.status) filter.status = query.status;
    if (query.search) {
      const safeRegex = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = mongoose.trusted([{ deviceName: safeRegex }, { deviceId: safeRegex }]);
    }

    const skip = (query.page - 1) * query.limit;
    const [docs, total] = await Promise.all([
      StudioDeviceModel.find(filter)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(query.limit),
      StudioDeviceModel.countDocuments(filter),
    ]);

    return {
      items: await this.hydrateDevices(docs),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  /**
   * Honest Desktop Release Manifest: scans actual generated binaries in `apps/desktop/release/`
   * and never emits fabricated installer download URLs.
   */
  async getDesktopReleaseManifest(appName: string): Promise<DesktopReleaseManifestDto> {
    const releaseDir = path.join(MONOREPO_ROOT, 'apps', 'desktop', 'release');
    const bins = await detectVideoBinaries(this.env);
    let entries: string[] = [];
    if (fsSync.existsSync(releaseDir)) {
      entries = await fs.readdir(releaseDir).catch(() => []);
    }

    const inspectFile = async (
      platform: DesktopInstallerArtifactDto['platform'],
      matchRegex: RegExp,
      fallbackName: string,
      notes: string
    ): Promise<DesktopInstallerArtifactDto> => {
      const match = entries.find((f) => matchRegex.test(f));
      if (!match) {
        return {
          platform,
          filename: fallbackName,
          available: false,
          signed: false,
          buildStatus: 'not_built_on_host',
          notes,
        };
      }
      const absPath = path.join(releaseDir, match);
      const buf = await fs.readFile(absPath);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      return {
        platform,
        filename: match,
        available: true,
        signed: false,
        buildStatus: 'generated_unsigned_local',
        sizeBytes: buf.byteLength,
        sha256,
        downloadPath: `/api/v1/studio/desktop-releases/download/${encodeURIComponent(match)}`,
        notes,
      };
    };

    const artifacts = await Promise.all([
      inspectFile(
        'windows',
        /\.exe$/i,
        'LuminaSync-AutoSync-Setup-0.1.0-x64.exe',
        'Unsigned local Windows x64 NSIS / portable build generated via electron-builder on Windows.'
      ),
      inspectFile(
        'macos_arm64',
        /arm64.*\.dmg$/i,
        'LuminaSync-AutoSync-0.1.0-arm64.dmg',
        'macOS Apple Silicon DMG configuration prepared; requires macOS hardware environment to build & test.'
      ),
      inspectFile(
        'macos_x64',
        /x64.*\.dmg$/i,
        'LuminaSync-AutoSync-0.1.0-x64.dmg',
        'macOS Intel x64 DMG configuration prepared; requires macOS hardware environment to build & test.'
      ),
    ]);

    return {
      appName,
      version: '0.1.0',
      ffmpegBundled: bins.ffmpegAvailable,
      ffmpegLicenseNote: bins.ffmpegAvailable
        ? 'Uses ffmpeg-static (GPL-3.0-or-later) & ffprobe-static local binaries inside workspace dependencies for verified video frame thumbnails.'
        : 'FFmpeg not detected on build environment; built-in ISO BMFF container inspection active.',
      hostPlatform: `${process.platform} (${process.arch})`,
      artifacts,
      buildCommands: {
        devDesktop: 'npm run dev --workspace=@spotmypic/desktop',
        packageWin: 'npm run package:win --workspace=@spotmypic/desktop',
        packageMac: 'npm run package:mac --workspace=@spotmypic/desktop',
      },
      macOsLimitationNotice:
        'Developed and verified on Windows host. macOS builds (.dmg / .app) require an Apple macOS build environment and Apple Developer signing for Gatekeeper notarization.',
    };
  }

  async resolveDesktopReleaseFile(filename: string): Promise<{ absPath: string; safeName: string } | null> {
    if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return null;
    }
    const releaseDir = path.join(MONOREPO_ROOT, 'apps', 'desktop', 'release');
    if (!fsSync.existsSync(releaseDir)) return null;
    const candidate = path.resolve(releaseDir, filename);
    const resolvedDir = fsSync.realpathSync(releaseDir);
    if (!fsSync.existsSync(candidate)) return null;
    const realTarget = fsSync.realpathSync(candidate);
    if (!realTarget.startsWith(resolvedDir + path.sep)) return null;
    if (!/\.(exe|dmg|zip|blockmap|yml)$/i.test(filename)) return null;
    return { absPath: realTarget, safeName: filename };
  }
}
