import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.E2E_SCREENSHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

test.describe.configure({ mode: 'serial' });

let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('cardial.lang', localStorage.getItem('cardial.lang') ?? 'en'));
});

test('first visit creates the administrator, and only once', async () => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Create the administrator' })).toBeVisible();
  await shot(page, '01-setup');
  await page.locator('#displayName').fill('Omar Admin');
  await page.locator('#username').fill('admin');
  await page.locator('#password').fill('Admin-pass-123');
  await page.locator('#confirm').fill('Admin-pass-123');
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await shot(page, '02-dashboard-empty');

  const again = await page.request.post('/api/auth/setup', { data: { username: 'evil', password: 'whatever-123' } });
  expect(again.status()).toBe(403);
});

test('OTO settings: save token and test buttons', async () => {
  await page.goto('/settings?tab=oto');
  await page.locator('#oto-token').fill('mock-refresh-token');
  await page.getByRole('textbox').nth(1).fill('http://127.0.0.1:4010/rest/v2');
  await page.getByTestId('test-oto').click();
  await expect(page.getByTestId('test-result').first()).toHaveAttribute('data-ok', 'true');
  await expect(page.getByTestId('test-result').first()).toContainText('Connected to OTO');
  await page.getByTestId('save-settings').click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.getByRole('button', { name: 'Sync branch list' }).click();
  await expect(page.getByText(/Synced \d+ OTO branches/)).toBeVisible();
  await page.getByTestId('reconcile').click();
  await expect(page.getByText(/Fetched \d+ orders/)).toBeVisible();
  await page.getByRole('button', { name: 'Pending orders now' }).click();
  await expect(page.getByText(/pending order\(s\) at branches/)).toBeVisible();
  await shot(page, '03-settings-oto');
});

test('a wrong OTO token shows a clear failure', async () => {
  const r = await page.request.post('/api/integrations/oto/test', { data: { refreshToken: 'wrong-token' } });
  const body = await r.json();
  expect(body.ok).toBe(false);
  expect(body.message).toContain('rejected the refresh token');
});

test('WhatsApp (GOWA) settings: connect, devices, QR, groups, test message', async () => {
  await page.goto('/settings?tab=whatsapp');
  await page.getByTestId('gowa-url').fill('http://127.0.0.1:4020');
  const inputs = page.locator('input');
  await inputs.nth(1).fill('admin');
  await inputs.nth(2).fill('secret');
  await inputs.nth(3).fill('cardial');
  await page.getByTestId('test-gowa').click();
  await expect(page.getByTestId('test-result').first()).toHaveAttribute('data-ok', 'true');
  await page.getByTestId('save-settings').click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await expect(page.getByText('logged_in')).toBeVisible();
  await page.getByRole('button', { name: 'Show QR code' }).click();
  await expect(page.getByAltText('QR')).toBeVisible();
  await page.getByTestId('send-test-to').fill('966500000001');
  await page.getByTestId('send-test').click();
  await expect(page.getByText('Test message sent to 966500000001@s.whatsapp.net')).toBeVisible();
  await shot(page, '04-settings-whatsapp');
});

test('recipients: pick a WhatsApp group and send test images', async () => {
  await page.goto('/recipients');
  await page.getByTestId('add-recipient').click();
  await page.getByRole('button', { name: 'Load groups' }).click();
  await page.getByRole('dialog').locator('select').selectOption('120363000000000001@g.us');
  await expect(page.locator('input[name="name"]')).toHaveValue('Cardial Operations');
  await page.getByTestId('save-recipient').click();
  await expect(page.getByTestId('recipient-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Test message' }).click();
  await expect(page.getByTestId('test-result')).toHaveAttribute('data-ok', 'true');
  await shot(page, '05-recipients');
});

