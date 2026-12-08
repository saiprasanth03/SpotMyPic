import mongoose from 'mongoose';
import {
  DEFAULT_RETENTION_POLICY,
  DEFAULT_STUDIO_FEATURES,
  DEFAULT_STUDIO_QUOTAS,
} from '@spotmypic/configuration';
import { ensurePredefinedStudioRoles } from '../studio/studioRoles.bootstrap.js';
import type { StudioSummary } from '@spotmypic/shared-types';
import type { CreateStudioInput, PaginationQuery, UpdateStudioInput } from '@spotmypic/validation';
import { StudioModel } from '../../models/studio.model.js';
import { UserModel } from '../../models/user.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import { RetentionPolicyModel } from '../../models/retentionPolicy.model.js';
import { AuditLogModel } from '../../models/auditLog.model.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { hashPassword } from '../../utils/password.js';

export class AdminService {
  async listStudios(query: PaginationQuery): Promise<{
    items: StudioSummary[];
    total: number;
    page: number;
    limit: number;
  }> {
    const filter: Record<string, unknown> = {};
    if (query.status) {
      filter.status = String(query.status);
    }
    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = mongoose.trusted([{ name: regex }, { slug: regex }]);
    }

    const skip = (query.page - 1) * query.limit;
    const [studios, total] = await Promise.all([
      StudioModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
      StudioModel.countDocuments(filter),
    ]);

    const studioIds = studios.map((s) => s._id);
    const ownerIds = studios.map((s) => s.ownerUserId);

    const [quotas, owners] =
      studioIds.length === 0
        ? [[], []]
        : await Promise.all([
            StudioQuotaModel.find({ studioId: mongoose.trusted({ $in: studioIds }) }).lean(),
            UserModel.find({ _id: mongoose.trusted({ $in: ownerIds }) }).lean(),
          ]);

    const quotaMap = new Map(quotas.map((q) => [String(q.studioId), q]));
    const ownerMap = new Map(owners.map((o) => [String(o._id), o]));

    const items: StudioSummary[] = studios.map((s) => {
      const q = quotaMap.get(String(s._id));
      const owner = ownerMap.get(String(s.ownerUserId));
      return {
        id: String(s._id),
        name: s.name,
        slug: s.slug,
        status: s.status,
        ownerUserId: String(s.ownerUserId),
        ownerEmail: owner?.email,
        ownerName: owner?.name,
        enabledFeatures: s.enabledFeatures,
        quotas: q
          ? {
              maxStorageBytes: q.maxStorageBytes,
              maxEvents: q.maxEvents,
              maxTeamMembers: q.maxTeamMembers,
              maxAiOpsMonthly: q.maxAiOpsMonthly,
              maxVideoMinutesMonthly: q.maxVideoMinutesMonthly,
              maxDownloadBytesMonthly: q.maxDownloadBytesMonthly,
              maxRetentionDays: q.maxRetentionDays,
              maxDevices: q.maxDevices,
            }
          : DEFAULT_STUDIO_QUOTAS,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      };
    });

