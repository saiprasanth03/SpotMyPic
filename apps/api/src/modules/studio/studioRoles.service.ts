import mongoose from 'mongoose';
import {
  canAssignStudioRolePermissions,
  isProtectedSystemRole,
} from '@spotmypic/permissions';
import type {
  AuthenticatedActor,
  StudioRoleSummary,
  TeamMemberSummary,
} from '@spotmypic/shared-types';
import type { CreateRoleInput, RoleQuery, UpdateRoleInput } from '@spotmypic/validation';
import { RoleModel, type RoleDocument } from '../../models/role.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAudit } from '../../utils/audit.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { ensurePredefinedStudioRoles } from './studioRoles.bootstrap.js';

function slugifyRoleName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `custom_${base || 'role'}`;
}

function toRoleSummary(role: RoleDocument, assignedMemberCount: number): StudioRoleSummary {
  return {
    id: String(role._id),
    studioId: String(role.studioId),
    name: role.name,
    slug: role.slug,
    description: role.description,
    isSystem: role.isSystem,
    isProtected: role.isProtected || isProtectedSystemRole(role.slug),
    requiresEventAssignment: role.requiresEventAssignment,
    permissions: [...role.permissions],
    assignedMemberCount,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

export class StudioRolesService {
  async listRoles(studioId: string, query: RoleQuery): Promise<{ roles: StudioRoleSummary[] }> {
    await ensurePredefinedStudioRoles(studioId);

    const filter: Record<string, unknown> = { studioId: new mongoose.Types.ObjectId(studioId) };
    if (query.type === 'system') {
      filter.isSystem = true;
    } else if (query.type === 'custom') {
      filter.isSystem = false;
    }
    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = mongoose.trusted([{ name: regex }, { description: regex }, { slug: regex }]);
    }

    const [roles, counts] = await Promise.all([
      RoleModel.find(filter).sort({ isSystem: -1, name: 1 }).lean(),
      StudioMembershipModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        {
          $match: {
            studioId: new mongoose.Types.ObjectId(studioId),
            status: { $in: ['active', 'suspended'] },
          },
        },
        { $group: { _id: '$roleId', count: { $sum: 1 } } },
      ]),
    ]);

    const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
    return {
      roles: roles.map((r) =>
        toRoleSummary(r as unknown as RoleDocument, countMap.get(String(r._id)) ?? 0)
      ),
    };
  }

  async getRole(
    studioId: string,
    roleId: string
  ): Promise<{ role: StudioRoleSummary; assignedMembers: TeamMemberSummary[] }> {
    await ensurePredefinedStudioRoles(studioId);
    if (!mongoose.isValidObjectId(roleId)) {
      throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
    }

    const role = await RoleModel.findOne({ _id: roleId, studioId }).lean();
    if (!role) {
      throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
    }

    const memberships = await StudioMembershipModel.find({
      studioId,
      roleId: role._id,
      status: mongoose.trusted({ $in: ['active', 'suspended'] }),
    }).lean();

    const userIds = memberships.map((m) => m.userId);
    const users =
      userIds.length === 0
        ? []
        : await UserModel.find({ _id: mongoose.trusted({ $in: userIds }) }).lean();
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const assignedMembers: TeamMemberSummary[] = memberships
      .map((m) => {
        const u = userMap.get(String(m.userId));
        if (!u) return null;
        return {
          id: String(m._id),
          userId: String(u._id),
          studioId: String(m.studioId),
          name: u.name,
          email: u.email,
          phone: u.phone,
          avatarUrl: u.avatarUrl,
          roleId: String(role._id),
          roleSlug: role.slug,
          roleName: role.name,
          status: m.status,
          invitationStatus: 'accepted' as const,
          lastLoginAt: u.lastLoginAt?.toISOString(),
          createdAt: m.createdAt.toISOString(),
          updatedAt: m.updatedAt.toISOString(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      role: toRoleSummary(role as unknown as RoleDocument, assignedMembers.length),
      assignedMembers,
    };
  }

  async createRole(
    studioId: string,
    actor: AuthenticatedActor,
    input: CreateRoleInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<StudioRoleSummary> {
    await ensurePredefinedStudioRoles(studioId);

    const actorMembership = await StudioMembershipModel.findOne({
      studioId,
      userId: actor.id,
      status: 'active',
    }).lean();
    const actorRole = actorMembership
      ? await RoleModel.findById(actorMembership.roleId).lean()
      : null;

    let permissions = [...new Set(input.permissions)];
    let clonedRequiresEventAssignment: boolean | undefined;
    if (input.cloneFromRoleId) {
      if (!mongoose.isValidObjectId(input.cloneFromRoleId)) {
        throw new NotFoundError('Source role to clone was not found', 'ROLE_NOT_FOUND');
      }
      const sourceRole = await RoleModel.findOne({
        _id: input.cloneFromRoleId,
        studioId,
      }).lean();
      if (!sourceRole) {
        throw new NotFoundError('Source role to clone was not found', 'ROLE_NOT_FOUND');
      }
      clonedRequiresEventAssignment = sourceRole.requiresEventAssignment;
      if (permissions.length === 0) {
        permissions = [...sourceRole.permissions];
      }
    }

    const effectiveRequiresEventAssignment =
      input.requiresEventAssignment ?? clonedRequiresEventAssignment ?? false;

    if (actorRole?.requiresEventAssignment && !effectiveRequiresEventAssignment) {
      throw new ForbiddenError(
        'Event-scoped roles cannot create unrestricted studio-wide custom roles.',
        'PRIVILEGE_ESCALATION_DENIED'
      );
    }

    const check = canAssignStudioRolePermissions(actor.permissions, permissions);
    if (!check.allowed) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'roles.create',
        resourceType: 'role',
        outcome: 'denied',
        requestId,
        ipAddress,
        metadata: {
          attemptedName: input.name,
          deniedPermissions: check.deniedPermissions,
        },
      });
      throw new ForbiddenError(
        `Cannot assign restricted or unauthorized permissions: ${check.deniedPermissions.join(', ')}`,
        'PRIVILEGE_ESCALATION_DENIED'
      );
    }

    const normalizedName = input.name.trim().toLowerCase();
    const existingByName = await RoleModel.findOne({ studioId, normalizedName }).lean();
    if (existingByName) {
      throw new ConflictError('A role with this name already exists in this studio', 'ROLE_NAME_EXISTS');
    }

    let slug = slugifyRoleName(input.name);
    const existingSlug = await RoleModel.findOne({ studioId, slug }).lean();
    if (existingSlug) {
      slug = `${slug}_${Date.now().toString(36).slice(-4)}`;
    }

    try {
      const role = await RoleModel.create({
        studioId,
        name: input.name.trim(),
        normalizedName,
        slug,
        description: input.description?.trim(),
        isSystem: false,
        isProtected: false,
        requiresEventAssignment: effectiveRequiresEventAssignment,
        permissions,
        createdBy: actor.id,
      });

      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'roles.create',
        resourceType: 'role',
        resourceId: String(role._id),
        outcome: 'success',
        requestId,
        ipAddress,
        metadata: { name: role.name, slug: role.slug, permissionCount: permissions.length },
      });

      return toRoleSummary(role, 0);
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        throw new ConflictError(
          'A role with this name already exists in this studio',
          'ROLE_NAME_EXISTS'
        );
      }
      throw err;
    }
  }

  async updateRole(
    studioId: string,
    actor: AuthenticatedActor,
    roleId: string,
    input: UpdateRoleInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<StudioRoleSummary> {
    if (!mongoose.isValidObjectId(roleId)) {
      throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
    }

    const role = await RoleModel.findOne({ _id: roleId, studioId });
    if (!role) {
      throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
    }

    if (role.isSystem || role.isProtected || isProtectedSystemRole(role.slug)) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'roles.update',
        resourceType: 'role',
        resourceId: roleId,
        outcome: 'denied',
        requestId,
        ipAddress,
        metadata: { reason: 'protected_system_role' },
      });
      throw new ForbiddenError('Protected system roles cannot be modified', 'PROTECTED_SYSTEM_ROLE');
    }

    // Actor cannot edit a custom role that already holds permissions outside their authority
    const currentCheck = canAssignStudioRolePermissions(actor.permissions, role.permissions);
    if (!currentCheck.allowed) {
      throw new ForbiddenError(
        'Cannot modify a role containing permissions beyond your authority',
        'PRIVILEGE_ESCALATION_DENIED'
      );
    }

    if (input.permissions !== undefined) {
      const uniquePerms = [...new Set(input.permissions)];
      const permCheck = canAssignStudioRolePermissions(actor.permissions, uniquePerms);
      if (!permCheck.allowed) {
        await recordAudit({
          studioId,
          actorType: actor.actorType,
          actorId: actor.id,
          action: 'roles.update',
          resourceType: 'role',
          resourceId: roleId,
          outcome: 'denied',
          requestId,
          ipAddress,
          metadata: { deniedPermissions: permCheck.deniedPermissions },
        });
        throw new ForbiddenError(
          `Cannot assign restricted or unauthorized permissions: ${permCheck.deniedPermissions.join(', ')}`,
          'PRIVILEGE_ESCALATION_DENIED'
        );
      }
      role.permissions = uniquePerms;
    }

    if (input.name !== undefined) {
      const normalizedName = input.name.trim().toLowerCase();
      if (normalizedName !== role.normalizedName) {
        const dup = await RoleModel.findOne({
          studioId,
          normalizedName,
          _id: mongoose.trusted({ $ne: role._id }),
        }).lean();
        if (dup) {
          throw new ConflictError(
            'A role with this name already exists in this studio',
            'ROLE_NAME_EXISTS'
          );
        }
        role.name = input.name.trim();
        role.normalizedName = normalizedName;
      }
    }

    if (input.description !== undefined) {
      role.description = input.description.trim();
    }
    if (input.requiresEventAssignment !== undefined) {
      if (input.requiresEventAssignment === false) {
        const actorMembership = await StudioMembershipModel.findOne({
          studioId,
          userId: actor.id,
          status: 'active',
        }).lean();
        const actorRole = actorMembership
          ? await RoleModel.findById(actorMembership.roleId).lean()
          : null;
        if (actorRole?.requiresEventAssignment) {
          throw new ForbiddenError(
            'Event-scoped roles cannot remove event-assignment restrictions from custom roles.',
            'PRIVILEGE_ESCALATION_DENIED'
          );
        }
      }
      role.requiresEventAssignment = input.requiresEventAssignment;
    }

    await role.save();

    const assignedCount = await StudioMembershipModel.countDocuments({
      studioId,
      roleId: role._id,
      status: mongoose.trusted({ $in: ['active', 'suspended'] }),
    });

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'roles.update',
      resourceType: 'role',
      resourceId: String(role._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { name: role.name, permissionCount: role.permissions.length },
    });

    return toRoleSummary(role, assignedCount);
  }

  async deleteRole(
    studioId: string,
    actor: AuthenticatedActor,
    roleId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<void> {
    if (!mongoose.isValidObjectId(roleId)) {
      throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
    }

    const role = await RoleModel.findOne({ _id: roleId, studioId });
    if (!role) {
      throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
    }

    if (role.isSystem || role.isProtected || isProtectedSystemRole(role.slug)) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'roles.delete',
        resourceType: 'role',
        resourceId: roleId,
        outcome: 'denied',
        requestId,
        ipAddress,
        metadata: { reason: 'protected_system_role' },
      });
      throw new ForbiddenError('Protected system roles cannot be deleted', 'PROTECTED_SYSTEM_ROLE');
    }

    const assignedCount = await StudioMembershipModel.countDocuments({
      studioId,
      roleId: role._id,
      status: mongoose.trusted({ $in: ['active', 'suspended', 'invited'] }),
    });

    if (assignedCount > 0) {
      throw new ConflictError(
        `Cannot delete role "${role.name}" while ${assignedCount} team member(s) are assigned to it. Reassign those members first.`,
        'ROLE_IN_USE'
      );
    }

    await RoleModel.deleteOne({ _id: role._id, studioId });

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'roles.delete',
      resourceType: 'role',
      resourceId: String(role._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { name: role.name, slug: role.slug },
    });
  }
}
