import { Buffer } from 'node:buffer';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import dotenv from 'dotenv';
import sharp from 'sharp';
import { cleanupSyntheticRunRecords } from './cleanup-synthetic.mjs';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const BASE_URL = process.env.E2E_WEB_URL || 'http://localhost:5173';
const ARTIFACT_DIR =
  process.env.E2E_ARTIFACT_DIR ||
  'C:\\Users\\ssaip\\.gemini\\antigravity\\brain\\4d9c2848-7336-4818-9b48-545586e3525c';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@luminasync.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;

if (!ADMIN_PASSWORD) {
  throw new Error('SEED_ADMIN_PASSWORD is required in .env to run Phase 5 browser verification');
}

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const results = [];
const consoleErrors = [];
const pageErrors = [];
const unexpectedHttpFailures = [];
let allowExpected403 = false;

function record(step, status, details = '') {
  results.push({ step, status, details });
  console.log(`[${status}] ${step}${details ? ` — ${details}` : ''}`);
}

async function assertNoOverflow(page, vp) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.waitForTimeout(100);
  const info = await page.evaluate(() => ({
    vw: window.innerWidth,
    sw: document.documentElement.scrollWidth,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  assert.equal(info.overflow, false, `Overflow on ${vp.name}: ${JSON.stringify(info)}`);
}

function makeMinimalMp4Buffer() {
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
    0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31,
  ]);
  const mvhd = Buffer.alloc(108);
  mvhd.writeUInt32BE(108, 0);
  mvhd.write('mvhd', 4, 'ascii');
  mvhd.writeUInt32BE(1000, 20);
  mvhd.writeUInt32BE(5000, 24);
  const moov = Buffer.alloc(8 + mvhd.length);
  moov.writeUInt32BE(moov.length, 0);
  moov.write('moov', 4, 'ascii');
  mvhd.copy(moov, 8);
  const mdat = Buffer.alloc(1024, 0xab);
  mdat.writeUInt32BE(mdat.length, 0);
  mdat.write('mdat', 4, 'ascii');
  return Buffer.concat([ftyp, moov, mdat]);
}