    return { items, total, page: query.page, limit: query.limit };
  }

  async createStudio(input: CreateStudioInput, adminId: string): Promise<StudioSummary> {
    const existingSlug = await StudioModel.findOne({ slug: input.slug }).lean();
    if (existingSlug) {
      throw new ConflictError('Studio slug is already registered', 'STUDIO_SLUG_EXISTS');
    }

    let owner = await UserModel.findOne({ email: input.ownerEmail });
    if (!owner) {
      const passwordHash = await hashPassword(input.ownerTemporaryPassword);
      owner = await UserModel.create({
        email: input.ownerEmail,
        name: input.ownerName,
        passwordHash,
        status: 'active',
      });
    }

    const enabledFeatures = input.enabledFeatures?.length
      ? input.enabledFeatures
      : [...DEFAULT_STUDIO_FEATURES];

    const studio = await StudioModel.create({
      name: input.name,
      slug: input.slug,
      status: 'active',
      ownerUserId: owner._id,
      createdByAdminId: adminId,
      enabledFeatures,
    });

    const seededRoles = await ensurePredefinedStudioRoles(studio._id);
    const ownerRole = seededRoles.find((r) => r.slug === 'studio_owner');
    if (!ownerRole) {
      throw new Error('Failed to provision predefined studio_owner role');
    }

    const quotas = { ...DEFAULT_STUDIO_QUOTAS, ...input.quotas };

    await Promise.all([
      StudioMembershipModel.create({
        studioId: studio._id,
        userId: owner._id,
        roleId: ownerRole._id,
        roleSlug: ownerRole.slug,
        status: 'active',
        activatedAt: new Date(),
      }),
      StudioQuotaModel.create({
        studioId: studio._id,
        ...quotas,
        usedEvents: 0,
        usedTeamMembers: 1,
      }),
      RetentionPolicyModel.create({
        studioId: studio._id,
        ...DEFAULT_RETENTION_POLICY,
      }),
      AuditLogModel.create({
        studioId: String(studio._id),
        actorType: 'platform_admin',
        actorId: adminId,
        action: 'admin.studio.create',
        resourceType: 'studio',
        resourceId: String(studio._id),
        outcome: 'success',
        metadata: { slug: studio.slug, ownerEmail: owner.email },
      }),
    ]);

    return {
      id: String(studio._id),
      name: studio.name,
      slug: studio.slug,
      status: studio.status,
      ownerUserId: String(owner._id),
      ownerEmail: owner.email,
      ownerName: owner.name,
      enabledFeatures: studio.enabledFeatures,
      quotas,
      createdAt: studio.createdAt.toISOString(),
      updatedAt: studio.updatedAt.toISOString(),
    };
  }

  async setStudioStatus(
    studioId: string,
    status: 'active' | 'suspended',
    adminId: string
  ): Promise<StudioSummary> {
    const studio = await StudioModel.findByIdAndUpdate(
      studioId,
      { $set: { status } },
      { new: true }
    );
    if (!studio) {
      throw new NotFoundError('Studio not found', 'STUDIO_NOT_FOUND');
    }

    const [quota, owner] = await Promise.all([
      StudioQuotaModel.findOneAndUpdate(
        { studioId: studio._id },
        { $set: { processingPaused: status === 'suspended' } },
        { new: true }
      ).lean(),
      UserModel.findById(studio.ownerUserId).lean(),
      AuditLogModel.create({
        studioId: String(studio._id),
        actorType: 'platform_admin',
        actorId: adminId,
        action: status === 'suspended' ? 'admin.studio.suspend' : 'admin.studio.activate',
        resourceType: 'studio',
        resourceId: String(studio._id),
        outcome: 'success',
      }),
    ]);

    return {
      id: String(studio._id),
      name: studio.name,
      slug: studio.slug,
      status: studio.status,
      ownerUserId: String(studio.ownerUserId),
      ownerEmail: owner?.email,
      ownerName: owner?.name,
      enabledFeatures: studio.enabledFeatures,
      quotas: quota
        ? {
            maxStorageBytes: quota.maxStorageBytes,
            maxEvents: quota.maxEvents,
            maxTeamMembers: quota.maxTeamMembers,
            maxAiOpsMonthly: quota.maxAiOpsMonthly,
            maxVideoMinutesMonthly: quota.maxVideoMinutesMonthly,
            maxDownloadBytesMonthly: quota.maxDownloadBytesMonthly,
            maxRetentionDays: quota.maxRetentionDays,
            maxDevices: quota.maxDevices,
          }
        : DEFAULT_STUDIO_QUOTAS,
      createdAt: studio.createdAt.toISOString(),
      updatedAt: studio.updatedAt.toISOString(),
    };
  }

  async updateStudio(
    studioId: string,
    input: UpdateStudioInput,
    adminId: string
  ): Promise<StudioSummary> {
    const studioUpdate: Record<string, unknown> = {};
    if (input.name !== undefined) studioUpdate.name = input.name;
    if (input.enabledFeatures !== undefined) studioUpdate.enabledFeatures = input.enabledFeatures;

    const studio =
      Object.keys(studioUpdate).length > 0
        ? await StudioModel.findByIdAndUpdate(studioId, { $set: studioUpdate }, { new: true })
        : await StudioModel.findById(studioId);

    if (!studio) {
      throw new NotFoundError('Studio not found', 'STUDIO_NOT_FOUND');
    }

    const quotaUpdate: Record<string, unknown> = {};
    if (input.quotas) {
      for (const [k, v] of Object.entries(input.quotas)) {
        if (v !== undefined) quotaUpdate[k] = v;
      }
    }

    const [quota, owner] = await Promise.all([
      Object.keys(quotaUpdate).length > 0
        ? StudioQuotaModel.findOneAndUpdate(
            { studioId: studio._id },
            { $set: quotaUpdate },
            { new: true }
          ).lean()
        : StudioQuotaModel.findOne({ studioId: studio._id }).lean(),
      UserModel.findById(studio.ownerUserId).lean(),
      AuditLogModel.create({
        studioId: String(studio._id),
        actorType: 'platform_admin',
        actorId: adminId,
        action: 'admin.studio.update',
        resourceType: 'studio',
        resourceId: String(studio._id),
        outcome: 'success',
        metadata: { updatedFields: Object.keys(studioUpdate), updatedQuotas: Object.keys(quotaUpdate) },
      }),
    ]);

    return {
      id: String(studio._id),
      name: studio.name,
      slug: studio.slug,
      status: studio.status,
      ownerUserId: String(studio.ownerUserId),
      ownerEmail: owner?.email,
      ownerName: owner?.name,
      enabledFeatures: studio.enabledFeatures,
      quotas: quota
        ? {
            maxStorageBytes: quota.maxStorageBytes,
            maxEvents: quota.maxEvents,
            maxTeamMembers: quota.maxTeamMembers,
            maxAiOpsMonthly: quota.maxAiOpsMonthly,
            maxVideoMinutesMonthly: quota.maxVideoMinutesMonthly,
            maxDownloadBytesMonthly: quota.maxDownloadBytesMonthly,
            maxRetentionDays: quota.maxRetentionDays,
            maxDevices: quota.maxDevices,
          }
        : DEFAULT_STUDIO_QUOTAS,
      createdAt: studio.createdAt.toISOString(),
      updatedAt: studio.updatedAt.toISOString(),
    };
  }
}
