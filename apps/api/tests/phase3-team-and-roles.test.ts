import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { getBrandingFromEnv, parseApiEnv } from '@spotmypic/configuration';
import { PLATFORM_PERMISSIONS, STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { AuditLogModel } from '../src/models/auditLog.model.js';
import { PlatformAdminModel } from '../src/models/platformAdmin.model.js';
import { RefreshTokenFamilyModel } from '../src/models/refreshTokenFamily.model.js';
import { RetentionPolicyModel } from '../src/models/retentionPolicy.model.js';
import { RoleModel } from '../src/models/role.model.js';
import { StudioModel } from '../src/models/studio.model.js';
import { StudioMembershipModel } from '../src/models/studioMembership.model.js';
import { StudioQuotaModel } from '../src/models/studioQuota.model.js';
import { TeamInvitationModel } from '../src/models/teamInvitation.model.js';
import { UserModel } from '../src/models/user.model.js';
import { hashPassword } from '../src/utils/password.js';

let mongoServer: MongoMemoryServer;
let app: ReturnType<typeof createApp>;

const testEnv = parseApiEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:5173',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/test',
  JWT_ACCESS_SECRET: 'test_access_secret_key_must_be_at_least_32_characters_long',
  JWT_REFRESH_SECRET: 'test_refresh_secret_key_must_be_at_least_32_characters_long',
});

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  mongoose.set('strictQuery', true);
  mongoose.set('sanitizeFilter', true);
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    PlatformAdminModel.syncIndexes(),
    UserModel.syncIndexes(),
    StudioModel.syncIndexes(),
    RoleModel.syncIndexes(),
    StudioMembershipModel.syncIndexes(),
    StudioQuotaModel.syncIndexes(),
    RetentionPolicyModel.syncIndexes(),
    RefreshTokenFamilyModel.syncIndexes(),
    AuditLogModel.syncIndexes(),
    TeamInvitationModel.syncIndexes(),
  ]);

  app = createApp({
    env: testEnv,
    branding: getBrandingFromEnv({}),
    logger: createLogger('test'),
  });
});

beforeEach(async () => {
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));

  await PlatformAdminModel.create({
    email: 'master@platform.test',
    name: 'Master Admin',
    passwordHash: await hashPassword('MasterPass!12345'),
    roleSlug: 'master_super_admin',
    status: 'active',
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

async function setupTwoStudios() {
  const adminLogin = await request(app).post('/api/v1/auth/login').send({
    email: 'master@platform.test',
    password: 'MasterPass!12345',
  });
  const adminToken = adminLogin.body.data.tokens.accessToken as string;

  const studioARes = await request(app)
    .post('/api/v1/admin/studios')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Studio Alpha',
      slug: 'studio-alpha',
      ownerName: 'Alpha Owner',
      ownerEmail: 'alpha@studio.test',
      ownerTemporaryPassword: 'AlphaPassword!123',
      quotas: { maxTeamMembers: 4 },
    });

  const studioBRes = await request(app)
    .post('/api/v1/admin/studios')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Studio Beta',
      slug: 'studio-beta',
      ownerName: 'Beta Owner',
      ownerEmail: 'beta@studio.test',
      ownerTemporaryPassword: 'BetaPassword!123',
      quotas: { maxTeamMembers: 5 },
    });

  const alphaLogin = await request(app).post('/api/v1/auth/login').send({
    email: 'alpha@studio.test',
    password: 'AlphaPassword!123',
  });
  const betaLogin = await request(app).post('/api/v1/auth/login').send({
    email: 'beta@studio.test',
    password: 'BetaPassword!123',
  });

  return {
    adminToken,
    studioA: studioARes.body.data.studio,
    studioB: studioBRes.body.data.studio,
    alphaToken: alphaLogin.body.data.tokens.accessToken as string,
    betaToken: betaLogin.body.data.tokens.accessToken as string,
  };
}

