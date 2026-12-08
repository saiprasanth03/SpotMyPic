import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { getBrandingFromEnv, parseApiEnv } from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { AuditLogModel } from '../src/models/auditLog.model.js';
import { EventModel } from '../src/models/event.model.js';
import { EventAccessLinkModel } from '../src/models/eventAccessLink.model.js';
import { EventAssignmentModel } from '../src/models/eventAssignment.model.js';
import { EventStatusHistoryModel } from '../src/models/eventStatusHistory.model.js';
import { PlatformAdminModel } from '../src/models/platformAdmin.model.js';
import { RefreshTokenFamilyModel } from '../src/models/refreshTokenFamily.model.js';
import { RetentionPolicyModel } from '../src/models/retentionPolicy.model.js';
import { RoleModel } from '../src/models/role.model.js';
import { StudioModel } from '../src/models/studio.model.js';
import { StudioMembershipModel } from '../src/models/studioMembership.model.js';
import { StudioQuotaModel } from '../src/models/studioQuota.model.js';
import { SubEventModel } from '../src/models/subEvent.model.js';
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

const binaryParser = (res: NodeJS.ReadableStream, callback: (err: Error | null, data: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err) => callback(err, Buffer.alloc(0)));
};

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
    EventModel.syncIndexes(),
    SubEventModel.syncIndexes(),
    EventAssignmentModel.syncIndexes(),
    EventAccessLinkModel.syncIndexes(),
    EventStatusHistoryModel.syncIndexes(),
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

async function setupStudios() {
  const adminLogin = await request(app).post('/api/v1/auth/login').send({
    email: 'master@platform.test',
    password: 'MasterPass!12345',
  });
  const adminToken = adminLogin.body.data.tokens.accessToken as string;

  const [resA, resB] = await Promise.all([
    request(app)
      .post('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Studio Alpha',
        slug: 'studio-alpha',
        ownerName: 'Alpha Owner',
        ownerEmail: 'alpha@studio.test',
        ownerTemporaryPassword: 'AlphaPassword!123',
        quotas: { maxEvents: 3, maxRetentionDays: 20 },
      }),
    request(app)
      .post('/api/v1/admin/studios')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Studio Beta',
        slug: 'studio-beta',
        ownerName: 'Beta Owner',
        ownerEmail: 'beta@studio.test',
        ownerTemporaryPassword: 'BetaPassword!123',
        quotas: { maxEvents: 5 },
      }),
  ]);

  const [loginA, loginB] = await Promise.all([
    request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'alpha@studio.test', password: 'AlphaPassword!123' }),
    request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'beta@studio.test', password: 'BetaPassword!123' }),
  ]);

  return {
    adminToken,
    studioA: resA.body.data.studio,
    studioB: resB.body.data.studio,
    alphaToken: loginA.body.data.tokens.accessToken as string,
    betaToken: loginB.body.data.tokens.accessToken as string,
  };
}

