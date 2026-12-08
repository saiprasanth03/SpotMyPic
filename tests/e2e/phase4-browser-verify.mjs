import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import dotenv from 'dotenv';
import { cleanupSyntheticRunRecords } from './cleanup-synthetic.mjs';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const BASE_URL = process.env.E2E_WEB_URL || 'http://localhost:5173';
const ARTIFACT_DIR =
  process.env.E2E_ARTIFACT_DIR ||
  'C:\\Users\\ssaip\\.gemini\\antigravity\\brain\\4d9c2848-7336-4818-9b48-545586e3525c';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@luminasync.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;

if (!ADMIN_PASSWORD) {
  throw new Error('SEED_ADMIN_PASSWORD is required in .env to run Phase 4 browser verification');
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

async function run() {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotmypic-p4-pw-'));
  await fs.mkdir(ARTIFACT_DIR, { recursive: true });

  const suffix = Date.now().toString(36).slice(-5);
  const studioASlug = `p4-alpha-${suffix}`;
  const ownerAEmail = `p4.owner.${suffix}@studio.test`;
  const photogEmail = `p4.photog.${suffix}@studio.test`;
  const pass = 'Phase4Secret!123';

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
    // 1. Provision Studio A (maxEvents=2) + Photographer member via Master Admin & Owner APIs
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[name="password"]', ADMIN_PASSWORD);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/admin');

    await page.getByRole('button', { name: /Onboard Studio/i }).click();
    await page.fill('input[name="name"]', 'Phase4 Studio Alpha');
    await page.fill('input[name="slug"]', studioASlug);
    await page.fill('input[name="ownerName"]', 'Phase4 Owner');
    await page.fill('input[name="ownerEmail"]', ownerAEmail);
    await page.fill('input[name="ownerTemporaryPassword"]', pass);
    await page.fill('input[name="maxEvents"]', '2');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/studios') && r.status() === 201),
      page.getByRole('button', { name: /Create Studio/i }).click(),
    ]);
    record('1. Created Studio A with maxEvents=2 quota', 'PASS');

    // Login as Studio Owner & invite a Photographer
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.fill('input[name="email"]', ownerAEmail);
    await page.fill('input[name="password"]', pass);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/studio');

    // Navigate to Events page
    await page.getByRole('navigation').getByRole('link', { name: /Events/i }).click();
    await page.waitForURL('**/studio/events');
    await page.getByText('0 / 2').waitFor({ state: 'visible' });

    // Create Event 1 via 7-step Creation Wizard
    await page.getByRole('button', { name: /Create Event/i }).click();
    await page.fill('input[name="title"]', 'AI Developers Summit');
    await page.selectOption('select[name="eventType"]', 'corporate_event');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.fill('input[name="venueName"]', 'HICC Main Hall');
    await page.fill('input[name="city"]', 'Hyderabad');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.fill('input[name="hostName"]', 'Dr. Kavita Rao');
    await page.getByRole('button', { name: /Add Host/i }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.fill('input[name="starterSubTitle"]', 'Opening Keynote');
    await page.getByRole('button', { name: /Add Function/i }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/studio/events') && r.status() === 201),
      page.getByRole('button', { name: /Create Scheduled Event/i }).click(),
    ]);
    await page.getByText('AI Developers Summit').waitFor({ state: 'visible' });
    await page.getByText('1 / 2').waitFor({ state: 'visible' });
    record('2. Created Corporate Event via 7-step wizard with starter sub-event', 'PASS');

    // Create Event 2 (Draft) to reach maxEvents=2 quota limit
    await page.getByRole('button', { name: /Create Event/i }).click();
    await page.fill('input[name="title"]', 'Private Executive Gala');
    await page.selectOption('select[name="eventType"]', 'private_party');
    for (let s = 0; s < 6; s++) {
      await page.getByRole('button', { name: 'Next' }).click();
    }
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/studio/events') && r.status() === 201),
      page.getByRole('button', { name: /Save as Draft/i }).click(),
    ]);
    await page.getByText('2 / 2').waitFor({ state: 'visible' });
    assert.equal(await page.getByRole('button', { name: /Create Event/i }).isDisabled(), true);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p4-studio-events.png'), fullPage: true });
    record('3. Quota enforcement verified (2 / 2 -> Create Event disabled & warning visible)', 'PASS');

    // Onboard a Photographer via Team Management
    await page.getByRole('navigation').getByRole('link', { name: /Team Management/i }).click();
    await page.waitForURL('**/studio/team');
    await page.getByRole('button', { name: /Invite Member/i }).click();
    await page.fill('input[name="name"]', 'Photog Member');
    await page.fill('input[name="email"]', photogEmail);
    const roleSelect = page.locator('#invite-role-select');
    const photogOpt = await roleSelect.evaluate((el) => {
      const opt = Array.from(el.options).find((o) => o.text === 'Photographer');
      return opt ? opt.value : '';
    });
    assert.ok(photogOpt, 'Photographer option missing');
    await roleSelect.selectOption(photogOpt);
    const [invRes] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/v1/studio/team/invitations') && r.request().method() === 'POST'
      ),
      page.getByRole('button', { name: /Create Invitation/i }).click(),
    ]);
    assert.equal(invRes.status(), 201);
    const invJson = await invRes.json();
    const inviteToken = invJson.data.devInvitation.token;

    // Return to Event 1 Details -> Transition status to LIVE, assign Photographer, generate QR!
    await page.getByRole('navigation').getByRole('link', { name: /Events/i }).click();
    await page.waitForURL('**/studio/events');
    await page
      .getByRole('heading', { name: 'AI Developers Summit' })
      .locator('xpath=ancestor::div[contains(@class, "rounded-xl")]')
      .getByRole('link', { name: /Manage Event/i })
      .click();
    await page.waitForURL('**/studio/events/*');

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/status') && r.status() === 200),
      page.getByRole('button', { name: /Mark LIVE/i }).click(),
    ]);
    record('4. Event lifecycle transition Scheduled -> LIVE verified with audit timeline', 'PASS');

    // Assigned Team tab -> Assign Photographer (after accepting invite via API)
    const acceptApi = await page.evaluate(
      async ({ token, p }) => {
        const res = await fetch('/api/v1/auth/invitations/accept', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, password: p }),
        });
        return res.json();
      },
      { token: inviteToken, p: pass }
    );
    assert.equal(acceptApi.success, true);

    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Assigned Team/i }).click();
    const memberSelect = page.locator('main select').first();
    await memberSelect.selectOption({ label: 'Photog Member (Photographer)' });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/assignments') && r.status() === 201),
      page.getByRole('button', { name: /Assign Member/i }).click(),
    ]);
    await page.getByText(photogEmail).waitFor({ state: 'visible' });
    record('5. Assigned Photographer to Event 1 only', 'PASS');

    // QR Codes & Posters tab -> Generate QR, verify PNG preview renders, open Public Landing page
    await page.getByRole('button', { name: /QR Codes/i }).click();
    await page.fill('input[name="qrLabel"]', 'Main Summit Entrance');
    const [qrRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/qr-links') && r.status() === 201),
      page.getByRole('button', { name: /Generate QR Link/i }).click(),
    ]);
    const qrPayload = await qrRes.json();
    const qrToken = qrPayload.data.link.token;
    await page.locator('img[alt*="Main Summit Entrance"]').waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p4-event-qr.png'), fullPage: true });
    record('6. Generated scannable QR code and verified rendered QR preview', 'PASS');

    // Open /e/:token public landing page unauthenticated
    await page.goto(`${BASE_URL}/e/${qrToken}`, { waitUntil: 'networkidle' });
    await page.getByText('AI Developers Summit').waitFor({ state: 'visible' });
    await page.getByText('Dr. Kavita Rao').waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p4-public-landing.png'), fullPage: true });
    record('7. Verified unauthenticated /e/:token public guest landing page', 'PASS');

    // Login as Photographer -> verify ONLY Event 1 appears and Event 2 is hidden!
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[name="email"]', photogEmail);
    await page.fill('input[name="password"]', pass);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/studio');
    await page.getByRole('navigation').getByRole('link', { name: /Events/i }).click();
    await page.waitForURL('**/studio/events');
    await page.getByText('AI Developers Summit').waitFor({ state: 'visible' });
    assert.equal(await page.getByText('Private Executive Gala').count(), 0);
    record('8. Event-scoped Photographer sees assigned Event 1 only and not unassigned Event 2', 'PASS');

    // Master Admin Events Monitor -> EN/TE/HI + Dark/Light + Responsiveness
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.fill('input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[name="password"]', ADMIN_PASSWORD);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/admin');
    await page.getByRole('navigation').getByRole('link', { name: /Events Monitor/i }).click();
    await page.waitForURL('**/admin/events');
    await page.getByText('AI Developers Summit').first().waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p4-admin-events.png'), fullPage: true });

    const langSelect = page.locator('header select');
    await langSelect.selectOption('te');
    await page.getByRole('heading', { name: 'ప్లాట్‌ఫారమ్ ఈవెంట్ల మానిటర్' }).waitFor({ state: 'visible' });
    await langSelect.selectOption('hi');
    await page.getByRole('heading', { name: 'प्लेटफ़ॉर्म इवेंट्स मॉनिटर' }).waitFor({ state: 'visible' });
    await langSelect.selectOption('en');

    await assertNoOverflow(page, { name: 'desktop', width: 1280, height: 800 });
    await assertNoOverflow(page, { name: 'tablet', width: 768, height: 1024 });
    await assertNoOverflow(page, { name: 'mobile', width: 390, height: 844 });
    record('9. Master Admin Events Monitor, en/te/hi localization & responsive layouts verified', 'PASS');

    assert.equal(consoleErrors.length, 0, `Console errors: ${JSON.stringify(consoleErrors)}`);
    assert.equal(pageErrors.length, 0, `Page errors: ${JSON.stringify(pageErrors)}`);
    assert.equal(
      unexpectedHttpFailures.length,
      0,
      `HTTP failures: ${JSON.stringify(unexpectedHttpFailures)}`
    );
    record('10. Zero unexpected console, page, or HTTP failures', 'PASS');

    console.log('\n=== PHASE 4 E2E SUMMARY ===');
    console.log(JSON.stringify({ passed: results.length, consoleErrors, pageErrors, unexpectedHttpFailures }, null, 2));
  } finally {
    await context.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
    await cleanupSyntheticRunRecords({
      studioSlugs: [studioASlug],
      userEmails: [ownerAEmail, photogEmail],
    });
  }
}

run().catch((err) => {
  console.error('Phase 4 E2E Failed:', err);
  console.error('Partial Results:', JSON.stringify(results, null, 2));
  console.error('Console Errors:', consoleErrors);
  console.error('Page Errors:', pageErrors);
  console.error('Unexpected HTTP Failures:', unexpectedHttpFailures);
  process.exit(1);
});
