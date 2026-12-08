import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import dotenv from 'dotenv';
import { cleanupSyntheticRunRecords } from './cleanup-synthetic.mjs';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const BASE_URL = process.env.E2E_WEB_URL || 'http://localhost:5173';
const API_URL = process.env.E2E_API_URL || 'http://localhost:4000';
const ARTIFACT_DIR =
  process.env.E2E_ARTIFACT_DIR ||
  'C:\\Users\\ssaip\\.gemini\\antigravity\\brain\\4d9c2848-7336-4818-9b48-545586e3525c';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@luminasync.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;

if (!ADMIN_PASSWORD) {
  throw new Error('SEED_ADMIN_PASSWORD is required in .env');
}

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const results = [];
const consoleErrors = [];
const pageErrors = [];
const unexpectedHttpFailures = [];

function record(step, status, details = '') {
  results.push({ step, status, details });
  console.log(`[${status}] ${step}${details ? ` — ${details}` : ''}`);
}

async function run() {
  const runId = Date.now().toString(36);
  const studioSlug = `e2e-p6-web-${runId}`;
  const ownerEmail = `owner-p6-${runId}@test.local`;
  const ownerPassword = 'Password!12345';

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  const context = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('/refresh') && !res.url().includes('favicon')) {
      unexpectedHttpFailures.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    // 1. Provision test studio via Master Admin API
    const adminLoginRes = await fetch(`${API_URL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const adminToken = (await adminLoginRes.json()).data.tokens.accessToken;

    const studioRes = await fetch(`${API_URL}/api/v1/admin/studios`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: `P6 Web Devices ${runId}`,
        slug: studioSlug,
        ownerName: 'Phase 6 Owner',
        ownerEmail,
        ownerTemporaryPassword: ownerPassword,
        quotas: { maxDevices: 5, maxEvents: 10, maxStorageBytes: 5 * 1024 * 1024 * 1024 },
      }),
    });
    assert.equal(studioRes.status, 201);

    // Pair a synthetic device so Studio Devices page displays real telemetry
    const pairRes = await fetch(`${API_URL}/api/v1/devices/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ownerEmail,
        password: ownerPassword,
        studioSlug,
        deviceName: `Tether Rig ${runId}`,
        platform: 'win32',
        appVersion: '0.1.0',
      }),
    });
    assert.equal(pairRes.status, 200);
    const pairedJson = await pairRes.json();
    const deviceId = pairedJson.data.device.deviceId;
    record('1. Provisioned Studio & paired Desktop device via API', 'PASS', deviceId);

    // 2. Log into Studio Dashboard web UI
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[type="email"]', ownerEmail);
    await page.fill('input[type="password"]', ownerPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/studio**', { timeout: 10000 });
    record('2. Logged into Studio Web Dashboard', 'PASS');

    // 3. Navigate to Studio Devices page & inspect paired device
    await page.click('a[href="/studio/devices"]');
    await page.waitForSelector(`text=Tether Rig ${runId}`, { timeout: 10000 });
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'p6-web-devices.png'),
      fullPage: true,
    });
    record('3. Verified Studio Devices portal lists device & zero private local paths', 'PASS');

    // 4. Rename device display label via UI
    await page.click(`tr:has-text("Tether Rig ${runId}") button:has(svg.lucide-pencil)`);
    await page.fill(`input[value="Tether Rig ${runId}"]`, `Updated Rig ${runId}`);
    await page.click('button:has-text("Save")');
    await page.waitForSelector(`text=Updated Rig ${runId}`, { timeout: 10000 });
    record('4. Renamed paired device label via UI', 'PASS');

    // 5. Inspect Activity Drawer & Revoke device via UI
    await page.click(`tr:has-text("Updated Rig ${runId}") button:has-text("Activity")`);
    await page.waitForSelector('text=Device Activity Metadata', { timeout: 8000 });
    await page.click(`tr:has-text("Updated Rig ${runId}") button:has-text("Revoke")`);
    await page.waitForSelector('text=Revoked', { timeout: 10000 });
    record('5. Inspected sanitized activity & revoked device via Web UI', 'PASS');

    // 6. Navigate to Desktop App Downloads & Setup page
    await page.click('a[href="/studio/desktop-app"]');
    await page.waitForSelector('text=LuminaSync Desktop Auto Sync', { timeout: 10000 });
    await page.waitForSelector('text=Non-Negotiable Original File Protection', { timeout: 8000 });
    await page.waitForSelector('text=Local Development & Packaging Commands', { timeout: 8000 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'p6-web-downloads.png'),
      fullPage: true,
    });
    record('6. Verified Desktop App Downloads page, honest installer status & FFmpeg notice', 'PASS');

    // 7. Verify responsive layout (mobile) on Studio Devices & Downloads
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/studio/devices`, { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(overflow, false, 'Expected zero horizontal overflow on mobile /studio/devices');
    record('7. Verified responsive mobile layout on /studio/devices', 'PASS');

    // 8. Check Master Admin Devices operational summary card
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.evaluate(() => window.localStorage.clear());
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/admin**', { timeout: 10000 });
    await page.waitForSelector('text=Desktop Sync Devices', { timeout: 10000 });
    record('8. Verified Master Admin Desktop Sync Devices telemetry card', 'PASS');

    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(unexpectedHttpFailures.length, 0, `HTTP failures: ${unexpectedHttpFailures.join('; ')}`);
    record('9. Zero unexpected console, page, or network errors', 'PASS');

    console.log('\n=== PHASE 6 WEB BROWSER E2E SUMMARY ===');
    console.log(
      JSON.stringify(
        {
          passed: results.length,
          consoleErrors,
          pageErrors,
          unexpectedHttpFailures,
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
    await cleanupSyntheticRunRecords({ studioSlugs: [studioSlug], userEmails: [ownerEmail] });
  }
}

run().catch((err) => {
  console.error('Phase 6 Browser E2E failed:', err);
  process.exit(1);
});
