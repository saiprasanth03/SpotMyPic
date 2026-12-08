import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { getBrandingFromEnv, parseApiEnv } from '@spotmypic/configuration';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { PlatformAdminModel } from '../src/models/platformAdmin.model.js';
import { UserModel } from '../src/models/user.model.js';
import { StudioModel } from '../src/models/studio.model.js';
import { RoleModel } from '../src/models/role.model.js';
import { StudioMembershipModel } from '../src/models/studioMembership.model.js';
import { StudioQuotaModel } from '../src/models/studioQuota.model.js';
import { RetentionPolicyModel } from '../src/models/retentionPolicy.model.js';
import { RefreshTokenFamilyModel } from '../src/models/refreshTokenFamily.model.js';
import { AuditLogModel } from '../src/models/auditLog.model.js';
import crypto from 'node:crypto';
import { hashPassword, needsPasswordRehash, verifyPassword } from '../src/utils/password.js';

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

describe('Database Constraints, Password Hashing, Auth & Multi-Tenant Security', () => {
  it('hashes passwords with scrypt N=65536,r=8,p=1, unique salts, and transparently rehashes legacy hashes on login', async () => {
    const hash1 = await hashPassword('SameSecretPassword!99');
    const hash2 = await hashPassword('SameSecretPassword!99');

    expect(hash1).toMatch(/^scrypt\$65536\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
    expect(hash2).toMatch(/^scrypt\$65536\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
    expect(hash1).not.toBe(hash2);
    expect(needsPasswordRehash(hash1)).toBe(false);
    expect(await verifyPassword('SameSecretPassword!99', hash1)).toBe(true);
    expect(await verifyPassword('WrongPassword!99', hash1)).toBe(false);

    // Simulate legacy N=16384 password hash and verify transparent upgrade on login
    const legacySalt = crypto.randomBytes(16);
    const legacyDerived = crypto.scryptSync('LegacyPass!1234', legacySalt, 64, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const legacyHash = `scrypt$16384$8$1$${legacySalt.toString('hex')}$${legacyDerived.toString('hex')}`;
    expect(needsPasswordRehash(legacyHash)).toBe(true);

    await PlatformAdminModel.updateOne(
      { email: 'master@platform.test' },
      { $set: { passwordHash: legacyHash } }
    );
    const upgradeLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'master@platform.test',
      password: 'LegacyPass!1234',
    });
    expect(upgradeLogin.status).toBe(200);
    const updatedAdmin = await PlatformAdminModel.findOne({ email: 'master@platform.test' }).lean();
    expect(updatedAdmin?.passwordHash).toMatch(/^scrypt\$65536\$8\$1\$/);
  });

  it('rejects invalid credentials, missing auth, and expired access tokens', async () => {
    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'master@platform.test',
      password: 'WrongPassword123!',
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error.code).toBe('INVALID_CREDENTIALS');

    const unauth = await request(app).get('/api/v1/auth/me');
    expect(unauth.status).toBe(401);

    const expiredToken = jwt.sign(
      {
        sub: new mongoose.Types.ObjectId().toString(),
        actorType: 'platform_admin',
        studioId: null,
        roleSlug: 'master_super_admin',
        tokenType: 'access',
      },
      testEnv.JWT_ACCESS_SECRET,
      { expiresIn: -10, algorithm: 'HS256' }
    );

    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('TOKEN_INVALID');
  });

  it('revokes refresh session on logout and rejects subsequent refresh attempts', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'master@platform.test',
      password: 'MasterPass!12345',
    });
    const refreshToken = loginRes.body.data.tokens.refreshToken;

    const logoutRes = await request(app).post('/api/v1/auth/logout').send({ refreshToken });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.data.loggedOut).toBe(true);

    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken });
    expect(refreshAfterLogout.status).toBe(401);
    expect(refreshAfterLogout.body.error.code).toBe('TOKEN_REUSED');
  });

  it('enforces unique database constraints, Master Admin quota updates, and bidirectional Studio A <-> Studio B isolation', async () => {
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'master@platform.test',
      password: 'MasterPass!12345',
    });
    const adminToken = adminLogin.body.data.tokens.accessToken;

    const resA = await request(app)
      .post('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Studio Alpha',
        slug: 'studio-alpha',
        ownerName: 'Alpha Owner',
        ownerEmail: 'alpha@studio.test',
        ownerTemporaryPassword: 'AlphaPassword!123',
        quotas: { maxEvents: 12, maxTeamMembers: 8 },
      });
    expect(resA.status).toBe(201);
    const studioAId = resA.body.data.studio.id;
    expect(resA.body.data.studio.quotas.maxEvents).toBe(12);

    // Duplicate studio slug must be rejected
    const dupSlug = await request(app)
      .post('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Duplicate Alpha',
        slug: 'studio-alpha',
        ownerName: 'Dup Owner',
        ownerEmail: 'dup@studio.test',
        ownerTemporaryPassword: 'DupPassword!123',
      });
    expect(dupSlug.status).toBe(409);

    const resB = await request(app)
      .post('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Studio Beta',
        slug: 'studio-beta',
        ownerName: 'Beta Owner',
        ownerEmail: 'beta@studio.test',
        ownerTemporaryPassword: 'BetaPassword!123',
      });
    expect(resB.status).toBe(201);
    const studioBId = resB.body.data.studio.id;

    // Master Admin updates Studio A name & quotas
    const patchRes = await request(app)
      .patch(`/api/v1/admin/studios/${studioAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Studio Alpha Prime',
        quotas: { maxEvents: 40, maxDevices: 20 },
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.studio.name).toBe('Studio Alpha Prime');
    expect(patchRes.body.data.studio.quotas.maxEvents).toBe(40);
    expect(patchRes.body.data.studio.quotas.maxDevices).toBe(20);

    // Both owners log in
    const alphaLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alpha@studio.test',
      password: 'AlphaPassword!123',
    });
    const betaLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'beta@studio.test',
      password: 'BetaPassword!123',
    });
    const alphaToken = alphaLogin.body.data.tokens.accessToken;
    const betaToken = betaLogin.body.data.tokens.accessToken;

    // Bidirectional isolation
    expect(
      (
        await request(app)
          .get(`/api/v1/studio/${studioBId}/summary`)
          .set('Authorization', `Bearer ${alphaToken}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/v1/studio/${studioAId}/summary`)
          .set('Authorization', `Bearer ${betaToken}`)
      ).status
    ).toBe(403);

    // Studio users cannot register or mutate studios or escalate roles via admin endpoints
    expect(
      (
        await request(app)
          .post('/api/v1/admin/studios')
          .set('Authorization', `Bearer ${alphaToken}`)
          .send({
            name: 'Rogue Studio',
            slug: 'rogue-studio',
            ownerName: 'Rogue',
            ownerEmail: 'rogue@studio.test',
            ownerTemporaryPassword: 'RoguePassword!123',
          })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/studios/${studioAId}`)
          .set('Authorization', `Bearer ${alphaToken}`)
          .send({ quotas: { maxEvents: 9999 } })
      ).status
    ).toBe(403);

    // Verify studio/profile ignores forged query studioId and strictly returns authenticated studio
    const spoofedProfile = await request(app)
      .get(`/api/v1/studio/profile?studioId=${studioBId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(spoofedProfile.status).toBe(200);
    expect(spoofedProfile.body.data.studio.id).toBe(studioAId);

    // Suspend & reactivate lifecycle
    await request(app)
      .post(`/api/v1/admin/studios/${studioBId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      (
        await request(app)
          .get('/api/v1/studio/profile')
          .set('Authorization', `Bearer ${betaToken}`)
      ).status
    ).toBe(403);

    await request(app)
      .post(`/api/v1/admin/studios/${studioBId}/activate`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      (
        await request(app)
          .get('/api/v1/studio/profile')
          .set('Authorization', `Bearer ${betaToken}`)
      ).status
    ).toBe(200);

    // Verify audit logs, memberships, roles, and quotas exist in MongoDB
    const listRes = await request(app)
      .get('/api/v1/admin/studios?page=1&limit=20&search=Alpha')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].name).toBe('Studio Alpha Prime');

    const [auditCount, membershipCount, quotaCount] = await Promise.all([
      AuditLogModel.countDocuments({}),
      StudioMembershipModel.countDocuments({}),
      StudioQuotaModel.countDocuments({}),
    ]);
    expect(auditCount).toBeGreaterThanOrEqual(7);
    expect(membershipCount).toBe(2);
    expect(quotaCount).toBe(2);
  });
});
