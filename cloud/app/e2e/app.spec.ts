import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const problems = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  problems.set(page, list);
  page.on('console', (m) => { if (m.type() === 'error') list.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => list.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) list.push(`HTTP ${r.status()} ${r.url()}`); });
});
test.afterEach(async ({ page }) => { expect(problems.get(page), 'console errors, CSP violations or failed requests').toEqual([]); });

async function openDemo(page: Page) {
  await page.goto('/app/'); // the fictional demo is the default entry: no account, no chooser
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Good');
}
async function actAs(page: Page, name: string) {
  const select = page.getByLabel('Act as a demo person');
  const value = await select.locator('option', { hasText: name }).getAttribute('value');
  await select.selectOption(value!);
  await expect(select.locator('option:checked')).toContainText(name);
}
async function go(page: Page, path: string) {
  await page.goto(`/app${path}`);
  await expect(page.locator('main h1')).toBeVisible();
}
async function noOverflow(page: Page) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > vw + 1 && !e.closest('[role="region"], .overflow-x-auto, .overflow-auto, dialog'))
      .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)} → ${Math.round(e.getBoundingClientRect().right)}`).slice(0, 4);
    return { over: document.documentElement.scrollWidth - vw, wide };
  });
  expect(r.over, `horizontal overflow on ${page.url()}: ${r.wide.join(' ; ')}`).toBeLessThanOrEqual(1);
}
async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
}

test('the research website keeps its strict CSP, and /app/ gets the app CSP', async ({ page, request }) => {
  const site = await request.get('/');
  expect(site.headers()['content-security-policy']).toContain("default-src 'none'");
  const app = await request.get('/app/');
  const csp = app.headers()['content-security-policy'];
  expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(csp).not.toContain("default-src 'none'");
  expect((await request.get('/app/missions')).status()).toBe(200);
  expect((await request.get('/app/no-such-page')).status()).toBe(404);
  const asset = (await (await request.get('/app/')).text()).match(/\/app\/assets\/[^"]+\.js/)![0];
  const js = await request.get(asset);
  expect(js.headers()['content-type']).toContain('javascript');
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
});

test('the website offers launch, install and Android download, and never links a missing release', async ({ page }) => {
  // No release yet: the button must say so, not link to a file.
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Launch Web App' }).first()).toHaveAttribute('href', '/app/');
  await expect(page.getByRole('link', { name: 'Install Web App' })).toHaveAttribute('href', '#install');
  await expect(page.getByRole('link', { name: 'Android App: not released yet' }).first()).toHaveAttribute('href', '#get-the-app');
  await expect(page.locator('#android-status')).toContainText('no signed Android release yet');
  await expect(page.getByText(/delivers only to the project team’s own addresses/)).toBeVisible();
  await noOverflow(page);
  await axe(page);
  // A published release with APKs: link the arm64 file, list all of them. Drafts are ignored.
  await page.unroute('https://api.github.com/**');
  const asset = (name: string, size: number) => ({ name, size, browser_download_url: `https://github.com/sunnykumar-dev-105/iitf-campus/releases/download/android-v0.3.0/${name}` });
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: [
    { draft: true, prerelease: false, tag_name: 'android-v9', assets: [asset('app-arm64-v8a-release.apk', 1)] },
    { draft: false, prerelease: false, tag_name: 'android-v0.3.0', published_at: '2026-12-28T00:00:00Z', html_url: 'https://github.com/sunnykumar-dev-105/iitf-campus/releases/tag/android-v0.3.0',
      assets: [asset('app-arm64-v8a-release.apk', 37_778_404), asset('app-armeabi-v7a-release.apk', 29_224_534), asset('SHA256SUMS.txt', 300)] },
  ] }));
  await page.reload();
  const dl = page.getByRole('link', { name: /^Download Android App \(36\.0 MiB\)$/ }).first();
  await expect(dl).toHaveAttribute('href', /android-v0\.3\.0\/app-arm64-v8a-release\.apk$/);
  await expect(page.locator('#android-status')).toContainText('Release android-v0.3.0');
  await expect(page.locator('#android-status li')).toHaveCount(2);
});

