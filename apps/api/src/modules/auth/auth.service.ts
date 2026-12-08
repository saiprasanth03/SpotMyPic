import crypto from 'node:crypto';
import type { ApiEnvConfig } from '@spotmypic/configuration';
import { STUDIO_WIDE_EVENT_ROLE_SLUGS, SYSTEM_ROLE_DEFINITIONS } from '@spotmypic/permissions';
import type { AuthenticatedActor, LoginResponseData } from '@spotmypic/shared-types';
import type { LoginInput } from '@spotmypic/validation';
import { PlatformAdminModel } from '../../models/platformAdmin.model.js';
import { UserModel } from '../../models/user.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { RoleModel } from '../../models/role.model.js';
import { RefreshTokenFamilyModel } from '../../models/refreshTokenFamily.model.js';
import { AuditLogModel } from '../../models/auditLog.model.js';
import { ForbiddenError, UnauthorizedError } from '../../utils/errors.js';
import { hashPassword, needsPasswordRehash, sha256Hex, verifyPassword } from '../../utils/password.js';
import {
  parseDurationToSeconds,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../utils/jwt.js';

export class AuthService {
  private readonly env: ApiEnvConfig;

  constructor(env: ApiEnvConfig) {
    this.env = env;
  }

  private async issueSession(actor: AuthenticatedActor): Promise<LoginResponseData> {
    const familyId = crypto.randomUUID();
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

  async login(input: LoginInput, ipAddress?: string): Promise<LoginResponseData> {
    const ipHash = ipAddress ? sha256Hex(ipAddress) : undefined;

    if (!input.studioSlug) {
      const admin = await PlatformAdminModel.findOne({ email: input.email });
      if (admin) {
        const valid = await verifyPassword(input.password, admin.passwordHash);
        if (!valid) {
          await AuditLogModel.create({
            studioId: null,
            actorType: 'platform_admin',
            actorId: String(admin._id),
            action: 'auth.login',
            resourceType: 'platform_admin',
            resourceId: String(admin._id),
            outcome: 'denied',
            ipAddressHash: ipHash,
          });
          throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
        }
        if (admin.status !== 'active') {
          throw new ForbiddenError('Administrator account is suspended', 'ACCOUNT_SUSPENDED');
        }
        if (needsPasswordRehash(admin.passwordHash)) {
          admin.passwordHash = await hashPassword(input.password);
        }
        admin.lastLoginAt = new Date();
        await admin.save();

        const roleDef = SYSTEM_ROLE_DEFINITIONS[admin.roleSlug];
        const actor: AuthenticatedActor = {
          id: String(admin._id),
          email: admin.email,
          name: admin.name,
          actorType: 'platform_admin',
          studioId: null,
          roleSlug: admin.roleSlug,
          permissions: [...roleDef.permissions],
        };

        await AuditLogModel.create({
          studioId: null,
          actorType: 'platform_admin',
          actorId: actor.id,
          action: 'auth.login',
          resourceType: 'platform_admin',
          resourceId: actor.id,
          outcome: 'success',
          ipAddressHash: ipHash,
        });

        return this.issueSession(actor);
      }
    }

    const user = await UserModel.findOne({ email: input.email });
    if (!user) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      await AuditLogModel.create({
        studioId: null,
        actorType: 'studio_user',
        actorId: String(user._id),
        action: 'auth.login',
        resourceType: 'user',
        resourceId: String(user._id),
        outcome: 'denied',
        ipAddressHash: ipHash,
      });
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.status !== 'active') {
      throw new ForbiddenError('User account is suspended', 'ACCOUNT_SUSPENDED');
    }

    let targetStudio = null;
    if (input.studioSlug) {
      targetStudio = await StudioModel.findOne({ slug: input.studioSlug });
      if (!targetStudio) {
        throw new UnauthorizedError('Invalid studio or credentials', 'INVALID_CREDENTIALS');
      }
    }

    const membershipQuery: Record<string, unknown> = {
      userId: user._id,
      status: 'active',
    };
    if (targetStudio) {
      membershipQuery.studioId = targetStudio._id;
    }

    const membership = await StudioMembershipModel.findOne(membershipQuery);
    if (!membership) {
      throw new ForbiddenError('No active studio membership found', 'NO_ACTIVE_MEMBERSHIP');
    }

    const studio = targetStudio ?? (await StudioModel.findById(membership.studioId));
    if (!studio) {
      throw new ForbiddenError('Studio not found', 'STUDIO_NOT_FOUND');
    }
    if (studio.status !== 'active') {
      throw new ForbiddenError('Studio is currently suspended or archived', 'STUDIO_SUSPENDED');
    }

    const role = await RoleModel.findById(membership.roleId).lean();
    const permissions = role
      ? role.permissions
      : SYSTEM_ROLE_DEFINITIONS[membership.roleSlug as keyof typeof SYSTEM_ROLE_DEFINITIONS]
          ?.permissions ?? [];

    if (needsPasswordRehash(user.passwordHash)) {
      user.passwordHash = await hashPassword(input.password);
    }
    user.lastLoginAt = new Date();
    await user.save();

    const actor: AuthenticatedActor = {
      id: String(user._id),
      email: user.email,
      name: user.name,
      actorType: 'studio_user',
      studioId: String(studio._id),
      roleSlug: membership.roleSlug,
      requiresEventAssignment:
        role?.requiresEventAssignment ??
        !STUDIO_WIDE_EVENT_ROLE_SLUGS.includes(membership.roleSlug),
      permissions: [...permissions],
    };

    await AuditLogModel.create({
      studioId: String(studio._id),
      actorType: 'studio_user',
      actorId: actor.id,
      action: 'auth.login',
      resourceType: 'user',
      resourceId: actor.id,
      outcome: 'success',
      ipAddressHash: ipHash,
    });

    return this.issueSession(actor);
  }

  async refresh(refreshToken: string): Promise<LoginResponseData> {
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken, this.env.JWT_REFRESH_SECRET);
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token', 'TOKEN_INVALID');
    }

    const family = await RefreshTokenFamilyModel.findOne({ familyId: payload.familyId });
    if (!family || family.revoked) {
      throw new UnauthorizedError('Refresh session has been revoked', 'TOKEN_REUSED');
    }

    const presentedHash = sha256Hex(refreshToken);
    if (presentedHash !== family.currentTokenHash) {
      // Reuse of a previously rotated token detected -> revoke entire token family
      family.revoked = true;
      family.revokedReason = 'token_reuse_detected';
      await family.save();
      throw new UnauthorizedError(
        'Refresh token reuse detected; session revoked',
        'TOKEN_REUSE_DETECTED'
      );
    }

    let actor: AuthenticatedActor;
    if (family.actorType === 'platform_admin') {
      const admin = await PlatformAdminModel.findById(family.actorId).lean();
      if (!admin || admin.status !== 'active') {
        throw new UnauthorizedError('Platform administrator inactive');
      }
      const roleDef = SYSTEM_ROLE_DEFINITIONS[admin.roleSlug];
      actor = {
        id: String(admin._id),
        email: admin.email,
        name: admin.name,
        actorType: 'platform_admin',
        studioId: null,
        roleSlug: admin.roleSlug,
        permissions: [...roleDef.permissions],
      };
    } else if (family.actorType === 'studio_user' && family.studioId) {
      const [user, studio, membership] = await Promise.all([
        UserModel.findById(family.actorId).lean(),
        StudioModel.findById(family.studioId).lean(),
        StudioMembershipModel.findOne({
          userId: family.actorId,
          studioId: family.studioId,
          status: 'active',
        }).lean(),
      ]);

      if (!user || user.status !== 'active' || !membership) {
        throw new UnauthorizedError('User or membership inactive');
      }
      if (!studio || studio.status !== 'active') {
        throw new ForbiddenError('Studio is suspended or inactive', 'STUDIO_SUSPENDED');
      }
      const role = await RoleModel.findById(membership.roleId).lean();
      const permissions = role
        ? role.permissions
        : SYSTEM_ROLE_DEFINITIONS[membership.roleSlug as keyof typeof SYSTEM_ROLE_DEFINITIONS]
            ?.permissions ?? [];

      actor = {
        id: String(user._id),
        email: user.email,
        name: user.name,
        actorType: 'studio_user',
        studioId: String(studio._id),
        roleSlug: membership.roleSlug,
        requiresEventAssignment:
          role?.requiresEventAssignment ??
          !STUDIO_WIDE_EVENT_ROLE_SLUGS.includes(membership.roleSlug),
        permissions: [...permissions],
      };
    } else {
      throw new UnauthorizedError('Unsupported refresh session');
    }

    const nextAccessToken = signAccessToken(
      {
        sub: actor.id,
        actorType: actor.actorType,
        studioId: actor.studioId,
        roleSlug: actor.roleSlug,
      },
      this.env.JWT_ACCESS_SECRET,
      this.env.JWT_ACCESS_EXPIRES_IN
    );

    const nextRefreshToken = signRefreshToken(
      {
        sub: actor.id,
        actorType: actor.actorType,
        studioId: actor.studioId,
        familyId: family.familyId,
      },
      this.env.JWT_REFRESH_SECRET,
      this.env.JWT_REFRESH_EXPIRES_IN
    );

    const refreshSeconds = parseDurationToSeconds(this.env.JWT_REFRESH_EXPIRES_IN, 7 * 86400);
    family.currentTokenHash = sha256Hex(nextRefreshToken);
    family.expiresAt = new Date(Date.now() + refreshSeconds * 1000);
    await family.save();

    return {
      actor,
      tokens: {
        accessToken: nextAccessToken,
        refreshToken: nextRefreshToken,
        expiresInSeconds: parseDurationToSeconds(this.env.JWT_ACCESS_EXPIRES_IN, 900),
      },
    };
  }

  async logout(refreshToken: string): Promise<void> {
    try {
      const payload = verifyRefreshToken(refreshToken, this.env.JWT_REFRESH_SECRET);
      await RefreshTokenFamilyModel.updateOne(
        { familyId: payload.familyId },
        { $set: { revoked: true, revokedReason: 'user_logout' } }
      );
    } catch {
      // Logout is idempotent even if token is already expired/invalid
    }
  }
}
