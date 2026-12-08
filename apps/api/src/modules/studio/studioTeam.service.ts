import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  canAssignStudioRolePermissions,
  STUDIO_WIDE_EVENT_ROLE_SLUGS,
  SYSTEM_ROLE_DEFINITIONS,
} from '@spotmypic/permissions';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import type {
  AuthenticatedActor,
  LoginResponseData,
  MemberActivityEntry,
  TeamInvitationSummary,
  TeamMemberSummary,
  TeamUsageSummary,
} from '@spotmypic/shared-types';
import type {
  AcceptInvitationInput,
  CreateInvitationInput,
  TeamQuery,
  UpdateTeamMemberInput,
} from '@spotmypic/validation';
import { AuditLogModel } from '../../models/auditLog.model.js';
import { RefreshTokenFamilyModel } from '../../models/refreshTokenFamily.model.js';
import { RoleModel } from '../../models/role.model.js';
import { StudioModel } from '../../models/studio.model.js';
import {
  StudioMembershipModel,
  type StudioMembershipDocument,
} from '../../models/studioMembership.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import {
  TeamInvitationModel,
  type TeamInvitationDocument,
} from '../../models/teamInvitation.model.js';
import { UserModel } from '../../models/user.model.js';
import { EventAssignmentModel } from '../../models/eventAssignment.model.js';
import { recordAudit } from '../../utils/audit.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/errors.js';
import { parseDurationToSeconds, signAccessToken, signRefreshToken } from '../../utils/jwt.js';
import { hashPassword, needsPasswordRehash, sha256Hex, verifyPassword } from '../../utils/password.js';
import { ensurePredefinedStudioRoles } from './studioRoles.bootstrap.js';

const INVITATION_TTL_MS = 72 * 60 * 60 * 1000;

export class StudioTeamService {
  private readonly env: ApiEnvConfig;

  constructor(env: ApiEnvConfig) {
    this.env = env;
  }

  private async expireStaleInvitations(studioId: string): Promise<void> {
    const now = new Date();
    const stale = await TeamInvitationModel.find({
      studioId,
      status: 'pending',
      expiresAt: mongoose.trusted({ $lte: now }),
    }).select('_id');

    for (const inv of stale) {
      const updated = await TeamInvitationModel.findOneAndUpdate(
        { _id: inv._id, status: 'pending' },
        { $set: { status: 'expired' } },
        { new: true }
      );
      if (updated) {
        await StudioQuotaModel.updateOne(
          { studioId, usedTeamMembers: mongoose.trusted({ $gt: 0 }) },
          { $inc: { usedTeamMembers: -1 } }
        );
      }
    }
  }

  /**
   * Reconciles `usedTeamMembers` for studios provisioned before Phase 3 added the atomic counter.
   */
  private async ensureQuotaInitialized(studioId: string): Promise<number> {
    const [quota, occupiedMembers, pendingInvites] = await Promise.all([
      StudioQuotaModel.findOne({ studioId }).lean(),
      StudioMembershipModel.countDocuments({
        studioId,
        status: mongoose.trusted({ $in: ['active', 'suspended', 'invited'] }),
      }),
      TeamInvitationModel.countDocuments({
        studioId,
        status: 'pending',
        expiresAt: mongoose.trusted({ $gt: new Date() }),
      }),
    ]);

    const expectedOccupied = occupiedMembers + pendingInvites;
    if (quota && quota.usedTeamMembers !== expectedOccupied) {
      await StudioQuotaModel.updateOne(
        { studioId, usedTeamMembers: quota.usedTeamMembers },
        { $set: { usedTeamMembers: expectedOccupied } }
      );
      return expectedOccupied;
    }
    return quota?.usedTeamMembers ?? expectedOccupied;
  }

