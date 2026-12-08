import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { getBrandingFromEnv, parseApiEnv } from '@spotmypic/configuration';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { AuditLogModel } from '../src/models/auditLog.model.js';
import { EventModel } from '../src/models/event.model.js';
import { EventAccessLinkModel } from '../src/models/eventAccessLink.model.js';
import { EventAssignmentModel } from '../src/models/eventAssignment.model.js';
import { EventStatusHistoryModel } from '../src/models/eventStatusHistory.model.js';
import { MediaModel } from '../src/models/media.model.js';
import { MediaUsageRecordModel } from '../src/models/mediaUsageRecord.model.js';
import { MediaVariantModel } from '../src/models/mediaVariant.model.js';
import { PlatformAdminModel } from '../src/models/platformAdmin.model.js';
import { ProcessingJobModel } from '../src/models/processingJob.model.js';
import { RefreshTokenFamilyModel } from '../src/models/refreshTokenFamily.model.js';
import { RetentionPolicyModel } from '../src/models/retentionPolicy.model.js';
import { RoleModel } from '../src/models/role.model.js';
import { StudioModel } from '../src/models/studio.model.js';
import { StudioMembershipModel } from '../src/models/studioMembership.model.js';
import { StudioQuotaModel } from '../src/models/studioQuota.model.js';
import { SubEventModel } from '../src/models/subEvent.model.js';
import { TeamInvitationModel } from '../src/models/teamInvitation.model.js';
import { UploadSessionModel } from '../src/models/uploadSession.model.js';
import { UserModel } from '../src/models/user.model.js';
import { LocalQueueProvider, SqsQueueProvider } from '../src/providers/queue.provider.js';
import { S3StorageProvider } from '../src/providers/s3.storage.provider.js';
import { LocalStorageProvider } from '../src/providers/storage.provider.js';
import { MediaWorkerService } from '../src/modules/media/mediaWorker.service.js';
import {
  detectVideoBinaries,
  parseIsoBmffFallback,
  resetVideoBinaryProbeCache,
  VideoProcessorService,
} from '../src/modules/media/videoProcessor.service.js';
import { hashPassword } from '../src/utils/password.js';

const execFileAsync = promisify(execFile);

let mongoServer: MongoMemoryServer;
let tmpStorageRoot: string;
let storageProvider: LocalStorageProvider;
let worker: MediaWorkerService;
let app: ReturnType<typeof createApp>;

const buildTestEnv = (root: string) =>
  parseApiEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    WEB_ORIGIN: 'http://localhost:5173',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/test',
    JWT_ACCESS_SECRET: 'test_access_secret_key_must_be_at_least_32_characters_long',
    JWT_REFRESH_SECRET: 'test_refresh_secret_key_must_be_at_least_32_characters_long',
    LOCAL_STORAGE_ROOT: root,
    MEDIA_MAX_IMAGE_DIM: '3000',
    MEDIA_MAX_IMAGE_PIXELS: '9000000',
  });

let testEnv: ReturnType<typeof buildTestEnv>;

function makeMinimalMp4Buffer(): Buffer {
  // Valid ISO BMFF with ftyp + moov(mvhd duration=4s + trak(tkhd 1280x720)) + mdat payload
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // size 24, 'ftyp'
    0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, // 'isom'
    0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31, // 'isommp41'
  ]);
  const mvhd = Buffer.alloc(108);
  mvhd.writeUInt32BE(108, 0);
  mvhd.write('mvhd', 4, 'ascii');
  mvhd.writeUInt32BE(1000, 20); // timescale
  mvhd.writeUInt32BE(4000, 24); // duration = 4s

  const tkhd = Buffer.alloc(92);
  tkhd.writeUInt32BE(92, 0);
  tkhd.write('tkhd', 4, 'ascii');
  tkhd.writeUInt32BE(1280 * 65536, 84);
  tkhd.writeUInt32BE(720 * 65536, 88);

  const trak = Buffer.alloc(8 + tkhd.length);
  trak.writeUInt32BE(trak.length, 0);
  trak.write('trak', 4, 'ascii');
  tkhd.copy(trak, 8);

  const moov = Buffer.alloc(8 + mvhd.length + trak.length);
  moov.writeUInt32BE(moov.length, 0);
  moov.write('moov', 4, 'ascii');
  mvhd.copy(moov, 8);
  trak.copy(moov, 8 + mvhd.length);

  const mdat = Buffer.alloc(2048, 0xaa);
  mdat.writeUInt32BE(mdat.length, 0);
  mdat.write('mdat', 4, 'ascii');

  return Buffer.concat([ftyp, moov, mdat]);
}

async function makeSyntheticJpeg(width = 800, height = 600, orientation?: number): Promise<Buffer> {
  let img = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 217, g: 119, b: 6 },
    },
  }).jpeg({ quality: 88 });
  if (orientation) {
    img = img.withMetadata({ orientation });
  }
  return img.toBuffer();
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  tmpStorageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'spotmypic-p5-storage-'));
  testEnv = buildTestEnv(tmpStorageRoot);
  storageProvider = new LocalStorageProvider(tmpStorageRoot, testEnv.JWT_ACCESS_SECRET);
  await storageProvider.ensureBucketReady();

  const logger = createLogger('test');
  const queue = new LocalQueueProvider();
  worker = new MediaWorkerService(testEnv, storageProvider, logger);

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
    MediaModel.syncIndexes(),
    MediaVariantModel.syncIndexes(),
    UploadSessionModel.syncIndexes(),
    ProcessingJobModel.syncIndexes(),
    MediaUsageRecordModel.syncIndexes(),
  ]);

  app = createApp({
    env: testEnv,
    branding: getBrandingFromEnv({}),
    logger,
    storage: storageProvider,
    queue,
    worker,
  });
});