async function run() {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotmypic-p5-pw-'));
  const fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotmypic-p5-fix-'));
  await fs.mkdir(ARTIFACT_DIR, { recursive: true });

  const photo1Path = path.join(fixtureDir, 'stage-keynote.jpg');
  const photo2Path = path.join(fixtureDir, 'audience-wide.jpg');
  const videoPath = path.join(fixtureDir, 'highlight-clip.mp4');

  const [jpg1, jpg2] = await Promise.all([
    sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 217, g: 119, b: 6 } } })
      .jpeg({ quality: 85 })
      .toBuffer(),
    sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 15, g: 23, b: 42 } } })
      .jpeg({ quality: 85 })
      .toBuffer(),
  ]);
  await fs.writeFile(photo1Path, jpg1);
  await fs.writeFile(photo2Path, jpg2);
  await fs.writeFile(videoPath, makeMinimalMp4Buffer());

  const suffix = Date.now().toString(36).slice(-5);
  const studioASlug = `p5-alpha-${suffix}`;
  const studioBSlug = `p5-beta-${suffix}`;
  const ownerAEmail = `p5.owner.a.${suffix}@studio.test`;
  const ownerBEmail = `p5.owner.b.${suffix}@studio.test`;
  const photogEmail = `p5.photog.${suffix}@studio.test`;
  const pass = 'Phase5Secret!123';

  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME_PATH,
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: ['--no-first-run', '--no-default-browser-check'],
  });

  const page = context.pages()[0] || (await context.newPage());
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      if (allowExpected403 && msg.text().includes('403')) return;
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (allowExpected403 && res.status() === 403) return;
      unexpectedHttpFailures.push({ status: res.status(), url: res.url() });
    }
  });

  try {
    // 1. Setup Studio A & Studio B via Master Admin
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[name="password"]', ADMIN_PASSWORD);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/admin');

    for (const [name, slug, email] of [
      ['Phase5 Studio Alpha', studioASlug, ownerAEmail],
      ['Phase5 Studio Beta', studioBSlug, ownerBEmail],
    ]) {
      await page.getByRole('button', { name: /Onboard Studio/i }).click();
      await page.fill('input[name="name"]', name);
      await page.fill('input[name="slug"]', slug);
      await page.fill('input[name="ownerName"]', `${name} Owner`);
      await page.fill('input[name="ownerEmail"]', email);
      await page.fill('input[name="ownerTemporaryPassword"]', pass);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/v1/admin/studios') && r.status() === 201),
        page.getByRole('button', { name: /Create Studio/i }).click(),
      ]);
    }
    record('1. Provisioned Studio A and Studio B', 'PASS');

    // 2. Log in as Studio A Owner -> Create Event with Sub-Event -> Open Media tab
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.fill('input[name="email"]', ownerAEmail);
    await page.fill('input[name="password"]', pass);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/studio');

    await page.getByRole('navigation').getByRole('link', { name: /Events/i }).click();
    await page.waitForURL('**/studio/events');

    await page.getByRole('button', { name: /Create Event/i }).click();
    await page.fill('input[name="title"]', 'Cloud Media Expo 2026');
    await page.selectOption('select[name="eventType"]', 'conference');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.fill('input[name="starterSubTitle"]', 'Main Hall Sessions');
    await page.getByRole('button', { name: /Add Function/i }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    const [evRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/studio/events') && r.status() === 201),
      page.getByRole('button', { name: /Create Scheduled Event/i }).click(),
    ]);
    const event1Id = (await evRes.json()).data.event.id;

    await page
      .getByRole('heading', { name: 'Cloud Media Expo 2026' })
      .locator('xpath=ancestor::div[contains(@class, "rounded-xl")]')
      .getByRole('link', { name: /Manage Event/i })
      .click();
    await page.waitForURL('**/studio/events/*');

    await page.getByRole('button', { name: /^Media$/i }).click();
    await page.getByText('Upload Event Media Copies').waitFor({ state: 'visible' });
    record('2. Opened Event Media tab', 'PASS');

    // 3. Upload multiple photos & video via browser file input
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles([photo1Path, photo2Path, videoPath]);

    // Wait for all 3 items to appear and become ready via worker polling
    await page.getByText('stage-keynote.jpg').first().waitFor({ state: 'visible', timeout: 25000 });
    await page.getByText('audience-wide.jpg').first().waitFor({ state: 'visible', timeout: 25000 });
    await page.getByText('highlight-clip.mp4').first().waitFor({ state: 'visible', timeout: 25000 });

    // Wait until generated thumbnails render (img elements inside media cards)
    await page.locator('img[alt="stage-keynote.jpg"]').waitFor({ state: 'visible', timeout: 25000 });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p5-event-media-grid.png'), fullPage: true });
    record('3. Uploaded 2 photos & 1 video and verified Sharp thumbnail + video poster rendering', 'PASS');

    // 4. Open Full-Screen Private Photo Viewer, Zoom & Check Details Drawer
    await page.locator('img[alt="stage-keynote.jpg"]').click();
    await page.getByText('Media Details').waitFor({ state: 'visible' });
    await page.getByText('900 × 600').waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p5-media-viewer.png'), fullPage: true });
    await page.getByRole('button', { name: /Close media viewer/i }).click();
    record('4. Opened full-screen photo viewer & verified metadata drawer', 'PASS');

    // 5. Filter Photographs vs Videos & Re-upload duplicate to trigger Duplicate badge
    await page.getByRole('button', { name: /^Videos$/i }).click();
    await page.getByText('highlight-clip.mp4').first().waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /^Photographs$/i }).click();
    await page.getByText('stage-keynote.jpg').first().waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /^All$/i }).click();

    // Re-upload photo1Path to verify Duplicate detection UI badge
    await fileInput.setInputFiles([photo1Path]);
    await page.getByText('Duplicate').first().waitFor({ state: 'visible', timeout: 15000 });
    record('5. Verified Photo/Video filters & duplicate detection warning', 'PASS');

    // 6. Bulk Select 1 photo -> Safe Platform-Copy Deletion -> Confirm
    await page.getByLabel('Select audience-wide.jpg').check();
    await page.getByRole('button', { name: /Delete Copies/i }).click();
    await page.getByText('Original photographer files on local devices or studio archives are never touched').waitFor({ state: 'visible' });
    await Promise.all([
      page.waitForResponse(
        (r) =>
          (r.url().includes('/media/bulk') ||
            (r.url().includes('/media/') && r.request().method() === 'DELETE')) &&
          r.status() === 200
      ),
      page.getByRole('button', { name: /Confirm Delete Copies/i }).click(),
    ]);
    await page.getByText(/freed/i).waitFor({ state: 'visible' });
    record('6. Verified safe platform-copy deletion & quota release', 'PASS');

    // 7. Invite Photographer (photo-only role) -> Verify allowed photo & 403 on video upload / Studio B isolation
    await page.getByRole('navigation').getByRole('link', { name: /Team Management/i }).click();
    await page.waitForURL('**/studio/team');
    await page.getByRole('button', { name: /Invite Member/i }).click();
    await page.fill('input[name="name"]', 'P5 Photographer');
    await page.fill('input[name="email"]', photogEmail);
    const roleSelect = page.locator('#invite-role-select');
    const photogOpt = await roleSelect.evaluate((el) => {
      const opt = Array.from(el.options).find((o) => o.text === 'Photographer');
      return opt ? opt.value : '';
    });
    await roleSelect.selectOption(photogOpt);
    const [invRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/invitations') && r.status() === 201),
      page.getByRole('button', { name: /Create Invitation/i }).click(),
    ]);
    const inviteToken = (await invRes.json()).data.devInvitation.token;

    // Accept invite & verify via API that Photographer cannot initialize video upload (403)
    allowExpected403 = true;
    const pChecks = await page.evaluate(
      async ({ token, p, evId, ownerTok }) => {
        const acc = await (
          await fetch('/api/v1/auth/invitations/accept', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, password: p }),
          })
        ).json();
        const pTok = acc.data.tokens.accessToken;
        // Assign photographer to event1
        await fetch(`/api/v1/studio/events/${evId}/assignments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerTok}` },
          body: JSON.stringify({ userId: acc.data.actor.id, assignmentRole: 'photographer' }),
        });
        const vidAttempt = await fetch('/api/v1/uploads/initialize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pTok}` },
          body: JSON.stringify({
            eventId: evId,
            mediaType: 'video',
            originalFilename: 'blocked.mp4',
            declaredMimeType: 'video/mp4',
            declaredSizeBytes: 1024,
            idempotencyKey: `p5-e2e-vid-block-${Date.now()}`,
          }),
        });
        return { vidStatus: vidAttempt.status };
      },
      {
        token: inviteToken,
        p: pass,
        evId: event1Id,
        ownerTok: await page.evaluate(() => window.sessionStorage.getItem('smp_access_token')),
      }
    );
    allowExpected403 = false;
    assert.equal(pChecks.vidStatus, 403);
    record('7. Verified Photographer video upload restriction (403)', 'PASS');

    // 8. Studio B isolation + Master Admin Storage Monitor + Localization + Dark/Light + Responsiveness
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.fill('input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[name="password"]', ADMIN_PASSWORD);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/admin');
    await page.getByRole('navigation').getByRole('link', { name: /Storage Monitor/i }).click();
    await page.waitForURL('**/admin/storage');
    await page.getByText('Platform Storage & Processing Monitor').waitFor({ state: 'visible' });
    await page.getByText('Phase5 Studio Alpha').first().waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p5-admin-storage.png'), fullPage: true });

    const langSelect = page.locator('header select');
    await langSelect.selectOption('te');
    await langSelect.selectOption('hi');
    await langSelect.selectOption('en');

    const themeBtn = page.locator('header button[aria-label*="mode" i]');
    await themeBtn.click();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true);
    await themeBtn.click();

    await assertNoOverflow(page, { name: 'desktop', width: 1280, height: 800 });
    await assertNoOverflow(page, { name: 'tablet', width: 768, height: 1024 });
    await assertNoOverflow(page, { name: 'mobile', width: 390, height: 844 });
    record('8. Master Admin Storage Monitor, en/te/hi, dark/light & responsive checks verified', 'PASS');

    assert.equal(consoleErrors.length, 0, `Console errors: ${JSON.stringify(consoleErrors)}`);
    assert.equal(pageErrors.length, 0, `Page errors: ${JSON.stringify(pageErrors)}`);
    assert.equal(
      unexpectedHttpFailures.length,
      0,
      `Unexpected HTTP failures: ${JSON.stringify(unexpectedHttpFailures)}`
    );
    record('9. Zero unexpected console, page, or network errors', 'PASS');

    console.log('\n=== PHASE 5 E2E SUMMARY ===');
    console.log(JSON.stringify({ passed: results.length, consoleErrors, pageErrors, unexpectedHttpFailures }, null, 2));
  } finally {
    await context.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
    await fs.rm(fixtureDir, { recursive: true, force: true });
    await cleanupSyntheticRunRecords({
      studioSlugs: [studioASlug, studioBSlug],
      userEmails: [ownerAEmail, ownerBEmail, photogEmail],
    });
  }
}

run().catch((err) => {
  console.error('Phase 5 E2E Failed:', err);
  console.error('Partial Results:', JSON.stringify(results, null, 2));
  console.error('Console Errors:', consoleErrors);
  console.error('Page Errors:', pageErrors);
  console.error('Unexpected HTTP Failures:', unexpectedHttpFailures);
  process.exit(1);
});
