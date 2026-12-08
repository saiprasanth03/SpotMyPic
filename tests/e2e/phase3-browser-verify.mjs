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
  throw new Error('SEED_ADMIN_PASSWORD is required in .env to run Phase 3 browser verification');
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
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spotmypic-p3-pw-'));
  await fs.mkdir(ARTIFACT_DIR, { recursive: true });

  const suffix = Date.now().toString(36).slice(-5);
  const studioASlug = `p3-alpha-${suffix}`;
  const studioBSlug = `p3-beta-${suffix}`;
  const ownerAEmail = `p3.owner.a.${suffix}@studio.test`;
  const ownerBEmail = `p3.owner.b.${suffix}@studio.test`;
  const member1Email = `p3.photog.${suffix}@studio.test`;
  const member2Email = `p3.editor.${suffix}@studio.test`;
  const pass = 'Phase3Secret!123';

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
    // 1. Setup Studio A (quota maxTeamMembers=3) & Studio B via Master Admin
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[name="password"]', ADMIN_PASSWORD);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/admin');

    // Create Studio A with maxTeamMembers = 3
    await page.getByRole('button', { name: /Onboard Studio/i }).click();
    await page.fill('input[name="name"]', 'Phase3 Alpha Studio');
    await page.fill('input[name="slug"]', studioASlug);
    await page.fill('input[name="ownerName"]', 'Alpha Owner');
    await page.fill('input[name="ownerEmail"]', ownerAEmail);
    await page.fill('input[name="ownerTemporaryPassword"]', pass);
    await page.fill('input[name="maxTeamMembers"]', '3');
    const [createARes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/studios') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Create studio/i }).click(),
    ]);
    assert.equal(createARes.status(), 201);

    // Create Studio B
    await page.getByRole('button', { name: /Onboard Studio/i }).click();
    await page.fill('input[name="name"]', 'Phase3 Beta Studio');
    await page.fill('input[name="slug"]', studioBSlug);
    await page.fill('input[name="ownerName"]', 'Beta Owner');
    await page.fill('input[name="ownerEmail"]', ownerBEmail);
    await page.fill('input[name="ownerTemporaryPassword"]', pass);
    const [createBRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/studios') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Create studio/i }).click(),
    ]);
    assert.equal(createBRes.status(), 201);
    const studioBId = (await createBRes.json()).data.studio.id;

    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    record('1. Provisioned two test studios (Studio A maxTeamMembers=3, Studio B)', 'PASS');

    // 2. Log in as Studio A Owner & verify Studio Dashboard + Team Management
    await page.fill('input[name="email"]', ownerAEmail);
    await page.fill('input[name="password"]', pass);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/studio');
    await page.getByText('1 / 3').waitFor({ state: 'visible' });

    await page.getByRole('navigation').getByRole('link', { name: /Team Management/i }).click();
    await page.waitForURL('**/studio/team');
    await page.getByRole('heading', { name: /Team Management/i }).waitFor({ state: 'visible' });
    record('2. Studio Owner login & Team Management page load (1 / 3 seats)', 'PASS');

    // 3. Invite Member 1 with predefined Photographer role
    await page.getByRole('button', { name: /Invite Member/i }).click();
    await page.fill('input[name="name"]', 'Kiran Photographer');
    await page.fill('input[name="email"]', member1Email);
    await page.fill('input[name="phone"]', '+919876543210');

    const roleSelect = page.locator('#invite-role-select');
    const photogOptionValue = await roleSelect.evaluate((el) => {
      const opt = Array.from(el.options).find((o) => o.text === 'Photographer');
      return opt ? opt.value : '';
    });
    assert.ok(photogOptionValue, 'Photographer predefined role option missing');
    await roleSelect.selectOption(photogOptionValue);

    const [invRes] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/v1/studio/team/invitations') && r.request().method() === 'POST'
      ),
      page.getByRole('button', { name: /Create Invitation/i }).click(),
    ]);
    assert.equal(invRes.status(), 201);
    const acceptUrl = (await invRes.json()).data.devInvitation.acceptUrl;
    await page.getByText(acceptUrl).waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p3-studio-team.png'), fullPage: true });
    record('3. Created invitation for Photographer role & displayed dev-only invite URL', 'PASS');

    // 4. Logout & Accept invitation via /accept-invitation UI
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');

    await page.goto(`${BASE_URL}${acceptUrl}`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p3-accept-invite.png'), fullPage: true });
    await page.fill('input[name="password"]', pass);
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/v1/auth/invitations/accept') && r.status() === 200
      ),
      page.getByRole('button', { name: /Accept & join studio/i }).click(),
    ]);
    await page.waitForURL('**/studio');
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p3-restricted-member.png'), fullPage: true });

    // Restricted Photographer sidebar must NOT show Team Management or Roles & Permissions
    assert.equal(await page.getByRole('navigation').getByRole('link', { name: /Team Management/i }).count(), 0);
    assert.equal(await page.getByRole('navigation').getByRole('link', { name: /Roles & Permissions/i }).count(), 0);

    // Direct navigation to /studio/team or /studio/roles redirects to /studio
    await page.goto(`${BASE_URL}/studio/team`, { waitUntil: 'networkidle' });
    await page.waitForURL('**/studio');
    await page.goto(`${BASE_URL}/studio/roles`, { waitUntil: 'networkidle' });
    await page.waitForURL('**/studio');

    // Backend API blocks unauthorized role/team/cross-tenant requests with 403
    allowExpected403 = true;
    const restrictedChecks = await page.evaluate(
      async ({ bId }) => {
        const token = window.sessionStorage.getItem('smp_access_token');
        const h = { Authorization: `Bearer ${token}` };
        const [teamR, rolesR, crossR] = await Promise.all([
          fetch('/api/v1/studio/team', { headers: h }),
          fetch('/api/v1/studio/roles', { headers: h }),
          fetch(`/api/v1/studio/${bId}/summary`, { headers: h }),
        ]);
        return { team: teamR.status, roles: rolesR.status, cross: crossR.status };
      },
      { bId: studioBId }
    );
    allowExpected403 = false;
    assert.deepEqual(restrictedChecks, { team: 403, roles: 403, cross: 403 });
    record('4. Accepted invite as Photographer; restricted nav, route guards, and 403 API checks passed', 'PASS');

    // 5. Log back in as Studio A Owner -> Create Custom Role "Senior Photographer"
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.fill('input[name="email"]', ownerAEmail);
    await page.fill('input[name="password"]', pass);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/studio');

    await page.getByRole('navigation').getByRole('link', { name: /Roles & Permissions/i }).click();
    await page.waitForURL('**/studio/roles');
    await page.getByText('Studio Owner').first().waitFor({ state: 'visible' });

    await page.getByRole('button', { name: /Create Custom Role/i }).click();
    await page.fill('input[placeholder="Senior Photographer"]', 'Senior Photographer');
    await page.fill('input[placeholder="Lead event photographer role"]', 'Lead photographer with team view');

    // Clone Photographer and add team.read permission
    const cloneVal = await page.locator('#clone-role-select').evaluate((el) => {
      const opt = Array.from(el.options).find((o) => o.text.startsWith('Photographer'));
      return opt ? opt.value : '';
    });
    await page.locator('#clone-role-select').selectOption(cloneVal);
    await page.locator('label', { hasText: 'team.read' }).locator('input[type="checkbox"]').check();

    const [createRoleRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/studio/roles') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Save changes/i }).click(),
    ]);
    assert.equal(createRoleRes.status(), 201);
    const customRoleId = (await createRoleRes.json()).data.role.id;
    await page.getByText('Senior Photographer').waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'p3-studio-roles.png'), fullPage: true });
    record('5. Created custom role "Senior Photographer" with permission configuration', 'PASS');

    // 6. Assign custom role to Member 1, view details drawer, suspend & reactivate Member 1
    await page.getByRole('navigation').getByRole('link', { name: /Team Management/i }).click();
    await page.waitForURL('**/studio/team');
    const rowM1 = page.locator('tr', { hasText: member1Email });
    await rowM1.getByRole('button', { name: /Change Role/i }).click();
    await page.locator('select[aria-label="Assign Role"]').selectOption(customRoleId);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/roles') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Save changes/i }).click(),
    ]);
    await rowM1.getByText('Senior Photographer').waitFor({ state: 'visible' });

    // View Member Details & Activity Drawer
    await rowM1.getByRole('button', { name: /Details/i }).click();
    await page.getByText(/Member Details & Activity/i).waitFor({ state: 'visible' });
    await page.getByText('team.member.assign_role').first().waitFor({ state: 'visible' });
    await page.locator('div.fixed.inset-0.z-40 button').first().click();

    // Suspend & Reactivate Member 1
    await rowM1.getByRole('button', { name: /Suspend/i }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/suspend') && r.status() === 200),
      page.locator('div.fixed.inset-0.z-50').getByRole('button', { name: /Suspend/i }).click(),
    ]);
    await rowM1.getByText('suspended').waitFor({ state: 'visible' });

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/activate') && r.status() === 200),
      rowM1.getByRole('button', { name: /Activate/i }).click(),
    ]);
    await rowM1.getByText('active').waitFor({ state: 'visible' });
    record('6. Assigned custom role, inspected activity drawer, suspended & reactivated member', 'PASS');

    // 7. Team quota enforcement: invite 3rd seat (3 / 3) -> quota reached banner & button disabled
    await page.getByRole('button', { name: /Invite Member/i }).click();
    await page.fill('input[name="name"]', 'Editor Three');
    await page.fill('input[name="email"]', member2Email);
    await page.locator('#invite-role-select').selectOption(photogOptionValue);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/studio/team/invitations') && r.status() === 201),
      page.getByRole('button', { name: /Create Invitation/i }).click(),
    ]);
    await page.getByText('3 / 3').waitFor({ state: 'visible' });
    await page.getByText(/Team member quota reached/i).waitFor({ state: 'visible' });
    const inviteBtnDisabled = await page.getByRole('button', { name: /Invite Member/i }).isDisabled();
    assert.equal(inviteBtnDisabled, true);
    record('7. Team quota enforcement (3 / 3 reached -> banner shown & invite disabled)', 'PASS');

    // 8. Localization (en/te/hi) + Dark/Light Theme + Responsive checks on Team page
    const langSelect = page.locator('header select');
    await langSelect.selectOption('te');
    await page.getByRole('heading', { name: 'జట్టు నిర్వహణ' }).waitFor({ state: 'visible' });
    await langSelect.selectOption('hi');
    await page.getByRole('heading', { name: 'टीम प्रबंधन' }).waitFor({ state: 'visible' });
    await langSelect.selectOption('en');
    await page.getByRole('heading', { name: 'Team Management' }).waitFor({ state: 'visible' });

    const themeBtn = page.locator('header button[aria-label*="mode" i]');
    await themeBtn.click();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true);
    await themeBtn.click();

    await assertNoOverflow(page, { name: 'desktop', width: 1280, height: 800 });
    await assertNoOverflow(page, { name: 'tablet', width: 768, height: 1024 });
    await assertNoOverflow(page, { name: 'mobile', width: 390, height: 844 });
    await page.setViewportSize({ width: 1280, height: 800 });
    record('8. Localization (en/te/hi), dark/light theme & desktop/tablet/mobile responsiveness', 'PASS');

    // 9. Verify Member 1 (Senior Photographer) now sees Team Management but NOT Roles & Permissions
    await page.getByRole('button', { name: /Sign out/i }).click();
    await page.waitForURL('**/login');
    await page.fill('input[name="email"]', member1Email);
    await page.fill('input[name="password"]', pass);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL('**/studio');
    await page.getByRole('navigation').getByRole('link', { name: /Team Management/i }).waitFor({ state: 'visible' });
    assert.equal(await page.getByRole('navigation').getByRole('link', { name: /Team Management/i }).count(), 1);
    assert.equal(await page.getByRole('navigation').getByRole('link', { name: /Roles & Permissions/i }).count(), 0);
    record('9. Custom role dynamic UI navigation verified for Senior Photographer', 'PASS');

    assert.equal(consoleErrors.length, 0, `Console errors: ${JSON.stringify(consoleErrors)}`);
    assert.equal(pageErrors.length, 0, `Page errors: ${JSON.stringify(pageErrors)}`);
    assert.equal(
      unexpectedHttpFailures.length,
      0,
      `HTTP failures: ${JSON.stringify(unexpectedHttpFailures)}`
    );
    record('10. Zero unexpected console, page, or network errors', 'PASS');

    console.log('\n=== PHASE 3 E2E SUMMARY ===');
    console.log(JSON.stringify({ passed: results.length, consoleErrors, pageErrors, unexpectedHttpFailures }, null, 2));
  } finally {
    await context.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
    await cleanupSyntheticRunRecords({
      studioSlugs: [studioASlug, studioBSlug],
      userEmails: [ownerAEmail, ownerBEmail, member1Email, member2Email],
    });
  }
}

run().catch((err) => {
  console.error('Phase 3 E2E Failed:', err);
  console.error('Partial Results:', JSON.stringify(results, null, 2));
  console.error('Console Errors:', consoleErrors);
  console.error('Page Errors:', pageErrors);
  console.error('Unexpected HTTP Failures:', unexpectedHttpFailures);
  process.exit(1);
});