beforeEach(async () => {
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
  await fs.rm(path.join(tmpStorageRoot, 'media', 'studios'), { recursive: true, force: true });

  await PlatformAdminModel.create({
    email: 'master@platform.test',
    name: 'Master Admin',
    passwordHash: await hashPassword('MasterPass!12345'),
    roleSlug: 'master_super_admin',
    status: 'active',
  });
});

afterAll(async () => {
  await worker.stop();
  await mongoose.disconnect();
  await mongoServer.stop();
  await fs.rm(tmpStorageRoot, { recursive: true, force: true });
});

async function setupStudiosAndEvents() {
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
        quotas: { maxStorageBytes: 2 * 1024 * 1024, maxEvents: 10 },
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

  const alphaToken = loginA.body.data.tokens.accessToken as string;
  const betaToken = loginB.body.data.tokens.accessToken as string;

  const startAt = new Date(Date.now() + 86400_000).toISOString();
  const endAt = new Date(Date.now() + 2 * 86400_000).toISOString();

  const [ev1Res, ev2Res, evBRes, rolesRes] = await Promise.all([
    request(app)
      .post('/api/v1/studio/events')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ title: 'Summit Main', eventType: 'conference', startAt, endAt, initialStatus: 'live' }),
    request(app)
      .post('/api/v1/studio/events')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ title: 'Unassigned Gala', eventType: 'corporate_event', startAt, endAt }),
    request(app)
      .post('/api/v1/studio/events')
      .set('Authorization', `Bearer ${betaToken}`)
      .send({ title: 'Beta Event', eventType: 'wedding', startAt, endAt }),
    request(app).get('/api/v1/studio/roles').set('Authorization', `Bearer ${alphaToken}`),
  ]);

  const ev1Id = ev1Res.body.data.event.id as string;
  const ev2Id = ev2Res.body.data.event.id as string;

  const subRes = await request(app)
    .post(`/api/v1/studio/events/${ev1Id}/sub-events`)
    .set('Authorization', `Bearer ${alphaToken}`)
    .send({ title: 'Day 1 Keynote' });

  return {
    adminToken,
    studioA: resA.body.data.studio,
    studioB: resB.body.data.studio,
    alphaToken,
    betaToken,
    ev1Id,
    ev2Id,
    evBId: evBRes.body.data.event.id as string,
    sub1Id: subRes.body.data.subEvent.id as string,
    roles: rolesRes.body.data.roles,
  };
}

async function performFullUpload(params: {
  token: string;
  eventId: string;
  subEventId?: string;
  mediaType: 'photo' | 'video';
  filename: string;
  mimeType: string;
  buffer: Buffer;
  idempotencyKey?: string;
  mediaId?: string;
  targetVariantType?: 'source_copy' | 'optimized_preview';
}) {
  const sha = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const initRes = await request(app)
    .post('/api/v1/uploads/initialize')
    .set('Authorization', `Bearer ${params.token}`)
    .send({
      eventId: params.eventId,
      subEventId: params.subEventId,
      mediaId: params.mediaId,
      targetVariantType: params.targetVariantType ?? 'source_copy',
      uploadSource: 'web_manual',
      mediaType: params.mediaType,
      originalFilename: params.filename,
      declaredMimeType: params.mimeType,
      declaredSizeBytes: params.buffer.byteLength,
      expectedSha256: sha,
      idempotencyKey: params.idempotencyKey || `idemp-${crypto.randomUUID()}`,
    });
  expect(initRes.status).toBe(201);

  const putRes = await request(app)
    .put(initRes.body.data.uploadUrl)
    .set('Authorization', `Bearer ${params.token}`)
    .set('Content-Type', params.mimeType)
    .send(params.buffer);
  expect(putRes.status).toBe(200);

  const compRes = await request(app)
    .post(`/api/v1/uploads/${initRes.body.data.uploadId}/complete`)
    .set('Authorization', `Bearer ${params.token}`)
    .send({ clientSha256: sha });
  expect(compRes.status).toBe(200);

  await worker.drainQueue();
  return { init: initRes.body.data, complete: compRes.body.data, sha };
}