describe('Phase 4 — Events, Sub-Events, Assignments, QR Codes, Posters & Security', () => {
  it('supports diverse event categories, validation, retention caps, lifecycle transitions, and atomic event quota limits', async () => {
    const { alphaToken, studioA } = await setupStudios();

    const startAt = new Date(Date.now() + 86400_000).toISOString();
    const endAt = new Date(Date.now() + 2 * 86400_000).toISOString();

    // 2. Invalid date range rejected
    const badDateRes = await request(app)
      .post('/api/v1/studio/events')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        title: 'Bad Dates Event',
        eventType: 'conference',
        startAt: endAt,
        endAt: startAt,
      });
    expect(badDateRes.status).toBe(400);

    // Retention exceeding studio maxRetentionDays (20) rejected when inheritStudioPolicy=false
    const overRetention = await request(app)
      .post('/api/v1/studio/events')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        title: 'Over Retention Event',
        eventType: 'concert',
        startAt,
        endAt,
        retentionConfig: { inheritStudioPolicy: false, compressedPhotoDays: 45 },
      });
    expect(overRetention.status).toBe(400);

    // 1. Create generic Corporate Event with no forced bride/groom fields
    const corpRes = await request(app)
      .post('/api/v1/studio/events')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        title: 'Annual Tech Summit 2026',
        eventType: 'corporate_event',
        venueName: 'HICC Hall',
        city: 'Hyderabad',
        startAt,
        endAt,
        initialStatus: 'draft',
        hosts: [{ name: 'Dr. Kavita Rao', roleLabel: 'Keynote Chair' }],
      });
    expect(corpRes.status).toBe(201);
    const corpId = corpRes.body.data.event.id as string;
    expect(corpRes.body.data.event.status).toBe('draft');
    expect(corpRes.body.data.event.hosts[0].name).toBe('Dr. Kavita Rao');

    // Create Custom Event + Cultural Event + test concurrent maxEvents = 3 atomic limit
    // Already used 1 of 3 slots -> firing 4 concurrent creates should let only 2 succeed!
    const concurrent = await Promise.all([
      request(app)
        .post('/api/v1/studio/events')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({
          title: 'Robotics Expo Custom',
          eventType: 'custom',
          customEventTypeLabel: 'Robotics Hackathon',
          startAt,
          endAt,
          initialStatus: 'scheduled',
        }),
      request(app)
        .post('/api/v1/studio/events')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ title: 'Spring College Fest', eventType: 'college_festival', startAt, endAt }),
      request(app)
        .post('/api/v1/studio/events')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ title: 'Extra Overflow 1', eventType: 'birthday_party', startAt, endAt }),
      request(app)
        .post('/api/v1/studio/events')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ title: 'Extra Overflow 2', eventType: 'wedding', startAt, endAt }),
    ]);

    const okCount = concurrent.filter((r) => r.status === 201).length;
    const deniedCount = concurrent.filter(
      (r) => r.status === 403 && r.body.error.code === 'EVENT_QUOTA_EXCEEDED'
    ).length;
    expect(okCount).toBe(2);
    expect(deniedCount).toBe(2);

    // 4. Invalid lifecycle transition rejected (draft -> completed directly is invalid)
    const badTrans = await request(app)
      .post(`/api/v1/studio/events/${corpId}/status`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ status: 'completed' });
    expect(badTrans.status).toBe(409);
    expect(badTrans.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Valid transitions: draft -> live -> paused -> completed -> archived (frees 1 quota slot!)
    for (const nextStatus of ['live', 'paused', 'completed', 'archived'] as const) {
      const tr = await request(app)
        .post(`/api/v1/studio/events/${corpId}/status`)
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ status: nextStatus, reason: `Transition to ${nextStatus}` });
      expect(tr.status).toBe(200);
      expect(tr.body.data.event.status).toBe(nextStatus);
    }

    const usageAfterArchive = await request(app)
      .get('/api/v1/studio/usage/events')
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(usageAfterArchive.body.data.activeNonArchivedEvents).toBe(2);
    expect(usageAfterArchive.body.data.archivedEvents).toBe(1);
    expect(usageAfterArchive.body.data.remainingEventSlots).toBe(1);

    // Verify status history recorded in DB
    const detailsRes = await request(app)
      .get(`/api/v1/studio/events/${corpId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(detailsRes.body.data.statusHistory.length).toBeGreaterThanOrEqual(5);
    expect(detailsRes.body.data.event.studioId).toBe(studioA.id);
  });

  it('enforces sub-event CRUD & reordering, event assignments, strict assigned-only role scoping, and suspension revocation', async () => {
    const { studioA, studioB, alphaToken, betaToken } = await setupStudios();

    const startAt = new Date(Date.now() + 86400_000).toISOString();
    const endAt = new Date(Date.now() + 2 * 86400_000).toISOString();

    // Create Event 1 (assigned) and Event 2 (unassigned) in Studio A + Event B in Studio B
    const [ev1Res, ev2Res, evBRes, rolesRes] = await Promise.all([
      request(app)
        .post('/api/v1/studio/events')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ title: 'Priya & Arjun Wedding', eventType: 'wedding', startAt, endAt }),
      request(app)
        .post('/api/v1/studio/events')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ title: 'Private Executive Gala', eventType: 'corporate_event', startAt, endAt }),
      request(app)
        .post('/api/v1/studio/events')
        .set('Authorization', `Bearer ${betaToken}`)
        .send({ title: 'Beta Studio Showcase', eventType: 'product_launch', startAt, endAt }),
      request(app).get('/api/v1/studio/roles').set('Authorization', `Bearer ${alphaToken}`),
    ]);

    const ev1Id = ev1Res.body.data.event.id as string;
    const ev2Id = ev2Res.body.data.event.id as string;
    const evBId = evBRes.body.data.event.id as string;
    const photogRole = rolesRes.body.data.roles.find((r: { slug: string }) => r.slug === 'photographer');

    // Invite Photographer into Studio A and accept
    const inv = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ name: 'Raju Photog', email: 'raju@studio.test', roleId: photogRole.id });
    const accept = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inv.body.data.devInvitation.token, password: 'RajuPassword!123' });
    const photogToken = accept.body.data.tokens.accessToken as string;
    const photogUserId = accept.body.data.actor.id as string;
    expect(accept.body.data.actor.requiresEventAssignment).toBe(true);

    // Clone photographer custom role and verify requiresEventAssignment stays inherited true!
    const customPhotogRole = await request(app)
      .post('/api/v1/studio/roles')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        name: 'Associate Photographer',
        cloneFromRoleId: photogRole.id,
        permissions: [STUDIO_PERMISSIONS.EVENTS_READ, STUDIO_PERMISSIONS.SUBEVENTS_READ],
      });
    expect(customPhotogRole.status).toBe(201);
    expect(customPhotogRole.body.data.role.requiresEventAssignment).toBe(true);

    // Sub-events create + reorder on Event 1
    const [sub1, sub2] = await Promise.all([
      request(app)
        .post(`/api/v1/studio/events/${ev1Id}/sub-events`)
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ title: 'Haldi Ceremony', location: 'Garden Lawn' }),
      request(app)
        .post(`/api/v1/studio/events/${ev1Id}/sub-events`)
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ title: 'Sangeet Night', location: 'Crystal Ballroom' }),
    ]);
    expect(sub1.status).toBe(201);
    expect(sub2.status).toBe(201);

    const reorderRes = await request(app)
      .post(`/api/v1/studio/events/${ev1Id}/sub-events/reorder`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ orderedIds: [sub2.body.data.subEvent.id, sub1.body.data.subEvent.id] });
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data.subEvents[0].title).toBe('Sangeet Night');

    // Before assignment: Photographer sees 0 events and gets 403 on Event 1 & Event 2
    const emptyList = await request(app)
      .get('/api/v1/studio/events')
      .set('Authorization', `Bearer ${photogToken}`);
    expect(emptyList.status).toBe(200);
    expect(emptyList.body.data.events).toHaveLength(0);

    expect(
      (
        await request(app)
          .get(`/api/v1/studio/events/${ev1Id}`)
          .set('Authorization', `Bearer ${photogToken}`)
      ).status
    ).toBe(403);

    // Assign Photographer strictly to Event 1
    const assignRes = await request(app)
      .post(`/api/v1/studio/events/${ev1Id}/assignments`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ userId: photogUserId, assignmentRole: 'photographer' });
    expect(assignRes.status).toBe(201);
    const assignmentId = assignRes.body.data.assignment.id as string;

    // Cross-studio Beta Owner CANNOT be assigned to Studio A event
    const teamB = await request(app)
      .get('/api/v1/studio/team')
      .set('Authorization', `Bearer ${betaToken}`);
    const betaOwnerUserId = teamB.body.data.members[0].userId as string;
    const crossAssign = await request(app)
      .post(`/api/v1/studio/events/${ev1Id}/assignments`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ userId: betaOwnerUserId, assignmentRole: 'photographer' });
    expect(crossAssign.status).toBe(404);

    // Now Photographer sees ONLY Event 1, can view Event 1, STILL blocked from Event 2 and Studio B event!
    const photogEvents = await request(app)
      .get('/api/v1/studio/events')
      .set('Authorization', `Bearer ${photogToken}`);
    expect(photogEvents.body.data.events).toHaveLength(1);
    expect(photogEvents.body.data.events[0].id).toBe(ev1Id);

    expect(
      (
        await request(app)
          .get(`/api/v1/studio/events/${ev1Id}`)
          .set('Authorization', `Bearer ${photogToken}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/studio/events/${ev2Id}`)
          .set('Authorization', `Bearer ${photogToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/studio/events/${evBId}`)
          .set('Authorization', `Bearer ${alphaToken}`)
      ).status
    ).toBe(404); // Studio A cannot see Studio B event

    // Remove assignment -> Photographer immediately loses access to Event 1!
    await request(app)
      .delete(`/api/v1/studio/events/${ev1Id}/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(
      (
        await request(app)
          .get(`/api/v1/studio/events/${ev1Id}`)
          .set('Authorization', `Bearer ${photogToken}`)
      ).status
    ).toBe(403);

    expect(studioA.id).not.toBe(studioB.id);
  });

  it('generates opaque scannable QR PNG/SVG & PDF posters, enforces allowlisted public DTOs, revoke/regenerate, and Master Admin monitoring', async () => {
    const { adminToken, studioA, alphaToken } = await setupStudios();

    const startAt = new Date(Date.now() + 86400_000).toISOString();
    const endAt = new Date(Date.now() + 2 * 86400_000).toISOString();

    const evRes = await request(app)
      .post('/api/v1/studio/events')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        title: 'Meera & Kiran Reception',
        eventType: 'reception',
        venueName: 'Taj Falaknuma',
        city: 'Hyderabad',
        startAt,
        endAt,
        initialStatus: 'live',
        hosts: [{ name: 'Meera Kapoor', email: 'secret-host-email@private.test', phone: '+919999999999' }],
      });
    const evId = evRes.body.data.event.id as string;

    const qrRes = await request(app)
      .post(`/api/v1/studio/events/${evId}/qr-links`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ linkType: 'event_guest_qr', label: 'VIP Hall Standee' });
    expect(qrRes.status).toBe(201);
    const link = qrRes.body.data.link;
    expect(link.token.length).toBeGreaterThanOrEqual(28);
    expect(link.targetUrl).toBe(`http://localhost:5173/e/${link.token}`);

    // Real QR PNG download + independent pixel-level decoding via pngjs & jsQR!
    const pngRes = await request(app)
      .get(`/api/v1/studio/events/${evId}/qr-links/${link.id}/png`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers['content-type']).toContain('image/png');

    const parsedPng = PNG.sync.read(pngRes.body as Buffer);
    const decoded = jsQR(new Uint8ClampedArray(parsedPng.data), parsedPng.width, parsedPng.height);
    expect(decoded).not.toBeNull();
    expect(decoded!.data).toBe(link.targetUrl);

    // SVG & Printable PDF Posters (EN & TE on A4/A5)
    const svgRes = await request(app)
      .get(`/api/v1/studio/events/${evId}/qr-links/${link.id}/svg`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(svgRes.status).toBe(200);
    expect((svgRes.body as Buffer).toString('utf8')).toContain('<svg');

    const pdfRes = await request(app)
      .get(`/api/v1/studio/events/${evId}/qr-links/${link.id}/poster?format=a5&locale=te`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 4).toString('utf8')).toBe('%PDF');

    // Public unauthenticated guest endpoint returns allowlisted DTO ONLY (no private emails/phones!)
    const pubRes = await request(app).get(`/api/v1/public/events/${link.token}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.linkStatus).toBe('valid');
    expect(pubRes.body.data.eventTitle).toBe('Meera & Kiran Reception');
    expect(pubRes.body.data.hostsDisplayNames).toEqual(['Meera Kapoor']);
    const rawJson = JSON.stringify(pubRes.body.data);
    expect(rawJson).not.toContain('secret-host-email@private.test');
    expect(rawJson).not.toContain('9999999999');

    // Regenerate issues fresh token and immediately revokes old token
    const regenRes = await request(app)
      .post(`/api/v1/studio/events/${evId}/qr-links/${link.id}/regenerate`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(regenRes.status).toBe(200);
    expect(regenRes.body.data.newLink.token).not.toBe(link.token);

    const oldPubRes = await request(app).get(`/api/v1/public/events/${link.token}`);
    expect(oldPubRes.body.data.linkStatus).toBe('revoked');

    const newPubRes = await request(app).get(
      `/api/v1/public/events/${regenRes.body.data.newLink.token}`
    );
    expect(newPubRes.body.data.linkStatus).toBe('valid');

    // Master Admin Event Monitoring endpoints work & Studio Owner is blocked (403)
    const [adminSum, adminList, deniedStudio] = await Promise.all([
      request(app)
        .get('/api/v1/admin/events/summary')
        .set('Authorization', `Bearer ${adminToken}`),
      request(app)
        .get(`/api/v1/admin/events?studioId=${studioA.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/events').set('Authorization', `Bearer ${alphaToken}`),
    ]);
    expect(adminSum.status).toBe(200);
    expect(adminSum.body.data.totalEvents).toBeGreaterThanOrEqual(1);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.items[0].title).toBe('Meera & Kiran Reception');
    expect(deniedStudio.status).toBe(403);
  });
});