  async getTeamUsage(studioId: string): Promise<TeamUsageSummary> {
    await this.expireStaleInvitations(studioId);

    const [quota, membershipCounts, invitedCount] = await Promise.all([
      StudioQuotaModel.findOne({ studioId }).lean(),
      StudioMembershipModel.aggregate<{ _id: string; count: number }>([
        { $match: { studioId: new mongoose.Types.ObjectId(studioId) } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      TeamInvitationModel.countDocuments({
        studioId,
        status: 'pending',
        expiresAt: mongoose.trusted({ $gt: new Date() }),
      }),
    ]);

    const statusCounts = new Map(membershipCounts.map((c) => [c._id, c.count]));
    const activeCount = statusCounts.get('active') ?? 0;
    const suspendedCount = statusCounts.get('suspended') ?? 0;
    const removedCount = statusCounts.get('removed') ?? 0;
    const occupiedSeats = activeCount + suspendedCount + invitedCount;
    const maxTeamMembers = quota?.maxTeamMembers ?? 15;

    return {
      activeCount,
      invitedCount,
      suspendedCount,
      removedCount,
      occupiedSeats,
      maxTeamMembers,
      remainingSeats: Math.max(0, maxTeamMembers - occupiedSeats),
    };
  }

  async listTeam(
    studioId: string,
    query: TeamQuery
  ): Promise<{
    members: TeamMemberSummary[];
    invitations: TeamInvitationSummary[];
    totalMembers: number;
    page: number;
    limit: number;
    usage: TeamUsageSummary;
  }> {
    await ensurePredefinedStudioRoles(studioId);
    await this.expireStaleInvitations(studioId);

    const studioObjectId = new mongoose.Types.ObjectId(studioId);
    const filter: Record<string, unknown> = { studioId: studioObjectId };

    if (query.status) {
      filter.status = String(query.status);
    } else {
      filter.status = mongoose.trusted({ $ne: 'removed' });
    }

    if (query.roleId && mongoose.isValidObjectId(query.roleId)) {
      filter.roleId = new mongoose.Types.ObjectId(query.roleId);
    }

    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const matchingUsers = await UserModel.find(
        mongoose.trusted({ $or: [{ name: regex }, { email: regex }] })
      )
        .select('_id')
        .lean();
      filter.userId = mongoose.trusted({ $in: matchingUsers.map((u) => u._id) });
    }

    const skip = (query.page - 1) * query.limit;
    const [memberships, totalMembers, pendingInvitations, roles, usage] = await Promise.all([
      StudioMembershipModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      StudioMembershipModel.countDocuments(filter),
      TeamInvitationModel.find({
        studioId: studioObjectId,
        status: mongoose.trusted({ $in: ['pending', 'revoked', 'expired'] }),
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      RoleModel.find({ studioId: studioObjectId }).lean(),
      this.getTeamUsage(studioId),
    ]);

    const userIds = new Set<string>();
    for (const m of memberships) {
      userIds.add(String(m.userId));
      if (m.invitedBy) userIds.add(String(m.invitedBy));
    }
    for (const inv of pendingInvitations) {
      userIds.add(String(inv.invitedBy));
    }

    const userObjectIds = [...userIds]
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const users =
      userObjectIds.length === 0
        ? []
        : await UserModel.find({ _id: mongoose.trusted({ $in: userObjectIds }) }).lean();

    const userMap = new Map(users.map((u) => [String(u._id), u]));
    const roleMap = new Map(roles.map((r) => [String(r._id), r]));

    const members: TeamMemberSummary[] = memberships
      .map((m) => {
        const user = userMap.get(String(m.userId));
        if (!user) return null;
        const role = roleMap.get(String(m.roleId));
        const inviter = m.invitedBy ? userMap.get(String(m.invitedBy)) : undefined;
        return {
          id: String(m._id),
          userId: String(user._id),
          studioId: String(m.studioId),
          name: user.name,
          email: user.email,
          phone: user.phone,
          avatarUrl: user.avatarUrl,
          roleId: String(m.roleId),
          roleSlug: role?.slug ?? m.roleSlug,
          roleName: role?.name ?? m.roleSlug,
          status: m.status,
          invitationStatus: 'accepted' as const,
          createdByName: inviter?.name,
          lastLoginAt: user.lastLoginAt?.toISOString(),
          createdAt: m.createdAt.toISOString(),
          updatedAt: m.updatedAt.toISOString(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const invitations: TeamInvitationSummary[] = pendingInvitations
      .filter((inv) => {
        if (query.roleId && mongoose.isValidObjectId(query.roleId)) {
          if (String(inv.roleId) !== query.roleId) return false;
        }
        if (query.search) {
          const s = query.search.toLowerCase();
          if (!inv.name.toLowerCase().includes(s) && !inv.email.toLowerCase().includes(s)) {
            return false;
          }
        }
        return true;
      })
      .map((inv) => {
        const role = roleMap.get(String(inv.roleId));
        const inviter = userMap.get(String(inv.invitedBy));
        return {
          id: String(inv._id),
          studioId: String(inv.studioId),
          name: inv.name,
          email: inv.email,
          phone: inv.phone,
          roleId: String(inv.roleId),
          roleSlug: role?.slug ?? inv.roleSlug,
          roleName: role?.name ?? inv.roleSlug,
          status: inv.status,
          expiresAt: inv.expiresAt.toISOString(),
          invitedByName: inviter?.name,
          createdAt: inv.createdAt.toISOString(),
          updatedAt: inv.updatedAt.toISOString(),
        };
      });

    return {
      members,
      invitations,
      totalMembers,
      page: query.page,
      limit: query.limit,
      usage,
    };
  }

  async getMember(
    studioId: string,
    memberId: string
  ): Promise<{ member: TeamMemberSummary; activity: MemberActivityEntry[] }> {
    if (!mongoose.isValidObjectId(memberId)) {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    const membership = await StudioMembershipModel.findOne({ _id: memberId, studioId }).lean();
    if (!membership) {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    const [user, role, inviter, logs] = await Promise.all([
      UserModel.findById(membership.userId).lean(),
      RoleModel.findById(membership.roleId).lean(),
      membership.invitedBy ? UserModel.findById(membership.invitedBy).lean() : null,
      AuditLogModel.find(
        mongoose.trusted({
          studioId,
          $or: [{ actorId: String(membership.userId) }, { resourceId: String(membership._id) }],
        })
      )
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
    ]);

    if (!user) {
      throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    }

    const member: TeamMemberSummary = {
      id: String(membership._id),
      userId: String(user._id),
      studioId: String(membership.studioId),
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      roleId: String(membership.roleId),
      roleSlug: role?.slug ?? membership.roleSlug,
      roleName: role?.name ?? membership.roleSlug,
      status: membership.status,
      invitationStatus: 'accepted',
      createdByName: inviter?.name,
      lastLoginAt: user.lastLoginAt?.toISOString(),
      createdAt: membership.createdAt.toISOString(),
      updatedAt: membership.updatedAt.toISOString(),
    };

    const activity: MemberActivityEntry[] = logs.map((l) => ({
      id: String(l._id),
      action: l.action,
      resourceType: l.resourceType,
      resourceId: l.resourceId,
      outcome: l.outcome,
      metadata: l.metadata,
      createdAt: l.createdAt.toISOString(),
    }));

    return { member, activity };
  }

  async createInvitation(
    studioId: string,
    actor: AuthenticatedActor,
    input: CreateInvitationInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{
    invitation: TeamInvitationSummary;
    devInvitation?: { token: string; acceptUrl: string };
  }> {
    await ensurePredefinedStudioRoles(studioId);

    const studio = await StudioModel.findById(studioId).lean();
    if (!studio || studio.status !== 'active') {
      throw new ForbiddenError('Studio is suspended or inactive', 'STUDIO_SUSPENDED');
    }

    if (!mongoose.isValidObjectId(input.roleId)) {
      throw new NotFoundError('Selected role not found in this studio', 'ROLE_NOT_FOUND');
    }
    const role = await RoleModel.findOne({ _id: input.roleId, studioId }).lean();
    if (!role) {
      throw new NotFoundError('Selected role not found in this studio', 'ROLE_NOT_FOUND');
    }

    // Delegation authority check: cannot invite a member with higher permissions than actor
    const permCheck = canAssignStudioRolePermissions(actor.permissions, role.permissions);
    if (!permCheck.allowed) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'team.invitation.create',
        resourceType: 'invitation',
        outcome: 'denied',
        requestId,
        ipAddress,
        metadata: {
          targetEmail: input.email,
          roleSlug: role.slug,
          deniedPermissions: permCheck.deniedPermissions,
        },
      });
      throw new ForbiddenError(
        'Cannot invite a user with a role exceeding your own permissions',
        'PRIVILEGE_ESCALATION_DENIED'
      );
    }

    const existingUser = await UserModel.findOne({ email: input.email }).lean();
    if (existingUser) {
      const existingMembership = await StudioMembershipModel.findOne({
        studioId,
        userId: existingUser._id,
        status: mongoose.trusted({ $ne: 'removed' }),
      }).lean();
      if (existingMembership) {
        throw new ConflictError(
          'This user is already a member of this studio',
          'ALREADY_STUDIO_MEMBER'
        );
      }
    }

    await this.expireStaleInvitations(studioId);
    const existingPending = await TeamInvitationModel.findOne({
      studioId,
      email: input.email,
      status: 'pending',
    }).lean();
    if (existingPending) {
      throw new ConflictError(
        'A pending invitation already exists for this email',
        'INVITATION_ALREADY_PENDING'
      );
    }

    // Reconcile only if pre-Phase 3 quota document lacks an initialized counter
    const currentQuota = await StudioQuotaModel.findOne({ studioId }).select('usedTeamMembers').lean();
    if (currentQuota && currentQuota.usedTeamMembers === undefined) {
      await this.ensureQuotaInitialized(studioId);
    }

    // Atomic conditional quota reservation prevents concurrent invitations from exceeding maxTeamMembers
    const reservedQuota = await StudioQuotaModel.findOneAndUpdate(
      {
        studioId,
        $expr: mongoose.trusted({ $lt: ['$usedTeamMembers', '$maxTeamMembers'] }),
      },
      { $inc: { usedTeamMembers: 1 } },
      { new: true }
    );

    if (!reservedQuota) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'team.invitation.create',
        resourceType: 'invitation',
        outcome: 'denied',
        requestId,
        ipAddress,
        metadata: { targetEmail: input.email, reason: 'team_quota_exceeded' },
      });
      throw new AppError(
        403,
        'TEAM_QUOTA_EXCEEDED',
        'Team member quota reached. Please contact the platform administrator to increase your studio limit.'
      );
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

    let invitation: TeamInvitationDocument;
    try {
      invitation = await TeamInvitationModel.create({
        studioId,
        name: input.name.trim(),
        email: input.email,
        phone: input.phone,
        roleId: role._id,
        roleSlug: role.slug,
        tokenHash,
        status: 'pending',
        expiresAt,
        invitedBy: actor.id,
      });
    } catch (err: unknown) {
      // Roll back atomic quota reservation if duplicate pending invitation race occurred
      await StudioQuotaModel.updateOne(
        { studioId, usedTeamMembers: mongoose.trusted({ $gt: 0 }) },
        { $inc: { usedTeamMembers: -1 } }
      );
      if ((err as { code?: number })?.code === 11000) {
        throw new ConflictError(
          'A pending invitation already exists for this email',
          'INVITATION_ALREADY_PENDING'
        );
      }
      throw err;
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'team.invitation.create',
      resourceType: 'invitation',
      resourceId: String(invitation._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { targetEmail: invitation.email, roleSlug: role.slug },
    });

    const summary: TeamInvitationSummary = {
      id: String(invitation._id),
      studioId: String(invitation.studioId),
      name: invitation.name,
      email: invitation.email,
      phone: invitation.phone,
      roleId: String(role._id),
      roleSlug: role.slug,
      roleName: role.name,
      status: invitation.status,
      expiresAt: invitation.expiresAt.toISOString(),
      invitedByName: actor.name,
      createdAt: invitation.createdAt.toISOString(),
      updatedAt: invitation.updatedAt.toISOString(),
    };

    return {
      invitation: summary,
      ...(this.env.NODE_ENV !== 'production'
        ? {
            devInvitation: {
              token: rawToken,
              acceptUrl: `/accept-invitation?token=${rawToken}`,
            },
          }
        : {}),
    };
  }

  async resendInvitation(
    studioId: string,
    actor: AuthenticatedActor,
    invitationId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{
    invitation: TeamInvitationSummary;
    devInvitation?: { token: string; acceptUrl: string };
  }> {
    if (!mongoose.isValidObjectId(invitationId)) {
      throw new NotFoundError('Invitation not found', 'INVITATION_NOT_FOUND');
    }

    const invitation = await TeamInvitationModel.findOne({ _id: invitationId, studioId });
    if (!invitation) {
      throw new NotFoundError('Invitation not found', 'INVITATION_NOT_FOUND');
    }

    if (invitation.status !== 'pending') {
      throw new ConflictError(
        `Cannot resend an invitation with status "${invitation.status}"`,
        'INVITATION_NOT_PENDING'
      );
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    invitation.tokenHash = sha256Hex(rawToken);
    invitation.expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
    invitation.resentAt = new Date();
    await invitation.save();

    const role = await RoleModel.findById(invitation.roleId).lean();

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'team.invitation.resend',
      resourceType: 'invitation',
      resourceId: String(invitation._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { targetEmail: invitation.email },
    });

    return {
      invitation: {
        id: String(invitation._id),
        studioId: String(invitation.studioId),
        name: invitation.name,
        email: invitation.email,
        phone: invitation.phone,
        roleId: String(invitation.roleId),
        roleSlug: role?.slug ?? invitation.roleSlug,
        roleName: role?.name ?? invitation.roleSlug,
        status: invitation.status,
        expiresAt: invitation.expiresAt.toISOString(),
        invitedByName: actor.name,
        createdAt: invitation.createdAt.toISOString(),
        updatedAt: invitation.updatedAt.toISOString(),
      },
      ...(this.env.NODE_ENV !== 'production'
        ? {
            devInvitation: {
              token: rawToken,
              acceptUrl: `/accept-invitation?token=${rawToken}`,
            },
          }
        : {}),
    };
  }

  async revokeInvitation(
    studioId: string,
    actor: AuthenticatedActor,
    invitationId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<void> {
    if (!mongoose.isValidObjectId(invitationId)) {
      throw new NotFoundError('Invitation not found', 'INVITATION_NOT_FOUND');
    }

    const revoked = await TeamInvitationModel.findOneAndUpdate(
      { _id: invitationId, studioId, status: 'pending' },
      {
        $set: {
          status: 'revoked',
          revokedAt: new Date(),
          revokedBy: actor.id,
        },
      },
      { new: true }
    );

    if (!revoked) {
      const existing = await TeamInvitationModel.findOne({ _id: invitationId, studioId }).lean();
      if (!existing) {
        throw new NotFoundError('Invitation not found', 'INVITATION_NOT_FOUND');
      }
      throw new ConflictError(
        `Invitation is already "${existing.status}"`,
        'INVITATION_NOT_PENDING'
      );
    }

    await StudioQuotaModel.updateOne(
      { studioId, usedTeamMembers: mongoose.trusted({ $gt: 0 }) },
      { $inc: { usedTeamMembers: -1 } }
    );

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'team.invitation.revoke',
      resourceType: 'invitation',
      resourceId: String(revoked._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { targetEmail: revoked.email },
    });
  }

  async acceptInvitation(
    input: AcceptInvitationInput,
    ipAddress?: string,
    requestId?: string
  ): Promise<LoginResponseData> {
    const tokenHash = sha256Hex(input.token);
    const invitation = await TeamInvitationModel.findOne({ tokenHash });

    if (!invitation) {
      throw new NotFoundError('Invalid invitation token', 'INVITATION_INVALID');
    }
    if (invitation.status === 'revoked') {
      throw new AppError(410, 'INVITATION_REVOKED', 'This invitation has been revoked');
    }
    if (invitation.status === 'accepted') {
      throw new ConflictError('This invitation has already been used', 'INVITATION_ALREADY_USED');
    }
    if (invitation.status === 'expired' || invitation.expiresAt <= new Date()) {
      if (invitation.status === 'pending') {
        const flipped = await TeamInvitationModel.findOneAndUpdate(
          { _id: invitation._id, status: 'pending' },
          { $set: { status: 'expired' } }
        );
        if (flipped) {
          await StudioQuotaModel.updateOne(
            { studioId: invitation.studioId, usedTeamMembers: mongoose.trusted({ $gt: 0 }) },
            { $inc: { usedTeamMembers: -1 } }
          );
        }
      }
      throw new AppError(410, 'INVITATION_EXPIRED', 'This invitation has expired');
    }

    const studio = await StudioModel.findById(invitation.studioId).lean();
    if (!studio || studio.status !== 'active') {
      throw new ForbiddenError('Studio is suspended or inactive', 'STUDIO_SUSPENDED');
    }

    let user = await UserModel.findOne({ email: invitation.email });
    if (!user) {
      const passwordHash = await hashPassword(input.password);
      user = await UserModel.create({
        email: invitation.email,
        name: input.name?.trim() || invitation.name,
        phone: input.phone ?? invitation.phone,
        passwordHash,
        status: 'active',
        lastLoginAt: new Date(),
      });
    } else {
      // Existing multi-studio user must prove control of their existing password rather than allowing overwrite
      const matches = await verifyPassword(input.password, user.passwordHash);
      if (!matches) {
        throw new UnauthorizedError(
          'An account with this email already exists; enter your existing account password to accept this studio invitation.',
          'EXISTING_ACCOUNT_PASSWORD_MISMATCH'
        );
      }
      if (user.status !== 'active') {
        throw new ForbiddenError('User account is suspended', 'ACCOUNT_SUSPENDED');
      }
      if (needsPasswordRehash(user.passwordHash)) {
        user.passwordHash = await hashPassword(input.password);
      }
      user.lastLoginAt = new Date();
      await user.save();
    }

    // Atomically mark invitation accepted to prevent parallel replay
    const consumed = await TeamInvitationModel.findOneAndUpdate(
      { _id: invitation._id, status: 'pending' },
      {
        $set: {
          status: 'accepted',
          acceptedAt: new Date(),
          acceptedByUserId: user._id,
        },
      },
      { new: true }
    );

    if (!consumed) {
      throw new ConflictError('This invitation has already been used', 'INVITATION_ALREADY_USED');
    }

    const role = await RoleModel.findOne({
      _id: invitation.roleId,
      studioId: invitation.studioId,
    }).lean();
    const roleSlug = role?.slug ?? invitation.roleSlug;
    const permissions =
      role?.permissions ??
      SYSTEM_ROLE_DEFINITIONS[roleSlug as keyof typeof SYSTEM_ROLE_DEFINITIONS]?.permissions ??
      [];

    const membership = await StudioMembershipModel.findOneAndUpdate(
      { studioId: invitation.studioId, userId: user._id },
      {
        $set: {
          roleId: invitation.roleId,
          roleSlug,
          status: 'active',
          invitedBy: invitation.invitedBy,
          activatedAt: new Date(),
        },
        $unset: { removedAt: 1, removedBy: 1, suspendedAt: 1, suspendedBy: 1 },
      },
      { upsert: true, new: true }
    );

    await recordAudit({
      studioId: String(studio._id),
      actorType: 'studio_user',
      actorId: String(user._id),
      action: 'team.invitation.accept',
      resourceType: 'membership',
      resourceId: String(membership._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { roleSlug },
    });

    const familyId = crypto.randomUUID();
    const actor: AuthenticatedActor = {
      id: String(user._id),
      email: user.email,
      name: user.name,
      actorType: 'studio_user',
      studioId: String(studio._id),
      roleSlug,
      requiresEventAssignment:
        role?.requiresEventAssignment ?? !STUDIO_WIDE_EVENT_ROLE_SLUGS.includes(roleSlug),
      permissions: [...permissions],
    };

    const accessToken = signAccessToken(
      {
        sub: actor.id,
        actorType: actor.actorType,
        studioId: actor.studioId,
        roleSlug: actor.roleSlug,
      },
      this.env.JWT_ACCESS_SECRET,
      this.env.JWT_ACCESS_EXPIRES_IN
    );

    const refreshToken = signRefreshToken(
      {
        sub: actor.id,
        actorType: actor.actorType,
        studioId: actor.studioId,
        familyId,
      },
      this.env.JWT_REFRESH_SECRET,
      this.env.JWT_REFRESH_EXPIRES_IN
    );

    const refreshSeconds = parseDurationToSeconds(this.env.JWT_REFRESH_EXPIRES_IN, 7 * 86400);
    await RefreshTokenFamilyModel.create({
      familyId,
      actorId: actor.id,
      actorType: actor.actorType,
      studioId: actor.studioId,
      currentTokenHash: sha256Hex(refreshToken),
      revoked: false,
      expiresAt: new Date(Date.now() + refreshSeconds * 1000),
    });

    return {
      actor,
      tokens: {
        accessToken,
        refreshToken,
        expiresInSeconds: parseDurationToSeconds(this.env.JWT_ACCESS_EXPIRES_IN, 900),
      },
    };
  }

  private async verifyActorAuthorityOverMembership(
    studioId: string,
    actor: AuthenticatedActor,
    membership: StudioMembershipDocument,
    action: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<void> {
    if (String(membership.userId) === actor.id) {
      throw new ForbiddenError(
        'You cannot modify your own role, suspension, or membership status',
        'SELF_MODIFICATION_DENIED'
      );
    }

    const currentRole = await RoleModel.findById(membership.roleId).lean();
    if (currentRole) {
      const check = canAssignStudioRolePermissions(actor.permissions, currentRole.permissions);
      if (!check.allowed) {
        await recordAudit({
          studioId,
          actorType: actor.actorType,
          actorId: actor.id,
          action,
          resourceType: 'membership',
          resourceId: String(membership._id),
          outcome: 'denied',
          requestId,
          ipAddress,
          metadata: { reason: 'target_role_exceeds_actor_authority', targetRole: currentRole.slug },
        });
        throw new ForbiddenError(
          'Cannot manage a member whose role exceeds your own authority',
          'PRIVILEGE_ESCALATION_DENIED'
        );
      }
    }
  }

  private async ensureNotLastActiveStudioOwner(
    studioId: string,
    membership: StudioMembershipDocument
  ): Promise<void> {
    if (membership.roleSlug !== 'studio_owner' || membership.status !== 'active') {
      return;
    }
    const otherActiveOwners = await StudioMembershipModel.countDocuments({
      studioId,
      roleSlug: 'studio_owner',
      status: 'active',
      _id: mongoose.trusted({ $ne: membership._id }),
    });
    if (otherActiveOwners === 0) {
      throw new ConflictError(
        'Cannot modify or remove the last active Studio Owner. Assign another Studio Owner first.',
        'LAST_STUDIO_OWNER'
      );
    }
  }

  async updateMember(
    studioId: string,
    actor: AuthenticatedActor,
    memberId: string,
    input: UpdateTeamMemberInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<TeamMemberSummary> {
    if (!mongoose.isValidObjectId(memberId)) {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    const membership = await StudioMembershipModel.findOne({ _id: memberId, studioId });
    if (!membership || membership.status === 'removed') {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    const userUpdate: Record<string, unknown> = {};
    if (input.name !== undefined) userUpdate.name = input.name.trim();
    if (input.phone !== undefined) userUpdate.phone = input.phone;
    if (input.avatarUrl !== undefined) userUpdate.avatarUrl = input.avatarUrl;

    if (Object.keys(userUpdate).length > 0) {
      await UserModel.updateOne({ _id: membership.userId }, { $set: userUpdate });
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'team.member.update',
      resourceType: 'membership',
      resourceId: String(membership._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { updatedFields: Object.keys(userUpdate) },
    });

    const { member } = await this.getMember(studioId, memberId);
    return member;
  }

  async assignRole(
    studioId: string,
    actor: AuthenticatedActor,
    memberId: string,
    roleId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<TeamMemberSummary> {
    if (!mongoose.isValidObjectId(memberId)) {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }
    if (!mongoose.isValidObjectId(roleId)) {
      throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
    }

    const [membership, targetRole] = await Promise.all([
      StudioMembershipModel.findOne({ _id: memberId, studioId }),
      RoleModel.findOne({ _id: roleId, studioId }).lean(),
    ]);

    if (!membership || membership.status === 'removed') {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }
    if (!targetRole) {
      throw new NotFoundError('Role not found in this studio', 'ROLE_NOT_FOUND');
    }

    await this.verifyActorAuthorityOverMembership(
      studioId,
      actor,
      membership,
      'team.member.assign_role',
      requestId,
      ipAddress
    );

    const check = canAssignStudioRolePermissions(actor.permissions, targetRole.permissions);
    if (!check.allowed) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'team.member.assign_role',
        resourceType: 'membership',
        resourceId: String(membership._id),
        outcome: 'denied',
        requestId,
        ipAddress,
        metadata: {
          attemptedRole: targetRole.slug,
          deniedPermissions: check.deniedPermissions,
        },
      });
      throw new ForbiddenError(
        'Cannot assign a role containing permissions beyond your authority',
        'PRIVILEGE_ESCALATION_DENIED'
      );
    }

    if (membership.roleSlug === 'studio_owner' && targetRole.slug !== 'studio_owner') {
      await this.ensureNotLastActiveStudioOwner(studioId, membership);
    }

    const previousRoleSlug = membership.roleSlug;
    const previousRoleId = membership.roleId;
    membership.roleId = targetRole._id;
    membership.roleSlug = targetRole.slug;
    membership.assignedBy = new mongoose.Types.ObjectId(actor.id);
    await membership.save();

    if (previousRoleSlug === 'studio_owner' && targetRole.slug !== 'studio_owner') {
      const remainingActiveOwners = await StudioMembershipModel.countDocuments({
        studioId,
        roleSlug: 'studio_owner',
        status: 'active',
      });
      if (remainingActiveOwners === 0) {
        membership.roleId = previousRoleId;
        membership.roleSlug = previousRoleSlug;
        await membership.save();
        throw new ConflictError(
          'Cannot modify or remove the last active Studio Owner. Assign another Studio Owner first.',
          'LAST_STUDIO_OWNER'
        );
      }
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'team.member.assign_role',
      resourceType: 'membership',
      resourceId: String(membership._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { previousRoleSlug, newRoleSlug: targetRole.slug },
    });

    const { member } = await this.getMember(studioId, memberId);
    return member;
  }

  async suspendMember(
    studioId: string,
    actor: AuthenticatedActor,
    memberId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<TeamMemberSummary> {
    if (!mongoose.isValidObjectId(memberId)) {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    const membership = await StudioMembershipModel.findOne({ _id: memberId, studioId });
    if (!membership || membership.status === 'removed') {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    await this.verifyActorAuthorityOverMembership(
      studioId,
      actor,
      membership,
      'team.member.suspend',
      requestId,
      ipAddress
    );
    await this.ensureNotLastActiveStudioOwner(studioId, membership);

    const wasOwner = membership.roleSlug === 'studio_owner';
    membership.status = 'suspended';
    membership.suspendedAt = new Date();
    membership.suspendedBy = new mongoose.Types.ObjectId(actor.id);
    await membership.save();

    if (wasOwner) {
      const remainingActiveOwners = await StudioMembershipModel.countDocuments({
        studioId,
        roleSlug: 'studio_owner',
        status: 'active',
      });
      if (remainingActiveOwners === 0) {
        membership.status = 'active';
        membership.suspendedAt = undefined;
        membership.suspendedBy = undefined;
        await membership.save();
        throw new ConflictError(
          'Cannot modify or remove the last active Studio Owner. Assign another Studio Owner first.',
          'LAST_STUDIO_OWNER'
        );
      }
    }

    // Immediately revoke all active refresh-token families for this user in this studio
    await RefreshTokenFamilyModel.updateMany(
      { actorId: String(membership.userId), studioId, revoked: false },
      { $set: { revoked: true, revokedReason: 'member_suspended' } }
    );

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'team.member.suspend',
      resourceType: 'membership',
      resourceId: String(membership._id),
      outcome: 'success',
      requestId,
      ipAddress,
    });

    const { member } = await this.getMember(studioId, memberId);
    return member;
  }

  async activateMember(
    studioId: string,
    actor: AuthenticatedActor,
    memberId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<TeamMemberSummary> {
    if (!mongoose.isValidObjectId(memberId)) {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    const membership = await StudioMembershipModel.findOne({ _id: memberId, studioId });
    if (!membership || membership.status === 'removed') {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    await this.verifyActorAuthorityOverMembership(
      studioId,
      actor,
      membership,
      'team.member.activate',
      requestId,
      ipAddress
    );

    membership.status = 'active';
    membership.activatedAt = new Date();
    membership.suspendedAt = undefined;
    membership.suspendedBy = undefined;
    await membership.save();

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'team.member.activate',
      resourceType: 'membership',
      resourceId: String(membership._id),
      outcome: 'success',
      requestId,
      ipAddress,
    });

    const { member } = await this.getMember(studioId, memberId);
    return member;
  }

  async removeMember(
    studioId: string,
    actor: AuthenticatedActor,
    memberId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<void> {
    if (!mongoose.isValidObjectId(memberId)) {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    const membership = await StudioMembershipModel.findOne({ _id: memberId, studioId });
    if (!membership || membership.status === 'removed') {
      throw new NotFoundError('Team member not found', 'MEMBER_NOT_FOUND');
    }

    await this.verifyActorAuthorityOverMembership(
      studioId,
      actor,
      membership,
      'team.member.remove',
      requestId,
      ipAddress
    );
    await this.ensureNotLastActiveStudioOwner(studioId, membership);

    // Mark membership removed without deleting UserModel or other studio memberships
    const wasOwner = membership.roleSlug === 'studio_owner';
    membership.status = 'removed';
    membership.removedAt = new Date();
    membership.removedBy = new mongoose.Types.ObjectId(actor.id);
    await membership.save();

    if (wasOwner) {
      const remainingActiveOwners = await StudioMembershipModel.countDocuments({
        studioId,
        roleSlug: 'studio_owner',
        status: 'active',
      });
      if (remainingActiveOwners === 0) {
        membership.status = 'active';
        membership.removedAt = undefined;
        membership.removedBy = undefined;
        await membership.save();
        throw new ConflictError(
          'Cannot modify or remove the last active Studio Owner. Assign another Studio Owner first.',
          'LAST_STUDIO_OWNER'
        );
      }
    }

    await Promise.all([
      RefreshTokenFamilyModel.updateMany(
        { actorId: String(membership.userId), studioId, revoked: false },
        { $set: { revoked: true, revokedReason: 'member_removed' } }
      ),
      EventAssignmentModel.updateMany(
        { studioId, userId: membership.userId, status: 'active' },
        { $set: { status: 'removed', removedAt: new Date() } }
      ),
      StudioQuotaModel.updateOne(
        { studioId, usedTeamMembers: mongoose.trusted({ $gt: 0 }) },
        { $inc: { usedTeamMembers: -1 } }
      ),
      recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'team.member.remove',
        resourceType: 'membership',
        resourceId: String(membership._id),
        outcome: 'success',
        requestId,
        ipAddress,
      }),
    ]);
  }
}