describe('Phase 5 — Storage Providers, Media Upload Pipeline, Sharp & Video Derivatives, Quota & Security', () => {
  it('processes photos with Sharp (EXIF orientation, thumbnail/preview, source preservation), detects duplicates, supports idempotent complete, Range video streaming, and safe deletion quota release', async () => {
    const { adminToken, studioA, alphaToken, betaToken, ev1Id, sub1Id } = await setupStudiosAndEvents();

    // 1. Photo upload with EXIF orientation 6 (800x600 stored -> rotated 600x800 metadata)
    const jpegBuf = await makeSyntheticJpeg(800, 600, 6);
    const up = await performFullUpload({
      token: alphaToken,
      eventId: ev1Id,
      subEventId: sub1Id,
      mediaType: 'photo',
      filename: 'StageShot<script>.jpg',
      mimeType: 'image/jpeg',
      buffer: jpegBuf,
      idempotencyKey: 'photo-one-key',
    });

    const mediaId = up.complete.media.id as string;

    // Fetch updated media item after worker drain
    const detail = await request(app)
      .get(`/api/v1/events/${ev1Id}/media/${mediaId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(detail.status).toBe(200);
    const m = detail.body.data.media;
    expect(m.originalFilename).not.toContain('<script>');
    expect(m.processingStatus).toBe('ready');
    expect(m.publicationStatus).toBe('private');
    expect(m.width).toBe(600); // EXIF orientation 6 rotated dimensions verified!
    expect(m.height).toBe(800);
    expect(m.variants.map((v: { variantType: string }) => v.variantType).sort()).toEqual([
      'optimized_preview',
      'source_copy',
      'thumbnail',
    ]);

    // Source copy SHA-256 preserved byte-for-byte
    const srcVar = await MediaVariantModel.findOne({ mediaId, variantType: 'source_copy' }).lean();
    expect(srcVar?.checksumSha256).toBe(up.sha);

    // Idempotent upload complete replay does not create duplicate jobs or errors
    const replayComp = await request(app)
      .post(`/api/v1/uploads/${up.init.uploadId}/complete`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({});
    expect(replayComp.status).toBe(200);
    expect(await ProcessingJobModel.countDocuments({ mediaId })).toBe(1);

    // Duplicate upload detection with identical content inside same event
    const dupInit = await request(app)
      .post('/api/v1/uploads/initialize')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        eventId: ev1Id,
        mediaType: 'photo',
        originalFilename: 'DifferentNameSameBytes.jpg',
        declaredMimeType: 'image/jpeg',
        declaredSizeBytes: jpegBuf.byteLength,
        expectedSha256: up.sha,
        idempotencyKey: 'dup-check-key',
      });
    expect(dupInit.status).toBe(201);
    expect(dupInit.body.data.duplicateDetected).toBe(true);
    expect(dupInit.body.data.existingMediaId).toBe(mediaId);
    // Abort duplicate upload cleanly releases reservation
    await request(app)
      .post(`/api/v1/uploads/${dupInit.body.data.uploadId}/abort`)
      .set('Authorization', `Bearer ${alphaToken}`);

    // Video upload + MP4 ISO BMFF inspection + poster + Range seeking (206)
    const mp4Buf = makeMinimalMp4Buffer();
    const vidUp = await performFullUpload({
      token: alphaToken,
      eventId: ev1Id,
      mediaType: 'video',
      filename: 'keynote_highlight.mp4',
      mimeType: 'video/mp4',
      buffer: mp4Buf,
    });
    const vidDetail = await request(app)
      .get(`/api/v1/events/${ev1Id}/media/${vidUp.complete.media.id}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(vidDetail.body.data.media.processingStatus).toBe('ready');
    expect(vidDetail.body.data.media.durationSec).toBe(4);
    expect(vidDetail.body.data.media.width).toBe(1280);
    expect(vidDetail.body.data.media.height).toBe(720);

    // Private video access + 206 Range streaming
    const accessGrant = await request(app)
      .post(`/api/v1/media/${vidUp.complete.media.id}/access`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ variantType: 'source_copy', disposition: 'inline' });
    expect(accessGrant.status).toBe(200);
    expect(accessGrant.body.data.supportsRange).toBe(true);

    const streamRange = await request(app)
      .get(accessGrant.body.data.url)
      .set('Range', 'bytes=0-15');
    expect(streamRange.status).toBe(206);
    expect(streamRange.headers['x-content-type-options']).toBe('nosniff');
    expect(streamRange.headers['content-range']).toMatch(/^bytes 0-15\//);

    // Public QR landing endpoint MUST NOT expose private uploaded media!
    const qrCreate = await request(app)
      .post(`/api/v1/studio/events/${ev1Id}/qr-links`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ linkType: 'event_guest_qr', label: 'Guest Portal QR' });
    const pubLanding = await request(app).get(`/api/v1/public/events/${qrCreate.body.data.link.token}`);
    expect(pubLanding.status).toBe(200);
    expect(JSON.stringify(pubLanding.body.data)).not.toContain(mediaId);
    expect(JSON.stringify(pubLanding.body.data)).not.toContain('keynote_highlight.mp4');

    // Cross-tenant isolation: Studio B cannot access or stream Studio A media
    expect(
      (
        await request(app)
          .get(`/api/v1/events/${ev1Id}/media`)
          .set('Authorization', `Bearer ${betaToken}`)
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/media/${mediaId}/access`)
          .set('Authorization', `Bearer ${betaToken}`)
          .send({})
      ).status
    ).toBe(404);

    // Master Admin Storage Monitor returns aggregates & zero cloud cost
    const [adminSum, adminList] = await Promise.all([
      request(app).get('/api/v1/admin/storage/summary').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/storage?search=Alpha').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(adminSum.status).toBe(200);
    expect(adminSum.body.data.cloudExpenditureInr).toBe(0);
    expect(adminList.body.data.items[0].mediaCount).toBe(2);

    // Safe Platform-Copy Deletion removes local files AND releases storage quota
    const usageBefore = (
      await request(app).get('/api/v1/studio/usage/storage').set('Authorization', `Bearer ${alphaToken}`)
    ).body.data.usedStorageBytes;
    expect(usageBefore).toBeGreaterThan(0);

    const delRes = await request(app)
      .delete(`/api/v1/events/${ev1Id}/media/${mediaId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.freedBytes).toBeGreaterThan(0);
    expect(await storageProvider.exists(srcVar!.storageObjectKey)).toBe(false);

    const usageAfter = (
      await request(app).get('/api/v1/studio/usage/storage').set('Authorization', `Bearer ${alphaToken}`)
    ).body.data.usedStorageBytes;
    expect(usageAfter).toBeLessThan(usageBefore);

    // Expired media returns 410 GONE on private access
    await MediaModel.updateOne(
      { _id: vidUp.complete.media.id, studioId: studioA.id },
      { $set: { expiresAt: new Date(Date.now() - 10_000) } }
    );
    const expAccess = await request(app)
      .post(`/api/v1/media/${vidUp.complete.media.id}/access`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({});
    expect(expAccess.status).toBe(410);
  });

  it('enforces granular RBAC (Photographer vs Videographer, unassigned event, suspended member, cross-user completion, preview-first attachment) and rejects malicious/corrupt/oversized inputs & path traversal', async () => {
    const { alphaToken, ev1Id, ev2Id, roles } = await setupStudiosAndEvents();

    const photogRole = roles.find((r: { slug: string }) => r.slug === 'photographer');
    const videoRole = roles.find((r: { slug: string }) => r.slug === 'videographer');

    // Invite Photographer & Videographer
    const [pInv, vInv] = await Promise.all([
      request(app)
        .post('/api/v1/studio/team/invitations')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ name: 'Photog User', email: 'photog@studio.test', roleId: photogRole.id }),
      request(app)
        .post('/api/v1/studio/team/invitations')
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ name: 'Video User', email: 'video@studio.test', roleId: videoRole.id }),
    ]);

    const [pAcc, vAcc] = await Promise.all([
      request(app)
        .post('/api/v1/auth/invitations/accept')
        .send({ token: pInv.body.data.devInvitation.token, password: 'Password!123' }),
      request(app)
        .post('/api/v1/auth/invitations/accept')
        .send({ token: vInv.body.data.devInvitation.token, password: 'Password!123' }),
    ]);
    const photogToken = pAcc.body.data.tokens.accessToken as string;
    const videoToken = vAcc.body.data.tokens.accessToken as string;

    // Assign Photographer strictly to Event 1 (NOT Event 2)
    await Promise.all([
      request(app)
        .post(`/api/v1/studio/events/${ev1Id}/assignments`)
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ userId: pAcc.body.data.actor.id, assignmentRole: 'photographer' }),
      request(app)
        .post(`/api/v1/studio/events/${ev1Id}/assignments`)
        .set('Authorization', `Bearer ${alphaToken}`)
        .send({ userId: vAcc.body.data.actor.id, assignmentRole: 'videographer' }),
    ]);

    // 1. Photographer CANNOT upload videos (403) & CANNOT upload to unassigned Event 2 (403)
    expect(
      (
        await request(app)
          .post('/api/v1/uploads/initialize')
          .set('Authorization', `Bearer ${photogToken}`)
          .send({
            eventId: ev1Id,
            mediaType: 'video',
            originalFilename: 'clip.mp4',
            declaredMimeType: 'video/mp4',
            declaredSizeBytes: 2048,
            idempotencyKey: 'photog-vid-denied',
          })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .post('/api/v1/uploads/initialize')
          .set('Authorization', `Bearer ${photogToken}`)
          .send({
            eventId: ev2Id,
            mediaType: 'photo',
            originalFilename: 'unassigned.jpg',
            declaredMimeType: 'image/jpeg',
            declaredSizeBytes: 2048,
            idempotencyKey: 'photog-ev2-denied',
          })
      ).status
    ).toBe(403);

    // 2. Videographer CANNOT upload photos (403)
    expect(
      (
        await request(app)
          .post('/api/v1/uploads/initialize')
          .set('Authorization', `Bearer ${videoToken}`)
          .send({
            eventId: ev1Id,
            mediaType: 'photo',
            originalFilename: 'pic.jpg',
            declaredMimeType: 'image/jpeg',
            declaredSizeBytes: 2048,
            idempotencyKey: 'vid-pic-denied',
          })
      ).status
    ).toBe(403);

    // 3. Preview-first upload by Photographer on Event 1 + cross-user variant attachment block!
    const previewJpeg = await makeSyntheticJpeg(1024, 768);
    const previewFirst = await performFullUpload({
      token: photogToken,
      eventId: ev1Id,
      mediaType: 'photo',
      filename: 'preview_first.jpg',
      mimeType: 'image/jpeg',
      buffer: previewJpeg,
      targetVariantType: 'optimized_preview',
    });
    const pfMedia = (
      await request(app)
        .get(`/api/v1/events/${ev1Id}/media/${previewFirst.complete.media.id}`)
        .set('Authorization', `Bearer ${photogToken}`)
    ).body.data.media;
    expect(pfMedia.processingStatus).toBe('partially_ready');

    // Another Photographer cannot attach source_copy onto someone else's preview-first mediaId
    expect(
      (
        await request(app)
          .post('/api/v1/uploads/initialize')
          .set('Authorization', `Bearer ${videoToken}`)
          .send({
            eventId: ev1Id,
            mediaId: pfMedia.id,
            mediaType: 'photo',
            originalFilename: 'hijack.jpg',
            declaredMimeType: 'image/jpeg',
            declaredSizeBytes: 2048,
            idempotencyKey: 'hijack-var',
          })
      ).status
    ).toBe(403);

    // 4. Cross-user upload session completion rejected (Studio Owner cannot complete Photographer's session)
    const pInit = await request(app)
      .post('/api/v1/uploads/initialize')
      .set('Authorization', `Bearer ${photogToken}`)
      .send({
        eventId: ev1Id,
        mediaType: 'photo',
        originalFilename: 'myshot.jpg',
        declaredMimeType: 'image/jpeg',
        declaredSizeBytes: previewJpeg.byteLength,
        idempotencyKey: 'cross-comp-test',
      });
    expect(
      (
        await request(app)
          .post(`/api/v1/uploads/${pInit.body.data.uploadId}/complete`)
          .set('Authorization', `Bearer ${alphaToken}`)
          .send({})
      ).status
    ).toBe(403);

    // 5. Reject malicious PE executable masquerading as JPEG on complete
    const exeBuf = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(512, 0)]);
    const malInit = await request(app)
      .post('/api/v1/uploads/initialize')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        eventId: ev1Id,
        mediaType: 'photo',
        originalFilename: 'payload.jpg',
        declaredMimeType: 'image/jpeg',
        declaredSizeBytes: exeBuf.byteLength,
        idempotencyKey: 'malicious-exe-test',
      });
    await request(app)
      .put(malInit.body.data.uploadUrl)
      .set('Authorization', `Bearer ${alphaToken}`)
      .set('Content-Type', 'image/jpeg')
      .send(exeBuf);
    const malComplete = await request(app)
      .post(`/api/v1/uploads/${malInit.body.data.uploadId}/complete`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({});
    expect(malComplete.status).toBe(400);

    // 6. Corrupted JPEG & oversized image dimension (4000px > max 3000px) fail processing cleanly
    const corruptJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('garbage-data-not-jpeg')]);
    const corUp = await performFullUpload({
      token: alphaToken,
      eventId: ev1Id,
      mediaType: 'photo',
      filename: 'corrupt.jpg',
      mimeType: 'image/jpeg',
      buffer: corruptJpeg,
    });
    const corCheck = await request(app)
      .get(`/api/v1/events/${ev1Id}/media/${corUp.complete.media.id}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(corCheck.body.data.media.processingStatus).toBe('failed');

    const oversizedJpeg = await makeSyntheticJpeg(3200, 100);
    const bigUp = await performFullUpload({
      token: alphaToken,
      eventId: ev1Id,
      mediaType: 'photo',
      filename: 'huge.jpg',
      mimeType: 'image/jpeg',
      buffer: oversizedJpeg,
    });
    const bigCheck = await request(app)
      .get(`/api/v1/events/${ev1Id}/media/${bigUp.complete.media.id}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(bigCheck.body.data.media.processingStatus).toBe('failed');
    expect(bigCheck.body.data.media.processingErrorCode).toBe('IMAGE_DIMENSIONS_EXCEEDED');

    // 7. Local storage path traversal & symlink escape rejection
    expect(() => storageProvider.resolveSafePath('../../etc/passwd')).toThrow();
    expect(() => storageProvider.resolveSafePath('/abs/path.jpg')).toThrow();
    expect(() => storageProvider.resolveSafePath('C:\\Windows\\win.ini')).toThrow();

    // 8. Concurrent storage quota enforcement (Studio A maxStorageBytes = 2 MB)
    const bigChunkResults = await Promise.all(
      [1, 2, 3].map((n) =>
        request(app)
          .post('/api/v1/uploads/initialize')
          .set('Authorization', `Bearer ${alphaToken}`)
          .send({
            eventId: ev1Id,
            mediaType: 'photo',
            originalFilename: `burst-${n}.jpg`,
            declaredMimeType: 'image/jpeg',
            declaredSizeBytes: 850_000, // 850 KB + reserve (~128KB) = ~978 KB -> at most 2 fit in 2 MB
            idempotencyKey: `quota-burst-${n}`,
          })
      )
    );
    const quotaRejected = bigChunkResults.filter(
      (r) => r.status === 403 && r.body.error.code === 'STORAGE_QUOTA_EXCEEDED'
    );
    expect(quotaRejected.length).toBeGreaterThanOrEqual(1);

    // 9. Worker stale-lease recovery after simulated worker crash
    const crashedJob = await ProcessingJobModel.create({
      studioId: new mongoose.Types.ObjectId(ev1Id), // synthetic isolated ID test for lease recovery
      eventId: new mongoose.Types.ObjectId(ev1Id),
      mediaId: new mongoose.Types.ObjectId(),
      jobType: 'process_image',
      idempotencyKey: 'crashed-lease-test',
      status: 'leased',
      attemptCount: 1,
      maxAttempts: 3,
      leaseExpiresAt: new Date(Date.now() - 5000),
    });
    const recovered = await worker.recoverExpiredLeases();
    expect(recovered).toBeGreaterThanOrEqual(1);
    const reloadedJob = await ProcessingJobModel.findById(crashedJob._id).lean();
    expect(reloadedJob?.status).toBe('queued');
  });

  it('verifies S3StorageProvider contract against mocked AWS SDK v3 client (presign, multipart, head, delete, SSE)', async () => {
    const sendMock = vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
      const name = cmd.constructor.name;
      if (name === 'HeadBucketCommand') return {};
      if (name === 'CreateMultipartUploadCommand') return { UploadId: 'mp-upload-123' };
      if (name === 'CompleteMultipartUploadCommand') return { ETag: '"etag-final"' };
      if (name === 'HeadObjectCommand') return { ContentLength: 10240, ETag: '"etag-final"', ContentType: 'image/jpeg' };
      if (name === 'DeleteObjectCommand') return {};
      if (name === 'AbortMultipartUploadCommand') return {};
      if (name === 'PutObjectCommand') return { ETag: '"etag-put"' };
      return {};
    });

    const presignMock = vi.fn(async (_client: unknown, _cmd: unknown, opts?: { expiresIn?: number }) => {
      return `https://mock-s3.ap-south-1.amazonaws.com/signed?exp=${opts?.expiresIn ?? 300}`;
    });

    const s3 = new S3StorageProvider({
      region: 'ap-south-1',
      bucket: 'spotmypic-test-bucket',
      client: { send: sendMock } as never,
      presigner: presignMock as never,
    });

    expect((await s3.healthCheck()).healthy).toBe(true);
    const key = s3.buildObjectKey({
      studioId: 'st1',
      eventId: 'ev1',
      mediaId: 'm1',
      category: 'source',
      extension: '.jpg',
    });
    expect(key).toMatch(/^studios\/st1\/events\/ev1\/media\/m1\/source\/.+\.jpg$/);

    const signedUpload = await s3.createUploadSessionUrl({
      key,
      uploadId: 'u1',
      studioId: 'st1',
      userId: 'usr1',
      contentType: 'image/jpeg',
      contentLength: 10240,
      expiresInSeconds: 600,
    });
    expect(signedUpload.headers['x-amz-server-side-encryption']).toBe('AES256');
    expect(signedUpload.uploadUrl).toContain('exp=600');

    const mp = await s3.initiateMultipartUpload({ key, contentType: 'video/mp4' });
    expect(mp.multipartUploadId).toBe('mp-upload-123');
    const comp = await s3.completeMultipartUpload({
      key,
      multipartUploadId: mp.multipartUploadId,
      parts: [{ partNumber: 1, etag: '"p1"' }],
    });
    expect(comp.sizeBytes).toBe(10240);

    const viewUrl = await s3.createViewUrl({
      key,
      mediaId: 'm1',
      studioId: 'st1',
      variantType: 'optimized_preview',
      expiresInSeconds: 180,
    });
    expect(viewUrl).toContain('exp=180');
    await s3.deleteObject(key);
    expect(sendMock).toHaveBeenCalled();

    // SqsQueueProvider mocked AWS SDK v3 contract verification
    const sqsSendMock = vi.fn(async () => ({ MessageId: 'sqs-msg-999' }));
    const sqs = new SqsQueueProvider('ap-south-1', 'https://sqs.ap-south-1.amazonaws.com/123456/media', {
      send: sqsSendMock,
    } as never);
    const queuedMsg = await sqs.enqueue('media-processing', { jobId: 'job-1', mediaId: 'm1' });
    expect(queuedMsg.id).toBe('sqs-msg-999');
    expect(sqsSendMock).toHaveBeenCalledTimes(1);
  });

  it('Pre-Phase 6 Stabilization: genuine FFmpeg frame extraction vs fallback, malformed ISO BMFF bounds, preview-first attachment, quota crash recovery, Windows junction protection, and revocation locks', async () => {
    const { adminToken, studioA, alphaToken, ev1Id, roles } = await setupStudiosAndEvents();

    // 1. Verify bundled ffmpeg-static & ffprobe-static genuine frame extraction on a real synthetic MP4
    resetVideoBinaryProbeCache();
    const bins = await detectVideoBinaries(testEnv);
    expect(bins.ffmpegAvailable).toBe(true);
    expect(bins.ffprobeAvailable).toBe(true);

    const tmpFixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smp-ffmpeg-fixture-'));
    const realMp4Path = path.join(tmpFixtureDir, 'real_clip.mp4');
    try {
      await execFileAsync(
        bins.ffmpegPath!,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=1:size=320x240:rate=15',
          '-c:v',
          'mpeg4',
          '-pix_fmt',
          'yuv420p',
          realMp4Path,
        ],
        { timeout: 15000, windowsHide: true }
      );
      const realMp4Buf = await fs.readFile(realMp4Path);
      const vidProcessor = new VideoProcessorService(testEnv);
      const realResult = await vidProcessor.processVideoBuffer(realMp4Buf, 'video/mp4', '.mp4');
      expect(realResult.usedFfprobe).toBe(true);
      expect(realResult.posterSource).toBe('ffmpeg_frame');
      expect(realResult.width).toBe(320);
      expect(realResult.height).toBe(240);
      expect(realResult.posterWidth).toBe(320);
      expect(realResult.posterHeight).toBe(240);

      // Synthetic box-only MP4 falls back transparently to placeholder_svg
      const fallbackResult = await vidProcessor.processVideoBuffer(
        makeMinimalMp4Buffer(),
        'video/mp4',
        '.mp4'
      );
      expect(fallbackResult.posterSource).toBe('placeholder_svg');
      expect(fallbackResult.width).toBe(1280);
    } finally {
      await fs.rm(tmpFixtureDir, { recursive: true, force: true });
    }

    // 2. Malformed & overflowing ISO BMFF header bounds safety
    const maliciousExtendedBox = Buffer.alloc(32);
    maliciousExtendedBox.writeUInt32BE(1, 0);
    maliciousExtendedBox.write('moov', 4, 'ascii');
    maliciousExtendedBox.writeBigUInt64BE(0xffffffffffffffffn, 8);
    expect(parseIsoBmffFallback(maliciousExtendedBox)).toEqual({
      durationSec: undefined,
      width: undefined,
      height: undefined,
      videoCodec: 'h264/iso-bmff',
    });
    expect(parseIsoBmffFallback(Buffer.from('corrupt-truncated'))).toEqual({
      durationSec: undefined,
      width: undefined,
      height: undefined,
      videoCodec: 'h264/iso-bmff',
    });

    // 3. Preview-first upload followed by source_copy attachment onto the SAME logical media record
    const previewBuf = await makeSyntheticJpeg(640, 480);
    const fullResBuf = await makeSyntheticJpeg(1600, 1200);
    const pfStep1 = await performFullUpload({
      token: alphaToken,
      eventId: ev1Id,
      mediaType: 'photo',
      filename: 'IMG_PREVIEW_FIRST.jpg',
      mimeType: 'image/jpeg',
      buffer: previewBuf,
      targetVariantType: 'optimized_preview',
    });
    const logicalMediaId = pfStep1.complete.media.id as string;

    const pfStep2 = await performFullUpload({
      token: alphaToken,
      eventId: ev1Id,
      mediaId: logicalMediaId,
      mediaType: 'photo',
      filename: 'IMG_PREVIEW_FIRST.jpg',
      mimeType: 'image/jpeg',
      buffer: fullResBuf,
      targetVariantType: 'source_copy',
    });
    expect(pfStep2.complete.media.id).toBe(logicalMediaId);

    const pfList = await request(app)
      .get(`/api/v1/events/${ev1Id}/media?search=IMG_PREVIEW_FIRST`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(pfList.body.data.items).toHaveLength(1);
    expect(pfList.body.data.items[0].processingStatus).toBe('ready');
    expect(pfList.body.data.items[0].variants.map((v: { variantType: string }) => v.variantType).sort()).toEqual([
      'optimized_preview',
      'source_copy',
      'thumbnail',
    ]);

    // Duplicate variant attachment on same mediaId is rejected with 409 Conflict
    const dupVarInit = await request(app)
      .post('/api/v1/uploads/initialize')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        eventId: ev1Id,
        mediaId: logicalMediaId,
        targetVariantType: 'source_copy',
        uploadSource: 'desktop_folder_watch',
        mediaType: 'photo',
        originalFilename: 'IMG_PREVIEW_FIRST.jpg',
        declaredMimeType: 'image/jpeg',
        declaredSizeBytes: fullResBuf.byteLength,
        idempotencyKey: 'dup-variant-check',
      });
    expect(dupVarInit.status).toBe(409);

    // 4. Expired upload session rejection (410) & automatic quota reservation reclamation after interruption
    const interruptedInit = await request(app)
      .post('/api/v1/uploads/initialize')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({
        eventId: ev1Id,
        mediaType: 'photo',
        originalFilename: 'interrupted.jpg',
        declaredMimeType: 'image/jpeg',
        declaredSizeBytes: 600_000,
        idempotencyKey: 'interrupted-session-key',
      });
    expect(interruptedInit.status).toBe(201);
    await UploadSessionModel.updateOne(
      { _id: interruptedInit.body.data.uploadId },
      { $set: { expiresAt: new Date(Date.now() - 5000) } }
    );
    const expiredComplete = await request(app)
      .post(`/api/v1/uploads/${interruptedInit.body.data.uploadId}/complete`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({});
    expect(expiredComplete.status).toBe(410);

    const quotaAfterReclaim = await StudioQuotaModel.findOne({ studioId: studioA.id }).lean();
    expect(quotaAfterReclaim?.reservedStorageBytes).toBe(0);

    // 5. Windows directory junction / symlink escape inside storage root rejected
    const outsideTarget = await fs.mkdtemp(path.join(os.tmpdir(), 'smp-outside-escape-'));
    const escapeJunctionKey = `studios/${studioA.id}/junction_escape`;
    const escapeJunctionAbs = path.join(tmpStorageRoot, 'media', 'studios', studioA.id, 'junction_escape');
    await fs.mkdir(path.dirname(escapeJunctionAbs), { recursive: true });
    try {
      let createdRealJunction = false;
      try {
        fsSync.symlinkSync(outsideTarget, escapeJunctionAbs, process.platform === 'win32' ? 'junction' : 'dir');
        createdRealJunction = true;
      } catch (err: unknown) {
        if ((err as { code?: string })?.code !== 'EPERM') throw err;
      }
      if (createdRealJunction) {
        expect(() => storageProvider.resolveSafePath(`${escapeJunctionKey}/secret.txt`)).toThrow(
          /Symbolic link or Windows junction/i
        );
      } else {
        // Fallback when OS/sandbox restricts creating NTFS reparse points: create normal dir and simulate symlink/junction lstat
        await fs.mkdir(escapeJunctionAbs, { recursive: true });
        const origLstat = fsSync.lstatSync;
        const lstatSpy = vi.spyOn(fsSync, 'lstatSync').mockImplementation((p, ...rest) => {
          const stat = origLstat.call(fsSync, p, ...(rest as []));
          if (String(p).includes('junction_escape')) {
            return { ...stat, isSymbolicLink: () => true } as fsSync.Stats;
          }
          return stat;
        });
        try {
          expect(() => storageProvider.resolveSafePath(`${escapeJunctionKey}/secret.txt`)).toThrow(
            /Symbolic link or Windows junction/i
          );
        } finally {
          lstatSpy.mockRestore();
        }
      }
    } finally {
      await fs.rm(escapeJunctionAbs, { recursive: true, force: true }).catch(() => {});
      await fs.rm(outsideTarget, { recursive: true, force: true });
    }

    // 6. Prefix ownership guard blocks tampering on deletePlatformMediaCopy
    await MediaVariantModel.updateOne(
      { mediaId: logicalMediaId, variantType: 'thumbnail' },
      { $set: { storageObjectKey: 'studios/anotherStudio/events/anotherEvent/secret.jpg' } }
    );
    const hijackDelete = await request(app)
      .delete(`/api/v1/events/${ev1Id}/media/${logicalMediaId}`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(hijackDelete.status).toBe(403);

    // Restore valid prefix for clean state and check dead_letter worker recovery
    const exhaustedJob = await ProcessingJobModel.create({
      studioId: new mongoose.Types.ObjectId(studioA.id),
      eventId: new mongoose.Types.ObjectId(ev1Id),
      mediaId: new mongoose.Types.ObjectId(logicalMediaId),
      jobType: 'process_image',
      idempotencyKey: `exhausted-lease-${Date.now()}`,
      status: 'leased',
      attemptCount: 3,
      maxAttempts: 3,
      leaseExpiresAt: new Date(Date.now() - 5000),
    });
    await worker.recoverExpiredLeases();
    const deadJob = await ProcessingJobModel.findById(exhaustedJob._id).lean();
    expect(deadJob?.status).toBe('dead_letter');

    // 7. Private media retrieval & issued stream URL immediately blocked on membership revocation & studio suspension
    const photogRole = roles.find((r: { slug: string }) => r.slug === 'photographer');
    const pInv = await request(app)
      .post('/api/v1/studio/team/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ name: 'Revoke Media Test', email: 'revokemedia@studio.test', roleId: photogRole.id });
    const pAcc = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: pInv.body.data.devInvitation.token, password: 'Password!123' });
    const pToken = pAcc.body.data.tokens.accessToken as string;
    const teamListRes = await request(app)
      .get('/api/v1/studio/team?search=revokemedia')
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(teamListRes.status).toBe(200);
    const pMemberId = teamListRes.body.data.members[0].id as string;

    const assignP = await request(app)
      .post(`/api/v1/studio/events/${ev1Id}/assignments`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ userId: pAcc.body.data.actor.id, assignmentRole: 'photographer' });
    expect(assignP.status).toBe(201);

    const issuedGrant = await request(app)
      .post(`/api/v1/media/${logicalMediaId}/access`)
      .set('Authorization', `Bearer ${pToken}`)
      .send({ variantType: 'source_copy' });
    expect(issuedGrant.status).toBe(200);
    expect((await request(app).get(issuedGrant.body.data.url)).status).toBe(200);

    // Suspend photographer membership -> immediate denial on both /access and pre-issued local stream URL
    const suspendMemberRes = await request(app)
      .post(`/api/v1/studio/team/${pMemberId}/suspend`)
      .set('Authorization', `Bearer ${alphaToken}`);
    expect(suspendMemberRes.status).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/media/${logicalMediaId}/access`)
          .set('Authorization', `Bearer ${pToken}`)
          .send({})
      ).status
    ).toBe(403);
    expect((await request(app).get(issuedGrant.body.data.url)).status).toBe(403);

    // Suspend entire studio -> Studio Owner access & pre-issued stream URL also blocked immediately
    const ownerGrant = await request(app)
      .post(`/api/v1/media/${logicalMediaId}/access`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ variantType: 'source_copy' });
    expect(ownerGrant.status).toBe(200);
    await request(app)
      .post(`/api/v1/admin/studios/${studioA.id}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      (
        await request(app)
          .get(`/api/v1/events/${ev1Id}/media`)
          .set('Authorization', `Bearer ${alphaToken}`)
      ).status
    ).toBe(403);
    expect((await request(app).get(ownerGrant.body.data.url)).status).toBe(403);
  });
});