test('a first visit opens the demo directly, with sign-in one link away', async ({ page }) => {
  await page.goto('/app/');
  await expect(page.getByText(/Demo campus · this browser only · fictional/)).toBeVisible();
  await expect(page.getByLabel('Act as a demo person')).toBeVisible();
  await page.getByRole('link', { name: 'Sign in to a real workspace' }).click();
  await expect(page).toHaveURL(/\/app\/\?signin$/);
  await expect(page.getByRole('heading', { name: 'Explore the demo campus' })).toBeVisible();
  await noOverflow(page);
  await axe(page);
});

test('sign-in screen states the cloud status and the email limits honestly', async ({ page }) => {
  await page.goto('/app/?signin');
  const configured = await page.getByLabel('Email').isVisible();
  if (!configured) {
    await expect(page.getByText('not connected to a cloud workspace')).toBeVisible();
  } else {
    await page.getByRole('button', { name: 'Create account' }).first().click();
    await page.getByText('Email not arriving?').click();
    await expect(page.getByText(/only delivers to the project team's own addresses/)).toBeVisible();
    await expect(page.getByRole('link', { name: /open the fictional .* demo/ })).toHaveAttribute('href', '/app/');
  }
  await noOverflow(page);
  await axe(page);
});

test('every page renders for its roles, without overflow or accessibility violations', async ({ page }) => {
  await openDemo(page);
  const tour: [string, string[]][] = [
    ['Asha Menon', ['/', '/atlas', '/plan', '/roadmap', '/performance', '/care', '/spaces', '/missions', '/evidence', '/verify', '/lab', '/workspace']],
    ['Neha Joshi', ['/approvals']],
    ['Priya Singh', ['/missions']],
  ];
  for (const [person, paths] of tour) {
    await actAs(page, person);
    for (const p of paths) {
      await go(page, p);
      await page.waitForLoadState('networkidle');
      await noOverflow(page);
      await axe(page);
    }
  }
});

test('a student is refused finance approvals', async ({ page }) => {
  await openDemo(page);
  await actAs(page, 'Priya Singh');
  await go(page, '/approvals');
  await expect(page.getByText('Not available for your role')).toBeVisible();
});

test('repair workflow: report, assign, resolve, independent verification', async ({ page }) => {
  await openDemo(page);
  const title = `Tap leaking near bench ${Date.now() % 10000}`;
  await actAs(page, 'Priya Singh');
  await page.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog');
  const place = await dialog.locator('#r-site option').nth(3).getAttribute('value');
  await dialog.locator('#r-site').selectOption(place!);
  await dialog.getByLabel('Short title').fill(title);
  await dialog.getByRole('button', { name: 'Report problem' }).click();
  await expect(page.getByText('Reported.')).toBeVisible();

  await actAs(page, 'Ravi Kulkarni');
  await go(page, '/care');
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page.getByRole('dialog').getByLabel('Assign to').selectOption({ label: 'Imran Shaikh' });
  await page.getByRole('dialog').getByRole('button', { name: 'Assign' }).click();
  await expect(page.getByText('Assigned.')).toBeVisible();
  await page.keyboard.press('Escape');

  await actAs(page, 'Imran Shaikh');
  await go(page, '/care');
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page.getByRole('dialog').getByLabel('What did you do?').fill('Replaced the tap washer and checked for drips.');
  await page.getByRole('dialog').getByRole('button', { name: 'Mark resolved' }).click();
  await expect(page.getByText('Waiting for independent verification')).toBeVisible();
  await page.keyboard.press('Escape');

  await actAs(page, 'Kabir Sen');
  await go(page, '/verify');
  const item = page.locator('article', { hasText: title });
  await item.getByRole('button', { name: 'Fixed', exact: true }).click();
  await expect(page.getByText('Verified.')).toBeVisible();
  await expect(page.locator('article', { hasText: title })).toHaveCount(0);
});

test('planning: exact plan, server re-check, finance approval reserves budget and creates projects', async ({ page }) => {
  await openDemo(page);
  await actAs(page, 'Ravi Kulkarni');
  await go(page, '/plan');
  await page.getByRole('button', { name: 'Find the best plan' }).click();
  await expect(page.getByText('optimal — search completed')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What protecting services costs' })).toBeVisible();
  await page.getByRole('button', { name: 'Budget sweep' }).click();
  await noOverflow(page);
  await axe(page);
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Submitted. The server re-checked the plan')).toBeVisible();

  await page.getByLabel('Scenario', { exact: true }).selectOption({ label: 'Tight year: ₹7 lakh' });
  await page.getByRole('button', { name: 'Find the best plan' }).click();
  await expect(page.getByText('No plan satisfies every rule')).toBeVisible();
  await expect(page.getByText('short by')).toContainText('₹30,000');
  await noOverflow(page);
  await axe(page);

  await actAs(page, 'Neha Joshi');
  await go(page, '/approvals');
  await page.getByLabel('Reason for your decision').fill('Fits the capital budget and protects access.');
  await page.getByRole('button', { name: 'Approve and reserve' }).click();
  await expect(page.getByText('Approved. Budget reserved')).toBeVisible();
  await go(page, '/roadmap');
  await expect(page.getByText('reserved')).toBeVisible();
  await expect(page.locator('li', { hasText: 'Ramp' }).first()).toBeVisible();
});

test('evidence: OCR in the browser suggests bill figures; a verifier, not the confirmer, verifies', async ({ page }) => {
  test.setTimeout(180_000);
  await openDemo(page);
  await actAs(page, 'Imran Shaikh');
  await go(page, '/evidence');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1000; c.height = 460;
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#141414'; g.font = '30px Arial, Helvetica, sans-serif';
    ['RIVERBEND POWER - FICTIONAL BILL', 'Meter No: RB-00417', 'Bill period 01/04/2026 to 30/04/2026', 'Units consumed: 4,812', 'Net amount payable Rs 45,230.50', `Ref ${Math.random().toString(36).slice(2, 10)}`]
      .forEach((t, i) => g.fillText(t, 40, 60 + i * 70));
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Photo or PDF (5 MB at most)').setInputFiles({ name: 'bill.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByRole('button', { name: 'Save evidence' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Text read by OCR')).toBeVisible({ timeout: 120_000 });
  await expect(dialog.getByLabel('Reading', { exact: true })).toHaveValue('4812');
  await expect(dialog.getByLabel('Amount (₹)')).toHaveValue('45230.5');
  await expect(dialog.getByLabel('Period start')).toHaveValue('2026-04-01');
  const site = await dialog.locator('#c-site option').nth(1).getAttribute('value');
  await dialog.locator('#c-site').selectOption(site!);
  await dialog.getByRole('button', { name: /Confirm/ }).click();
  await expect(page.getByText('Confirmed. It now waits')).toBeVisible();

  await actAs(page, 'Kabir Sen');
  await go(page, '/verify');
  await page.getByRole('button', { name: 'Matches the file' }).click();
  await expect(page.getByText('Verified.')).toBeVisible();
});

test('works offline once loaded: the demo keeps saving in the browser', async ({ page, context }) => {
  await openDemo(page);
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await expect(page.getByText('offline — demo still works')).toBeVisible();
  await page.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog');
  const place = await dialog.locator('#r-site option').nth(2).getAttribute('value');
  await dialog.locator('#r-site').selectOption(place!);
  await dialog.getByLabel('Short title').fill('Light flickering in corridor');
  await dialog.getByRole('button', { name: 'Report problem' }).click();
  await expect(page.getByText('Reported.')).toBeVisible();
  await context.setOffline(false);
});

test('deep links reload into the app, and the demo survives a reload', async ({ page }) => {
  await openDemo(page);
  await actAs(page, 'Dr. Leela Das');
  await page.goto('/app/spaces');
  await expect(page.locator('main h1')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Act as a demo person').locator('option:checked')).toContainText('Dr. Leela Das');
});