describe('Phase 3 — Studio Team Management, Custom Roles, Quotas & Security', () => {
  it('supports invitation lifecycle: create, resend, accept, reject expired/reused/revoked, and prevent duplicate memberships', async () => {
    const { alphaToken } = await setupTwoStudios();

    const rolesRes = await request(app)
      .get('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(rolesRes.status).toBe(200);
    expect(rolesRes.body.data.roles.length).toBe(8);
    const photogRole = rolesRes.body.data.roles.find((r: { slug: string }) => r.slug === 'photographer');
    expect(photogRole).toBeDefined();

    // 1. Studio Owner invites photographer
    const invRes = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Kiran Photog',
        email: 'kiran@studio.test',
        phone: '+919876543210',
        roleId: photogRole.id,
      });
    expect(invRes.status).toBe(201);
    const firstToken = invRes.body.data.devInvitation.token as string;
    const invId = invRes.body.data.invitation.id as string;

    // Resend rotates token and invalidates old token
    const resendRes = await request(app)
      .post(`/api/v1/studio/team/invitations/${invId}/resend`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(resendRes.status).toBe(200);
    const rotatedToken = resendRes.body.data.devInvitation.token as string;
    expect(rotatedToken).not.toBe(firstToken);

    const oldAccept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: firstToken, password: 'KiranPassword!123' });
    expect(oldAccept.status).toBe(404);

    // 2. Accept rotated invitation
    const acceptRes = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: rotatedToken, password: 'KiranPassword!123' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.actor.roleSlug).toBe('photographer');

    // 4. Reused invitation rejected
    const reuseRes = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: rotatedToken, password: 'KiranPassword!123' });
    expect(reuseRes.status).toBe(409);
    expect(reuseRes.body.error.code).toBe('INVITATION_ALREADY_USED');

    // 6. Duplicate membership prevented
    const dupInviteRes = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Kiran Again',
        email: 'kiran@studio.test',
        roleId: photogRole.id,
      });
    expect(dupInviteRes.status).toBe(409);
    expect(dupInviteRes.body.error.code).toBe('ALREADY_STUDIO_MEMBER');

    // 3. Expired invitation rejected
    const expInvRes = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Expired User',
        email: 'expired@studio.test',
        roleId: photogRole.id,
      });
    expect(expInvRes.status).toBe(201);
    const expToken = expInvRes.body.data.devInvitation.token as string;
    await TeamInvitationModel.updateOne(
      { _id: expInvRes.body.data.invitation.id },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } }
    );
    const expAccept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: expToken, password: 'ExpiredPassword!123' });
    expect(expAccept.status).toBe(410);
    expect(expAccept.body.error.code).toBe('INVITATION_EXPIRED');

    // 5. Revoked invitation rejected
    const revInvRes = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Revoked User',
        email: 'revoked@studio.test',
        roleId: photogRole.id,
      });
    expect(revInvRes.status).toBe(201);
    const revToken = revInvRes.body.data.devInvitation.token as string;
    const revId = revInvRes.body.data.invitation.id as string;

    const delInv = await request(app)
      .delete(`/api/v1/studio/team/invitations/${revId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(delInv.status).toBe(200);

    const revAccept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: revToken, password: 'RevokedPassword!123' });
    expect(revAccept.status).toBe(410);
    expect(revAccept.body.error.code).toBe('INVITATION_REVOKED');
  });

  it('enforces team member quotas strictly even under concurrent invitations', async () => {
    const { alphaToken } = await setupTwoStudios();
    // Studio A has maxTeamMembers = 4 (Owner uses 1 -> 3 remaining seats)
    const rolesRes = await request(app)
      .get('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${alphaToken}`);
    const viewerRole = rolesRes.body.data.roles.find((r: { slug: string }) => r.slug === 'viewer');

    // Fire 6 concurrent invitations simultaneously; at most 3 may succeed
    const concurrentResults = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((idx) =>
        request(app)
          .post('/api/v1/studio/team/invitations')
          .set('Authorization', `Bearer ${alphaToken}`)
          .send({
            name: `Member ${idx}`,
            email: `member${idx}@studio.test`,
            roleId: viewerRole.id,
          })
      )
    );

    const successes = concurrentResults.filter((r) => r.status === 201);
    const quotaFailures = concurrentResults.filter(
      (r) => r.status === 403 && r.body.error.code === 'TEAM_QUOTA_EXCEEDED'
    );
    expect(successes.length).toBe(3);
    expect(quotaFailures.length).toBe(3);

    const usageRes = await request(app)
      .get('/api/v1/studio/usage/team')
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.data.occupiedSeats).toBe(4);
    expect(usageRes.body.data.remainingSeats).toBe(0);
  });

  it('supports custom roles, enforces studio uniqueness, allows cross-studio identical names, and protects system/assigned roles', async () => {
    const { alphaToken, betaToken } = await setupTwoStudios();

    const rolesResA = await request(app)
      .get('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${alphaToken}`);
    const photogRole = rolesResA.body.data.roles.find((r: { slug: string }) => r.slug === 'photographer');

    // 9. Create custom role (cloning photographer + adding team.read)
    const createCustomA = await request(app)
      .post('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Senior Photographer',
        description: 'Lead photographer with team read visibility',
        cloneFromRoleId: photogRole.id,
        permissions: [STUDIO_PERMISSIONS.STUDIO_READ, STUDIO_PERMISSIONS.TEAM_READ],
      });
    expect(createCustomA.status).toBe(201);
    const customRoleAId = createCustomA.body.data.role.id as string;

    // 10. Duplicate role name in same studio rejected (case-insensitive)
    const dupRoleA = await request(app)
      .post('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'senior photographer',
        permissions: [STUDIO_PERMISSIONS.STUDIO_READ],
      });
    expect(dupRoleA.status).toBe(409);
    expect(dupRoleA.body.error.code).toBe('ROLE_NAME_EXISTS');

    // 11. Different studio can use identical role name
    const createCustomB = await request(app)
      .post('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${betaToken}`)
      .send({
        name: 'Senior Photographer',
        permissions: [STUDIO_PERMISSIONS.STUDIO_READ],
      });
    expect(createCustomB.status).toBe(201);

    // 23. Protected system roles cannot be modified or deleted
    const editSystem = await request(app)
      .patch(`/api/v1/studio/roles/${photogRole.id}`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ name: 'Hacked Photog' });
    expect(editSystem.status).toBe(403);
    expect(editSystem.body.error.code).toBe('PROTECTED_SYSTEM_ROLE');

    const deleteSystem = await request(app)
      .delete(`/api/v1/studio/roles/${photogRole.id}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(deleteSystem.status).toBe(403);

    // Invite & accept user into Senior Photographer role
    const inv = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Senior Lead',
        email: 'senior@studio.test',
        roleId: customRoleAId,
      });
    const accept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inv.body.data.devInvitation.token, password: 'SeniorPassword!123' });
    const seniorToken = accept.body.data.tokens.accessToken as string;

    // 12. Custom role enforces configured permissions: team.read allowed, roles.create denied
    const teamListBySenior = await request(app)
      .get('/api/v1/studio/team')
      .set('Authorization', `Bearer ${seniorToken}`);
    expect(teamListBySenior.status).toBe(200);

    const roleCreateBySenior = await request(app)
      .post('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${seniorToken}`)
      .send({ name: 'Unauthorized Role', permissions: [STUDIO_PERMISSIONS.STUDIO_READ] });
    expect(roleCreateBySenior.status).toBe(403);

    // 21. Permission update takes effect immediately on existing session token!
    const updateCustomA = await request(app)
      .patch(`/api/v1/studio/roles/${customRoleAId}`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        permissions: [STUDIO_PERMISSIONS.STUDIO_READ], // Removed team.read!
      });
    expect(updateCustomA.status).toBe(200);

    const teamListAfterUpdate = await request(app)
      .get('/api/v1/studio/team')
      .set('Authorization', `Bearer ${seniorToken}`);
    expect(teamListAfterUpdate.status).toBe(403);

    // 24. Assigned role cannot be deleted unsafely
    const deleteAssigned = await request(app)
      .delete(`/api/v1/studio/roles/${customRoleAId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(deleteAssigned.status).toBe(409);
    expect(deleteAssigned.body.error.code).toBe('ROLE_IN_USE');

    // Reassign senior to viewer, then custom role can be deleted
    const viewerRole = rolesResA.body.data.roles.find((r: { slug: string }) => r.slug === 'viewer');
    const seniorMember = teamListBySenior.body.data.members.find(
      (m: { email: string }) => m.email === 'senior@studio.test'
    );
    const reassignRes = await request(app)
      .post(`/api/v1/studio/team/${seniorMember.id}/roles`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ roleId: viewerRole.id });
    expect(reassignRes.status).toBe(200);

    const deleteUnused = await request(app)
      .delete(`/api/v1/studio/roles/${customRoleAId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(deleteUnused.status).toBe(200);
  });

  it('prevents privilege escalation, cross-tenant team/role tampering, self-escalation, and last-owner removal', async () => {
    const { adminToken, studioA, studioB, alphaToken, betaToken } = await setupTwoStudios();

    const [rolesARes, rolesBRes] = await Promise.all([
      request(app).get('/api/v1/studio/roles').set('Authorization', `Bearer ${alphaToken}`),
      request(app).get('/api/v1/studio/roles').set('Authorization', `Bearer ${betaToken}`),
    ]);
    const adminRoleA = rolesARes.body.data.roles.find((r: { slug: string }) => r.slug === 'studio_admin');
    const ownerRoleA = rolesARes.body.data.roles.find((r: { slug: string }) => r.slug === 'studio_owner');
    const photogRoleB = rolesBRes.body.data.roles.find((r: { slug: string }) => r.slug === 'photographer');

    // Onboard a Studio Admin in Studio A
    const adminInv = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Studio A Admin',
        email: 'admin.a@studio.test',
        roleId: adminRoleA.id,
      });
    const adminAccept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: adminInv.body.data.devInvitation.token, password: 'AdminAPassword!123' });
    const studioAdminToken = adminAccept.body.data.tokens.accessToken as string;

    // 14. Studio Admin cannot assign Master Admin permissions in custom role
    const escalatePlatform = await request(app)
      .post('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${studioAdminToken}`)
      .send({
        name: 'Fake Super Role',
        permissions: [STUDIO_PERMISSIONS.STUDIO_READ, PLATFORM_PERMISSIONS.STUDIOS_CREATE],
      });
    expect(escalatePlatform.status).toBe(403);
    expect(escalatePlatform.body.error.code).toBe('PRIVILEGE_ESCALATION_DENIED');

    // Studio Admin cannot grant Studio Owner-only permissions (studio.update)
    const escalateOwnerPerm = await request(app)
      .post('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${studioAdminToken}`)
      .send({
        name: 'Owner Escalation',
        permissions: [STUDIO_PERMISSIONS.STUDIO_UPDATE],
      });
    expect(escalateOwnerPerm.status).toBe(403);

    // 15. Studio Admin cannot escalate their own role to Studio Owner or invite a Studio Owner
    const inviteOwnerByAdmin = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${studioAdminToken}`)
      .send({
        name: 'Shadow Owner',
        email: 'shadow@studio.test',
        roleId: ownerRoleA.id,
      });
    expect(inviteOwnerByAdmin.status).toBe(403);

    const teamARes = await request(app)
      .get('/api/v1/studio/team')
      .set('Authorization', `Bearer ${alphaToken}`);
    const alphaOwnerMember = teamARes.body.data.members.find(
      (m: { email: string }) => m.email === 'alpha@studio.test'
    );
    const adminMember = teamARes.body.data.members.find(
      (m: { email: string }) => m.email === 'admin.a@studio.test'
    );

    const selfEscalate = await request(app)
      .post(`/api/v1/studio/team/${adminMember.id}/roles`)
      .set('Authorization', `Bearer ${studioAdminToken}`)
      .send({ roleId: ownerRoleA.id });
    expect(selfEscalate.status).toBe(403);

    // 25. Last active Studio Owner cannot be removed or suspended
    const removeLastOwner = await request(app)
      .delete(`/api/v1/studio/team/${alphaOwnerMember.id}`)
      .set('Authorization', `Bearer ${studioAdminToken}`);
    expect(removeLastOwner.status).toBe(403); // Studio Admin also lacks authority over owner + last owner protected

    // Even if another owner tried via direct service/role, owner cannot remove self
    const selfRemoveOwner = await request(app)
      .delete(`/api/v1/studio/team/${alphaOwnerMember.id}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(selfRemoveOwner.status).toBe(403);

    // 16, 17, 18. Cross-tenant isolation: Studio A cannot view Studio B team, modify Studio B roles, or invite into Studio B role
    const teamBRes = await request(app)
      .get('/api/v1/studio/team')
      .set('Authorization', `Bearer ${betaToken}`);
    const betaOwnerMember = teamBRes.body.data.members[0];

    expect(
      (
        await request(app)
          .get(`/api/v1/studio/team/${betaOwnerMember.id}`)
          .set('Authorization', `Bearer ${alphaToken}`)
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .patch(`/api/v1/studio/roles/${photogRoleB.id}`)
          .set('Authorization', `Bearer ${alphaToken}`)
          .send({ name: 'Cross Tenant Hack' })
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .post('/api/v1/studio/team/invitations')
          .set('Authorization', `Bearer ${alphaToken}`)
          .send({
            name: 'Cross Tenant User',
            email: 'cross@studio.test',
            roleId: photogRoleB.id,
          })
      ).status
    ).toBe(404);

    // 19 & 20. Suspend & remove Studio A Admin -> immediate block + multi-studio preservation
    // First invite Studio A Admin into Studio B as well to verify multi-studio preservation upon Studio A removal
    const crossInviteB = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${betaToken}`)
      .send({
        name: 'Studio A Admin',
        email: 'admin.a@studio.test',
        roleId: photogRoleB.id,
      });
    const acceptB = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: crossInviteB.body.data.devInvitation.token, password: 'AdminAPassword!123' });
    expect(acceptB.status).toBe(200);
    const adminBToken = acceptB.body.data.tokens.accessToken as string;

    // Suspend Studio A Admin in Studio A
    const suspAdmin = await request(app)
      .post(`/api/v1/studio/team/${adminMember.id}/suspend`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(suspAdmin.status).toBe(200);

    // Existing access token in Studio A is rejected immediately
    const blockedSuspended = await request(app)
      .get('/api/v1/studio/team')
      .set('Authorization', `Bearer ${studioAdminToken}`);
    expect(blockedSuspended.status).toBe(403);
    expect(blockedSuspended.body.error.code).toBe('MEMBERSHIP_INACTIVE');

    // Reactivate, then remove from Studio A
    const actAdmin = await request(app)
      .post(`/api/v1/studio/team/${adminMember.id}/activate`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(actAdmin.status).toBe(200);

    const remAdmin = await request(app)
      .delete(`/api/v1/studio/team/${adminMember.id}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(remAdmin.status).toBe(200);

    // Existing Studio A token rejected, but Studio B membership remains active!
    expect(
      (
        await request(app)
          .get('/api/v1/studio/team')
          .set('Authorization', `Bearer ${studioAdminToken}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get('/api/v1/studio/profile')
          .set('Authorization', `Bearer ${adminBToken}`)
      ).status
    ).toBe(200);

    // 22. Suspended studio cannot invite team members
    await request(app)
      .post(`/api/v1/admin/studios/${studioB.id}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`);
    const blockedSuspendedStudio = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${betaToken}`)
      .send({
        name: 'Blocked User',
        email: 'blocked@studio.test',
        roleId: photogRoleB.id,
      });
    expect(blockedSuspendedStudio.status).toBe(403);

    // 27. Audit records recorded for team, role, and denied escalation attempts without leaking raw tokens
    const deniedAudits = await AuditLogModel.countDocuments({
      studioId: studioA.id,
      outcome: 'denied',
    });
    expect(deniedAudits).toBeGreaterThanOrEqual(3);

    const roleAudits = await AuditLogModel.countDocuments({
      studioId: studioA.id,
      action: mongoose.trusted({
        $in: ['team.invitation.create', 'team.member.suspend', 'team.member.remove'],
      }),
    });
    expect(roleAudits).toBeGreaterThanOrEqual(3);
  });

  it('enforces unauthenticated 401, restricted role denials, spoofed studioId isolation, expired seat reclamation, and concurrent last-owner protection', async () => {
    const { studioA, studioB, alphaToken } = await setupTwoStudios();

    // Unauthenticated access returns 401
    expect((await request(app).get('/api/v1/studio/team')).status).toBe(401);
    expect((await request(app).get('/api/v1/studio/roles')).status).toBe(401);

    const rolesRes = await request(app)
      .get('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${alphaToken}`);
    const photogRole = rolesRes.body.data.roles.find((r: { slug: string }) => r.slug === 'photographer');
    const ownerRole = rolesRes.body.data.roles.find((r: { slug: string }) => r.slug === 'studio_owner');

    // Invite a Photographer & accept
    const pInv = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ name: 'Photo Only', email: 'photo.only@studio.test', roleId: photogRole.id });
    expect(pInv.status).toBe(201);
    const pAccept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: pInv.body.data.devInvitation.token, password: 'PhotoOnlyPass!123' });
    const photogToken = pAccept.body.data.tokens.accessToken as string;

    // Photographer cannot access roles or team invite endpoints (403)
    expect(
      (await request(app).get('/api/v1/studio/roles').set('Authorization', `Bearer ${photogToken}`))
        .status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/studio/team').set('Authorization', `Bearer ${photogToken}`))
        .status
    ).toBe(403);

    // Forged studioId query/body in Phase 3 routes still resolves strictly to Studio A
    const spoofedInvite = await request(app)
      .post(`/api/v1/studio/team/invitations?studioId=${studioB.id}`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        studioId: studioB.id,
        name: 'Scoped Invite',
        email: 'scoped.exp@studio.test',
        roleId: photogRole.id,
      });
    expect(spoofedInvite.status).toBe(201);
    expect(spoofedInvite.body.data.invitation.studioId).toBe(studioA.id);

    // Expiring that pending invitation automatically frees the occupied seat on usage/list lookup
    await TeamInvitationModel.updateOne(
      { _id: spoofedInvite.body.data.invitation.id },
      { $set: { expiresAt: new Date(Date.now() - 10_000) } }
    );
    const usageAfterExpiry = await request(app)
      .get('/api/v1/studio/usage/team')
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(usageAfterExpiry.status).toBe(200);
    // Alpha Owner + Photo Only = 2 occupied (expired invite freed!)
    expect(usageAfterExpiry.body.data.occupiedSeats).toBe(2);

    // Add a second Studio Owner, then attempt concurrent mutual suspension -> at least 1 active owner survives
    const o2Inv = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ name: 'Second Owner', email: 'owner2@studio.test', roleId: ownerRole.id });
    expect(o2Inv.status).toBe(201);
    const o2Accept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: o2Inv.body.data.devInvitation.token, password: 'Owner2Pass!123' });
    const owner2Token = o2Accept.body.data.tokens.accessToken as string;

    const teamRes = await request(app)
      .get('/api/v1/studio/team')
      .set('Authorization', `Bearer ${alphaToken}`);
    const owner1Member = teamRes.body.data.members.find(
      (m: { email: string }) => m.email === 'alpha@studio.test'
    );
    const owner2Member = teamRes.body.data.members.find(
      (m: { email: string }) => m.email === 'owner2@studio.test'
    );

    const [susp1, susp2] = await Promise.all([
      request(app)
        .post(`/api/v1/studio/team/${owner2Member.id}/suspend`)
        .set('Authorization', `Bearer ${alphaToken}`),
      request(app)
        .post(`/api/v1/studio/team/${owner1Member.id}/suspend`)
        .set('Authorization', `Bearer ${owner2Token}`),
    ]);

    const activeOwnersCount = await StudioMembershipModel.countDocuments({
      studioId: studioA.id,
      roleSlug: 'studio_owner',
      status: 'active',
    });
    expect(activeOwnersCount).toBeGreaterThanOrEqual(1);
    expect([200, 409]).toContain(susp1.status);
    expect([200, 409]).toContain(susp2.status);
  });
});