test('schedule: hourly with a hold time and summary last', async () => {
  await page.goto('/schedule');
  await page.getByRole('switch').first().click();
  await page.getByTestId('active-from').fill('09:00');
  await page.getByTestId('active-to').fill('23:00');
  await page.getByTestId('add-hold').click();
  await page.getByTestId('summary-position').selectOption('last');
  // 09:00–23:00 hourly = 15 slots, minus 13:00, 14:00, 15:00 on hold.
  await expect(page.getByTestId('send-times').locator('.line-through')).toHaveCount(3);
  await page.getByTestId('save-schedule').click();
  await expect(page.getByText('Schedule saved')).toBeVisible();
  await page.reload();
  await expect(page.getByText(/12 reports per active day/)).toBeVisible();
  // Move the second region to the top of the send order.
  const order = page.getByTestId('region-order');
  const second = await order.locator('li').nth(1).innerText();
  await order.locator('li').nth(1).getByRole('button', { name: 'Move up' }).click();
  await expect(order.locator('li').first()).toContainText(second.split('\n').find((l) => l.length > 1)!);
  await shot(page, '06-schedule');
});

test('report designer previews every template', async () => {
  await page.goto('/designer');
  await expect(page.getByTestId('preview-img')).toBeVisible({ timeout: 30_000 });
  for (const id of ['modern', 'classic', 'cardial']) {
    await page.getByTestId(`template-${id}`).click();
    await expect(page.getByTestId(`template-${id}`)).toHaveAttribute('aria-checked', 'true');
  }
  await page.getByTestId('save-design').click();
  await expect(page.getByText('Design saved')).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, '07-designer');
});

test('send a report now from the dashboard and inspect it', async () => {
  await page.goto('/');
  await page.getByTestId('send-now').click();
  await expect(page.getByText(/Report \d\d:\d\d sent/).first()).toBeVisible({ timeout: 60_000 });
  await shot(page, '08-dashboard');
  await page.goto('/reports');
  await page.locator('[data-testid^="open-run-"]').first().click();
  await expect(page.getByRole('dialog').locator('img').first()).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('sent');
  await shot(page, '09-report-detail');
});

test('branches: search, edit and CSV export', async () => {
  await page.goto('/branches');
  await page.getByTestId('branch-search').fill('144');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.locator('tbody tr').getByRole('button', { name: 'Edit' }).click();
  await page.locator('input[name="name"]').fill('حياة مول - تجربة');
  await page.getByTestId('save-branch').click();
  await expect(page.getByText('Branch saved')).toBeVisible();
  const csv = await page.request.get('/api/branches/export.csv');
  expect(await csv.text()).toContain('حياة مول - تجربة');
  await shot(page, '10-branches');
});

test('admin creates a user; the user cannot open admin pages', async ({ browser }) => {
  await page.goto('/users');
  await page.getByTestId('add-user').click();
  await page.locator('input[name="username"]').fill('viewer');
  await page.locator('input[name="password"]').fill('Viewer-pass-1');
  await page.getByTestId('save-user').click();
  await expect(page.getByTestId('user-row')).toHaveCount(2);

  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:8091' });
  const p2 = await ctx.newPage();
  await p2.addInitScript(() => localStorage.setItem('cardial.lang', 'en'));
  await p2.goto('/');
  await p2.locator('#username').fill('viewer');
  await p2.locator('#password').fill('Viewer-pass-1');
  await p2.getByRole('button', { name: 'Sign in' }).click();
  await expect(p2.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(p2.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  expect((await p2.request.get('/api/users')).status()).toBe(403);
  expect((await p2.request.put('/api/settings', { data: { 'schedule.enabled': false } })).status()).toBe(403);
  await p2.goto('/settings');
  await expect(p2.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await ctx.close();
});

test('Arabic interface is right-to-left', async () => {
  await page.goto('/');
  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'لوحة التحكم' })).toBeVisible();
  await shot(page, '11-dashboard-ar');
  await page.getByTestId('lang-toggle').click();
});

test('sign out', async () => {
  await page.getByTestId('logout').click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});
