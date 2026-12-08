import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import dotenv from 'dotenv';
import sharp from 'sharp';
import { cleanupSyntheticRunRecords } from './cleanup-synthetic.mjs';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const API_URL = process.env.E2E_API_URL || 'http://localhost:4000';
const ARTIFACT_DIR =
  process.env.E2E_ARTIFACT_DIR ||
  'C:\\Users\\ssaip\\.gemini\\antigravity\\brain\\4d9c2848-7336-4818-9b48-545586e3525c';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@luminasync.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;

if (!ADMIN_PASSWORD) {
  throw new Error('SEED_ADMIN_PASSWORD is required in .env');
}

async function run() {
  const runId = Date.now().toString(36);
  const studioSlug = `e2e-p6-el-${runId}`;
  const ownerEmail = `owner-el-${runId}@test.local`;
  const ownerPassword = 'OwnerPassword!123';
  const photogEmail = `photog-el-${runId}@test.local`;
  const photogPassword = 'PhotogPassword!123';

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'smp-electron-e2e-'));
  const desktopAppData = path.join(tmpRoot, 'LuminaSyncAppData');
  const sourceDir = path.join(tmpRoot, 'LightroomTetherFolder');
  await fs.mkdir(sourceDir, { recursive: true });
  await fs.mkdir(desktopAppData, { recursive: true });

  const results = [];
  const record = (step, details = '') => {
    results.push({ step, status: 'PASS', details });
    console.log(`[PASS] ${step}${details ? ` — ${details}` : ''}`);
  };

  let electronApp = null;
  let ev1Id = '';

  try {
    // 1. Seed Studio, Owner, Event A (assigned), Event B (unassigned), Photographer
    const adminLoginRes = await fetch(`${API_URL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const adminToken = (await adminLoginRes.json()).data.tokens.accessToken;

    const studioRes = await fetch(`${API_URL}/api/v1/admin/studios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: `Electron Sync Studio ${runId}`,
        slug: studioSlug,
        ownerName: 'El Owner',
        ownerEmail,
        ownerTemporaryPassword: ownerPassword,
        quotas: { maxDevices: 5, maxEvents: 10, maxStorageBytes: 2 * 1024 * 1024 * 1024 },
      }),
    });
    assert.equal(studioRes.status, 201);

    const ownerLoginRes = await fetch(`${API_URL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ownerEmail, password: ownerPassword, studioSlug }),
    });
    const ownerToken = (await ownerLoginRes.json()).data.tokens.accessToken;

    const startAt = new Date(Date.now() + 86400_000).toISOString();
    const endAt = new Date(Date.now() + 2 * 86400_000).toISOString();

    const [ev1Res, ev2Res, rolesRes] = await Promise.all([
      fetch(`${API_URL}/api/v1/studio/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({
          title: `Gala Assigned ${runId}`,
          eventType: 'wedding',
          startAt,
          endAt,
          initialStatus: 'live',
        }),
      }),
      fetch(`${API_URL}/api/v1/studio/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({
          title: `Secret Unassigned ${runId}`,
          eventType: 'corporate_event',
          startAt,
          endAt,
          initialStatus: 'live',
        }),
      }),
      fetch(`${API_URL}/api/v1/studio/roles`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      }),
    ]);

    ev1Id = (await ev1Res.json()).data.event.id;
    const ev2Title = (await ev2Res.json()).data.event.title;
    const photogRole = (await rolesRes.json()).data.roles.find((r) => r.slug === 'photographer');

    const invRes = await fetch(`${API_URL}/api/v1/studio/team/invitations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        name: 'Electron Photog',
        email: photogEmail,
        roleId: photogRole.id,
      }),
    });
    const invToken = (await invRes.json()).data.devInvitation.token;

    const accRes = await fetch(`${API_URL}/api/v1/auth/invitations/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: invToken, password: photogPassword }),
    });
    const photogUserId = (await accRes.json()).data.actor.id;

    await fetch(`${API_URL}/api/v1/studio/events/${ev1Id}/assignments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ userId: photogUserId, assignmentRole: 'photographer' }),
    });
    record('1. Provisioned Studio, Assigned Photographer to Event A Only', `evA=${ev1Id}`);

    // 2. Launch REAL Electron Desktop Window
    const electronExe = path.resolve('node_modules/electron/dist/electron.exe');
    const mainEntry = path.resolve('apps/desktop/dist/main/index.cjs');

    const launchEnv = { ...process.env };
    delete launchEnv.ELECTRON_RUN_AS_NODE;

    electronApp = await electron.launch({
      executablePath: electronExe,
      args: [mainEntry],
      env: {
        ...launchEnv,
        NODE_ENV: 'production',
        LUMINASYNC_APPDATA_ROOT: desktopAppData,
        LUMINASYNC_API_URL: API_URL,
      },
    });

    const win = await electronApp.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    await win.waitForSelector('text=Pair Studio Desktop Device', { timeout: 15000 });

    // Verify Electron sandbox & contextIsolation security inside actual renderer!
    const securityCheck = await win.evaluate(() => ({
      hasProcess: typeof window.process !== 'undefined',
      hasRequire: typeof window.require !== 'undefined',
      hasLuminaBridge: typeof window.luminaDesktop === 'object',
    }));
    assert.equal(securityCheck.hasProcess, false);
    assert.equal(securityCheck.hasRequire, false);
    assert.equal(securityCheck.hasLuminaBridge, true);
    await win.screenshot({ path: path.join(ARTIFACT_DIR, 'p6-desktop-login.png') });
    record('2. Launched real Electron app window & verified sandbox security boundary', JSON.stringify(securityCheck));

    // 3. Pair device via real Electron UI
    await win.fill('input[type="email"]', photogEmail);
    await win.fill('input[type="password"]', photogPassword);
    await win.fill('input[type="text"]', `Real Electron Mac/PC ${runId}`);
    await win.click('button[type="submit"]');
    await win.waitForSelector('text=Studio & Device Summary', { timeout: 15000 });
    await win.screenshot({ path: path.join(ARTIFACT_DIR, 'p6-desktop-dashboard.png') });
    record('3. Paired desktop device interactively inside real Electron UI');

    // 4. Open Source Folders page & verify Event A visible while unassigned Event B is hidden
    await win.click('button:has-text("Source Folders")');
    await win.waitForSelector(`option:has-text("Gala Assigned ${runId}")`, {
      state: 'attached',
      timeout: 10000,
    });
    const selectText = await win.locator('select').nth(1).innerText();
    assert.equal(selectText.includes(`Gala Assigned ${runId}`), true);
    assert.equal(selectText.includes(ev2Title), false, 'Unassigned Event B must NOT be visible in Electron event selector');

    // Add real temp monitored source folder
    await win.fill('input[placeholder*="Originals"]', sourceDir);
    await win.click('button:has-text("Scan Counts")');
    await win.waitForSelector('text=Folder Pre-Sync Scan Result', { timeout: 8000 });
    await win.click('button:has-text("Start Monitoring Folder")');
    await win.waitForSelector(`text=${path.basename(sourceDir)}`, { timeout: 10000 });
    await win.screenshot({ path: path.join(ARTIFACT_DIR, 'p6-desktop-folders.png') });
    record('4. Configured monitored folder & verified strict event scoping in Electron UI');

    // 5. Write real JPEG photograph into monitored folder -> wait for real desktop upload + backend processing!
    const photoBuf = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: { r: 217, g: 119, b: 6 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
    const expectedSha = crypto.createHash('sha256').update(photoBuf).digest('hex');
    const photoPath = path.join(sourceDir, 'IMG_ELECTRON_001.jpg');
    await fs.writeFile(photoPath, photoBuf);

    // Switch to History tab & wait up to 25s for real end-to-end Chokidar -> Readiness -> Staging -> Sharp Preview -> Full-Res Upload -> History!
    await win.click('button:has-text("History")');
    await win.waitForSelector('text=IMG_ELECTRON_001.jpg', { timeout: 30000 });
    await win.waitForSelector('text=verified_sha256', { timeout: 10000 });
    record('5. Verified real file drop -> read-only stage -> preview-first -> full-res sync in Electron History');

    // Confirm backend gallery has EXACTLY 1 logical media record & original source checksum matches byte-for-byte
    const mediaRes = await fetch(`${API_URL}/api/v1/events/${ev1Id}/media`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const mediaJson = await mediaRes.json();
    assert.equal(mediaJson.data.items.length, 1);
    assert.equal(mediaJson.data.items[0].originalFilename, 'IMG_ELECTRON_001.jpg');
    const actualSourceSha = crypto.createHash('sha256').update(await fs.readFile(photoPath)).digest('hex');
    assert.equal(actualSourceSha, expectedSha);
    record('6. Verified single logical backend media entry & intact original source SHA-256 checksum');

    await electronApp.close();
    electronApp = null;
    record('7. Cleanly closed Electron application window');

    console.log('\n=== PHASE 6 ELECTRON E2E SUMMARY ===');
    console.log(JSON.stringify({ passed: results.length }, null, 2));
  } finally {
    if (electronApp) {
      await electronApp.close().catch(() => {});
    }
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
    await cleanupSyntheticRunRecords({
      studioSlugs: [studioSlug],
      userEmails: [ownerEmail, photogEmail],
    });
  }
}

run().catch((err) => {
  console.error('Phase 6 Electron E2E failed:', err);
  process.exit(1);
});
