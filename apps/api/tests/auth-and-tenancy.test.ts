import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { getBrandingFromEnv, parseApiEnv } from '@spotmypic/configuration';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { PlatformAdminModel } from '../src/models/platformAdmin.model.js';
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
  await mongoose.connect(mongoServer.getUri());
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

describe('API Auth, Master Admin Onboarding & Multi-Tenant Isolation', () => {
  it('serves health and centralized branding endpoints', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.data.status).toBe('ok');

    const branding = await request(app).get('/api/v1/branding');
    expect(branding.status).toBe(200);
    expect(branding.body.data.platformName).toBe('LuminaSync');
  });

  it('enforces refresh-token rotation and revokes token family on replay', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'master@platform.test',
      password: 'MasterPass!12345',
    });
    expect(loginRes.status).toBe(200);
    const firstRefresh = loginRes.body.data.tokens.refreshToken;

    const refreshRes1 = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: firstRefresh,
    });
    expect(refreshRes1.status).toBe(200);
    const secondRefresh = refreshRes1.body.data.tokens.refreshToken;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Replaying the already-rotated first refresh token must trigger reuse detection
    const replayRes = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: firstRefresh,
    });
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // Now even the second refresh token in the revoked family must be rejected
    const afterRevokeRes = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: secondRefresh,
    });
    expect(afterRevokeRes.status).toBe(401);
  });

  it('allows Master Admin to create Studio A & B and enforces strict tenant isolation', async () => {
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'master@platform.test',
      password: 'MasterPass!12345',
    });
    const adminToken = adminLogin.body.data.tokens.accessToken;

    const studioARes = await request(app)
      .post('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Studio Alpha',
        slug: 'studio-alpha',
        ownerName: 'Alpha Owner',
        ownerEmail: 'alpha@studio.test',
        ownerTemporaryPassword: 'AlphaPassword!123',
      });
    expect(studioARes.status).toBe(201);
    const studioAId = studioARes.body.data.studio.id;

    const studioBRes = await request(app)
      .post('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Studio Beta',
        slug: 'studio-beta',
        ownerName: 'Beta Owner',
        ownerEmail: 'beta@studio.test',
        ownerTemporaryPassword: 'BetaPassword!123',
      });
    expect(studioBRes.status).toBe(201);
    const studioBId = studioBRes.body.data.studio.id;

    // Studio A owner logs in
    const alphaLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alpha@studio.test',
      password: 'AlphaPassword!123',
    });
    expect(alphaLogin.status).toBe(200);
    const alphaToken = alphaLogin.body.data.tokens.accessToken;

    // Studio A owner cannot call Master Admin endpoints
    const forbiddenAdmin = await request(app)
      .get('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(forbiddenAdmin.status).toBe(403);

    // Studio A owner can read Studio A summary
    const ownSummary = await request(app)
      .get(`/api/v1/studio/${studioAId}/summary`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(ownSummary.status).toBe(200);
    expect(ownSummary.body.data.slug).toBe('studio-alpha');

    // Studio A owner is blocked from accessing Studio B
    const crossTenant = await request(app)
      .get(`/api/v1/studio/${studioBId}/summary`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(crossTenant.status).toBe(403);
    expect(crossTenant.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    // Suspending Studio A blocks Studio A access immediately
    const suspendRes = await request(app)
      .post(`/api/v1/admin/studios/${studioAId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(suspendRes.status).toBe(200);

    const blockedAfterSuspend = await request(app)
      .get('/api/v1/studio/profile')
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(blockedAfterSuspend.status).toBe(403);
    expect(blockedAfterSuspend.body.error.code).toBe('STUDIO_SUSPENDED');
  });
});
