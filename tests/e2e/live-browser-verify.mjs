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
  throw new Error('SEED_ADMIN_PASSWORD is required in .env to run live browser verification');
}

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const results = [];
const consoleErrors = [];
const pageErrors = [];
const unexpectedHttpFailures = [];
let allowExpected401 = false;
let allowExpected403 = false;

function record(step, status, details = '') {
  results.push({ step, status, details });
  console.log(`[${status}] ${step}${details ? ` — ${details}` : ''}`);
}

async function run() {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotmypic-pw-profile-'));
  await fs.mkdir(ARTIFACT_DIR, { recursive: true });

  const runSuffix = Date.now().toString(36).slice(-5);
  const studioASlug = `studio-alpha-${runSuffix}`;
  const studioBSlug = `studio-beta-${runSuffix}`;
  const ownerAEmail = `alpha.${runSuffix}@studio.test`;
  const ownerBEmail = `beta.${runSuffix}@studio.test`;
  const ownerAPass = 'AlphaPassword!123';
  const ownerBPass = 'BetaPassword!123';

  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME_PATH,
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: ['--no-first-run', '--no-default-browser-check'],
  });

  const page = context.pages()[0] || (await context.newPage());

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (allowExpected401 && text.includes('401')) return;
      if (allowExpected403 && text.includes('403')) return;
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400) {
      if (allowExpected401 && status === 401 && url.includes('/auth/login')) return;
      if (allowExpected403 && status === 403) return;
      unexpectedHttpFailures.push({ status, url });
    }
  });

  try {
    // 1. Open unauthenticated protected route -> redirect to /login
    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
    await page.waitForURL('**/login');
    const brandText = await page.locator('h1').first().textContent();
    assert.ok(brandText && brandText.includes('LuminaSync'), `Expected LuminaSync branding, got ${brandText}`);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'e2e-login.png'), fullPage: true });
    record('1. App load & unauthenticated redirect to /login with centralized branding', 'PASS', brandText.trim());

    // 2. Invalid credential rejection
    allowExpected401 = true;
    await page.fill('input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[name="password"]', 'WrongPassword123!');
    const [badLoginRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login')),
      page.click('button[type="submit"]'),
    ]);
    assert.equal(badLoginRes.status(), 401);
    const errBanner = page.locator('form').locator('..').locator('div.bg-red-50, div[class*="text-red"]');
    await errBanner.first().waitFor({ state: 'visible', timeout: 5000 });
    const errText = await errBanner.first().textContent();
    allowExpected401 = false;
    record('2. Invalid credential rejection', 'PASS', errText?.trim());

    // 3. Master Super Admin authentication
    await page.fill('input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[name="password"]', ADMIN_PASSWORD);
    const [okLoginRes, initialStudiosRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login')),
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/studios') && r.request().method() === 'GET'),
      page.click('button[type="submit"]'),
    ]);
    assert.equal(okLoginRes.status(), 200);
    assert.equal(initialStudiosRes.status(), 200);
    await page.waitForURL('**/admin');
    await page.locator('h1').waitFor({ state: 'visible' });
    await page.getByText('Loading workspace...').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    record('3. Master Super Admin login & dashboard load', 'PASS');

    // Read initial KPI counts directly from DOM (first 3 cards: Total, Active, Suspended Studios)
    const readKpis = async () => {
      const cards = await page.locator('div.grid.gap-4 p.text-3xl').allTextContents();
      return cards.slice(0, 3).map((n) => Number.parseInt(n.trim(), 10));
    };
    const [initialTotal, initialActive, initialSuspended] = await readKpis();

    // 4. Create Studio A
    await page.getByRole('button', { name: /Onboard Studio/i }).click();
    await page.fill('input[name="name"]', 'Studio Alpha');
    await page.fill('input[name="slug"]', studioASlug);
    await page.fill('input[name="ownerName"]', 'Alpha Owner');
    await page.fill('input[name="ownerEmail"]', ownerAEmail);
    await page.fill('input[name="ownerTemporaryPassword"]', ownerAPass);
    await page.fill('input[name="storageGb"]', '25');
    await page.fill('input[name="maxEvents"]', '40');
    await page.fill('input[name="maxTeamMembers"]', '20');
    await page.fill('input[name="maxDevices"]', '12');

    const [createARes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/studios') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Create studio/i }).click(),
    ]);
    assert.equal(createARes.status(), 201);
    const studioAData = (await createARes.json()).data.studio;
    await page.getByText(studioASlug).waitFor({ state: 'visible' });
    record('4. Create Studio A with owner & custom quotas', 'PASS', `id=${studioAData.id}`);

    // 5. Create Studio B
    await page.getByRole('button', { name: /Onboard Studio/i }).click();
    await page.fill('input[name="name"]', 'Studio Beta');
    await page.fill('input[name="slug"]', studioBSlug);
    await page.fill('input[name="ownerName"]', 'Beta Owner');
    await page.fill('input[name="ownerEmail"]', ownerBEmail);
    await page.fill('input[name="ownerTemporaryPassword"]', ownerBPass);
    await page.fill('input[name="storageGb"]', '15');
    await page.fill('input[name="maxEvents"]', '10');
    await page.fill('input[name="maxTeamMembers"]', '5');
    await page.fill('input[name="maxDevices"]', '4');

    const [createBRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/studios') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Create studio/i }).click(),
    ]);
    assert.equal(createBRes.status(), 201);
    const studioBData = (await createBRes.json()).data.studio;
    await page.getByText(studioBSlug).waitFor({ state: 'visible' });

    const [afterCreateTotal, afterCreateActive, afterCreateSuspended] = await readKpis();
    assert.equal(afterCreateTotal, initialTotal + 2);
    assert.equal(afterCreateActive, initialActive + 2);
    assert.equal(afterCreateSuspended, initialSuspended);
    record('5. Create Studio B & verify DB-backed KPI counts', 'PASS', `total=${afterCreateTotal}, active=${afterCreateActive}`);

    // 6. Edit Studio A name & quotas
    const rowA = page.locator('tr', { hasText: studioASlug });
    await rowA.getByRole('button', { name: /Edit/i }).click();
    await page.fill('input[name="name"]', 'Studio Alpha Prime');
    await page.fill('input[name="maxEvents"]', '50');
    const [patchRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/v1/admin/studios/${studioAData.id}`) && r.request().method() === 'PATCH'),
      page.getByRole('button', { name: /Save changes/i }).click(),
    ]);
    assert.equal(patchRes.status(), 200);
    await rowA.getByText('Studio Alpha Prime').waitFor({ state: 'visible' });
    await rowA.getByText('25 GB / 50 ev / 20 team').waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'e2e-admin-dashboard.png'), fullPage: true });
    record('6. Update Studio A details & quotas via PATCH API', 'PASS', '25 GB / 50 ev / 20 team');

    // 7. Suspend & Reactivate Studio B
    const rowB = page.locator('tr', { hasText: studioBSlug });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/suspend`) && r.status() === 200),
      rowB.getByRole('button', { name: /Suspend/i }).click(),
    ]);
    await rowB.getByText('suspended').waitFor({ state: 'visible' });
    const [, activeWhileSusp, suspendedWhileSusp] = await readKpis();
    assert.equal(activeWhileSusp, initialActive + 1);
    assert.equal(suspendedWhileSusp, initialSuspended + 1);

    await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/activate`) && r.status() === 200),
      rowB.getByRole('button', { name: /Activate/i }).click(),
    ]);
    await rowB.getByText('active').waitFor({ state: 'visible' });
    const [, activeAfterReact, suspendedAfterReact] = await readKpis();
    assert.equal(activeAfterReact, initialActive + 2);
    assert.equal(suspendedAfterReact, initialSuspended);
    record('7. Studio suspension & reactivation lifecycle', 'PASS');

    // 8. Session refresh test (clear sessionStorage accessToken, reload, confirm /auth/refresh restores session)
    await page.evaluate(() => window.sessionStorage.removeItem('smp_access_token'));
    const [refreshRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/refresh') && r.request().method() === 'POST'),
      page.reload({ waitUntil: 'networkidle' }),
    ]);
    assert.equal(refreshRes.status(), 200);
    await page.waitForURL('**/admin');
    await page.getByText(studioASlug).waitFor({ state: 'visible' });
    record('8. Session persistence via refresh token rotation on reload', 'PASS');

    // 9. Localization switching (en -> te -> hi -> en) & Dark/Light theme toggle
    const langSelect = page.locator('select');
    await langSelect.selectOption('te');
    await page.getByText('మాస్టర్ సూపర్ అడ్మిన్').waitFor({ state: 'visible' });
    await langSelect.selectOption('hi');
    await page.getByText('मास्टर सुपर एडमिन').waitFor({ state: 'visible' });
    await langSelect.selectOption('en');
    await page.getByRole('heading', { name: 'Master Super Admin' }).waitFor({ state: 'visible' });

    const themeBtn = page.locator('header button[aria-label*="mode" i]');
    await themeBtn.click();
    const hasDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    assert.equal(hasDark, true);
    await themeBtn.click();
    record('9. Localization (en/te/hi) & dark/light theme toggle', 'PASS');

    // 10. Desktop (1280x800), Tablet (768x1024), Mobile (390x844) responsiveness
    for (const vp of [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(100);
      const overflowInfo = await page.evaluate(() => {
        const vw = window.innerWidth;
        const sw = document.documentElement.scrollWidth;
        const culprits = [];
        if (sw > vw) {
          for (const el of document.querySelectorAll('aside, header, main, div')) {
            const r = el.getBoundingClientRect();
            if (r.right > vw + 1 || el.scrollWidth > el.clientWidth + 1) {
              culprits.push(`${el.tagName}.${String(el.className).slice(0, 50)} rect=[${Math.round(r.left)}..${Math.round(r.right)}] sw=${el.scrollWidth} cw=${el.clientWidth}`);
              if (culprits.length >= 10) break;
            }
          }
        }
        return { vw, sw, overflow: sw > vw, culprits };
      });
      assert.equal(
        overflowInfo.overflow,
        false,
        `Horizontal overflow detected on ${vp.name} (${vp.width}px): ${JSON.stringify(overflowInfo)}`
      );
      if (vp.name === 'mobile') {
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'e2e-mobile-admin.png'), fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    record('10. Responsive layout (desktop/tablet/mobile)', 'PASS');

    // 11. Logout
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/logout') && r.status() === 200),
      page.getByRole('button', { name: /Sign out/i }).click(),
    ]);
    await page.waitForURL('**/login');
    record('11. Master Admin logout & token cleanup', 'PASS');

    // 12. Login as Studio A Owner & verify quotas
    await page.fill('input[name="email"]', ownerAEmail);
    await page.fill('input[name="password"]', ownerAPass);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/studio');
    await page.getByText('Studio Alpha Prime').waitFor({ state: 'visible' });
    await page.getByText('25 GB').waitFor({ state: 'visible' });
    await page.getByText('50', { exact: true }).waitFor({ state: 'visible' });
    await page.getByText('1 / 20', { exact: true }).waitFor({ state: 'visible' });
    await page.getByText('12', { exact: true }).waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'e2e-studio-a.png'), fullPage: true });
    record('12. Studio A Owner login & isolated dashboard/quotas', 'PASS');

    // 13. Studio A Owner cannot access /admin route or Studio B / Admin APIs
    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
    await page.waitForURL('**/studio');

    allowExpected403 = true;
    const securityChecks = await page.evaluate(
      async ({ studioBId }) => {
        const token = window.sessionStorage.getItem('smp_access_token');
        const adminRes = await fetch('/api/v1/admin/studios', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const crossTenantRes = await fetch(`/api/v1/studio/${studioBId}/summary`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return { adminStatus: adminRes.status, crossTenantStatus: crossTenantRes.status };
      },
      { studioBId: studioBData.id }
    );
    allowExpected403 = false;
    assert.equal(securityChecks.adminStatus, 403);
    assert.equal(securityChecks.crossTenantStatus, 403);
    record('13. Studio A blocked from /admin UI, Admin API (403), and Studio B API (403)', 'PASS');

    // 14. Logout & Login as Studio B Owner -> verify Studio B isolation
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');

    await page.fill('input[name="email"]', ownerBEmail);
    await page.fill('input[name="password"]', ownerBPass);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/studio');
    await page.getByText('Studio Beta').waitFor({ state: 'visible' });
    await page.getByText('15 GB').waitFor({ state: 'visible' });

    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
    await page.waitForURL('**/studio');

    allowExpected403 = true;
    const crossBStatus = await page.evaluate(
      async ({ studioAId }) => {
        const token = window.sessionStorage.getItem('smp_access_token');
        const res = await fetch(`/api/v1/studio/${studioAId}/summary`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return res.status;
      },
      { studioAId: studioAData.id }
    );
    allowExpected403 = false;
    assert.equal(crossBStatus, 403);
    record('14. Studio B Owner login, isolated dashboard & blocked from Studio A/Admin', 'PASS');

    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${JSON.stringify(consoleErrors)}`);
    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${JSON.stringify(pageErrors)}`);
    assert.equal(
      unexpectedHttpFailures.length,
      0,
      `Unexpected HTTP failures: ${JSON.stringify(unexpectedHttpFailures)}`
    );
    record('15. Zero unexpected browser console errors, page errors, or HTTP failures', 'PASS');

    console.log('\n=== SUMMARY ===');
    console.log(JSON.stringify({ passed: results.length, consoleErrors, pageErrors, unexpectedHttpFailures }, null, 2));
  } finally {
    await context.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
    await cleanupSyntheticRunRecords({
      studioSlugs: [studioASlug, studioBSlug],
      userEmails: [ownerAEmail, ownerBEmail],
    });
  }
}

run().catch((err) => {
  console.error('E2E Verification Failed:', err);
  console.error('Partial Results:', JSON.stringify(results, null, 2));
  console.error('Console Errors:', consoleErrors);
  console.error('Page Errors:', pageErrors);
  console.error('Unexpected HTTP Failures:', unexpectedHttpFailures);
  process.exit(1);
});
