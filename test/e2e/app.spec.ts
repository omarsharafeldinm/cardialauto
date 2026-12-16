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

test('Brevo e-mail settings: test connection and send a test e-mail', async () => {
  await page.goto('/settings?tab=email');
  await page.locator('#brevo-key').fill('xkeysib-mock-key');
  await page.locator('#brevo-url').fill('http://127.0.0.1:4030/v3');
  await page.locator('#brevo-sender').fill('reports@cardial.test');
  await page.getByTestId('test-brevo').click();
  await expect(page.getByTestId('test-result').first()).toHaveAttribute('data-ok', 'true');
  await expect(page.getByTestId('test-result').first()).toContainText('Connected to Brevo');
  await page.getByTestId('save-settings').click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.locator('#brevo-test-to').fill('qa@cardial.test');
  await page.getByTestId('brevo-send-test').click();
  await expect(page.getByText(/Test e-mail sent to qa@cardial.test/)).toBeVisible();
  await shot(page, '12-settings-brevo');
});

test('delivery companies: extract OTO orders & history, edit a company', async () => {
  await page.goto('/carriers');
  await page.getByTestId('extract-now').click();
  await expect(page.getByText(/Fetched \d+ orders and \d+ new status events/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('company-card').first()).toBeVisible();
  await expect(page.getByTestId('extract-company-count').filter({ hasText: 'Sahab' })).toBeVisible();
  // the quick fetch keeps the stored history of unchanged orders
  await page.getByTestId('extract-quick').click();
  await expect(page.getByText(/\([1-9]\d* unchanged skipped\)/).first()).toBeVisible({ timeout: 60_000 });
  const quick = await (await page.request.get('/api/carriers/status')).json();
  expect(quick.lastExtract.skipped).toBeGreaterThan(0);
  expect(quick.nextFullAt).toBeTruthy();
  await expect(page.getByTestId('extract-full')).toBeEnabled();
  const sahab = page.getByTestId('company-card').filter({ hasText: 'Sahab' });
  await sahab.getByRole('button', { name: 'Edit' }).click();
  await page.locator('textarea[name="emails"]').fill('ops@sahab.test');
  await page.locator('input[name="nameAr"]').fill('سحاب');
  await page.getByTestId('save-company').click();
  await expect(page.getByText('Company saved')).toBeVisible();
  await expect(sahab).toContainText('ops@sahab.test');
  await shot(page, '13-carriers');
});

test('delivery report builder: preview, columns, download, send, save layout, history', async () => {
  await page.goto('/delivery-reports');
  const opt = page.getByTestId('company-select').locator('option', { hasText: 'Sahab' });
  await page.getByTestId('company-select').selectOption((await opt.getAttribute('value'))!);
  const frame = page.frameLocator('[data-testid="report-preview"]');
  await expect(frame.locator('body')).toContainText('0110', { timeout: 30_000 });
  await expect(frame.locator('body')).not.toContainText('Supervisor');

  // add a column to the awaiting sheet and rename it
  await page.getByTestId('columns-awaiting').click();
  const add = page.locator('[data-testid^="add-col-"]').first();
  if (await add.count()) await add.click();
  await page.getByTestId('sheet-awaiting').locator('input:not([type="checkbox"])').first().fill('Waiting now');
  await page.getByTestId('report-notes').fill('Store 0110 left a shipment behind — please follow up.');
  await expect(frame.locator('body')).toContainText('please follow up', { timeout: 30_000 });

  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-xlsx').click()]);
  expect(dl.suggestedFilename()).toMatch(/\.xlsx$/);

  await page.getByTestId('send-now').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByText(/Sent to ops@sahab.test/)).toBeVisible({ timeout: 60_000 });

  await page.getByTestId('test-email').fill('qa@cardial.test');
  await page.getByTestId('send-test').click();
  await expect(page.getByText(/Sent to qa@cardial.test/)).toBeVisible({ timeout: 60_000 });
  await shot(page, '14-delivery-builder');

  // internal report shows supervisors and the company column
  await page.getByTestId('audience-internal').click();
  await expect(frame.locator('body')).toContainText(/المشرف|Supervisor/, { timeout: 30_000 });

  await page.getByTestId('save-layout').click();
  await page.locator('input[name="layout-name"]').fill('Ops daily sheet');
  await page.locator('textarea[name="layout-emails"]').fill('ops@cardial.test');
  await page.getByTestId('confirm-save-layout').click();
  await expect(page.getByText('Layout "Ops daily sheet" saved')).toBeVisible();

  await page.goto('/delivery-reports?tab=layouts');
  await expect(page.getByTestId('layout-card')).toHaveCount(1);
  await expect(page.getByTestId('layout-card')).toContainText('ops@cardial.test');

  await page.goto('/delivery-reports?tab=history');
  await expect(page.getByTestId('carrier-run').first()).toBeVisible();
  const href = await page.getByTestId('carrier-run').first().locator('a').first().getAttribute('href');
  const file = await page.request.get(href!);
  expect(file.status()).toBe(200);

  await page.goto('/delivery-reports?tab=settings');
  await page.getByTestId('internal-emails').fill('scm@cardial.test');
  await page.getByTestId('save-carrier-settings').click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await shot(page, '15-delivery-settings');
});

test('analytics: every screen opens with data, filters and Excel export', async () => {
  const screens = [
    ['/analytics', 'analytics', 'overview'], ['/analytics/ratings', 'ratings', 'ratings'], ['/analytics/delivery', 'delivery', 'delivery'],
    ['/analytics/pickups', 'pickups', 'pickups'], ['/analytics/warehouse', 'warehouse', 'warehouse'], ['/analytics/returns', 'returns', 'returns'],
    ['/analytics/stuck', 'stuck', 'stuck'], ['/analytics/stores', 'stores', 'stores'], ['/analytics/supervisors', 'supervisorsBoard', 'supervisors'],
    ['/analytics/areas', 'areas', 'areas'], ['/analytics/demand', 'demand', 'demand'], ['/analytics/shipments', 'shipments', 'shipments'],
  ];
  for (const [url, id, api] of screens) {
    await page.goto(url);
    await expect(page.getByTestId(`screen-${id}`)).toBeVisible();
    await expect(page.getByTestId('filter-bar')).toBeVisible();
    await expect(page.getByText('Cannot load the analysis')).toHaveCount(0);
    const x = await page.request.get(`/api/analytics/${api}/export.xlsx?lang=en`);
    expect(x.status(), api).toBe(200);
    expect(x.headers()['content-type']).toContain('spreadsheetml');
  }
  // unified dashboard: companies from the extracted OTO data, company filter in the URL
  await page.goto('/analytics');
  await expect(page.getByTestId('overview-companies')).toContainText('Sahab');
  await page.getByTestId('company-filter').getByRole('button', { name: 'Sahab' }).click();
  await expect(page).toHaveURL(/companyIds=/);
  await expect(page.getByTestId('overview-companies')).not.toContainText('Naqel');
  await shot(page, '15-analytics-overview');
  // ratings: methodology and the admin weight editor
  await page.goto('/analytics/ratings');
  await expect(page.getByTestId('methodology')).toContainText('Pickup on time');
  await page.getByTestId('edit-weights').click();
  await page.getByTestId('weight-stuck').fill('10');
  await page.getByTestId('save-weights').click();
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(page.getByTestId('methodology')).toContainText('10');
  // shipment explorer: search and open the status history
  await page.goto('/analytics/shipments');
  await expect(page.getByTestId('monthly-table')).toContainText('Sahab');
  await page.getByTestId('shipments-table').locator('tbody tr').first().click();
  await expect(page.getByTestId('shipment-detail')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByTestId('shipment-detail')).toHaveCount(0);
  await page.getByTestId('shipment-flag').selectOption('warehouse');
  await expect(page).toHaveURL(/flag=warehouse/);
});

test('delivery companies: shipments per month and hiding a company from all reports', async () => {
  await page.goto('/carriers');
  const monthly = page.getByTestId('monthly-companies');
  await expect(monthly.getByTestId('monthly-table')).toContainText('Sahab');
  await monthly.getByTestId('monthly-count').selectOption('12');
  await expect(monthly.locator('thead th')).toHaveCount(14); // company + 12 months + total
  await monthly.getByTestId('monthly-measure').selectOption('delivered');
  const xlsx = await page.request.get('/api/analytics/monthly/export.xlsx?months=3&lang=en');
  expect(xlsx.status()).toBe(200);

  const sahab = page.getByTestId('company-card').filter({ hasText: 'Sahab' });
  await sahab.getByTestId('toggle-hidden').click();
  await expect(sahab).toContainText('Hidden from reports');
  const hidden = await (await page.request.get('/api/analytics/overview')).json();
  expect(hidden.companies.map((c: { name: string }) => c.name)).not.toContain('Sahab');
  expect(hidden.rows.map((r: { company: { name: string } }) => r.company.name)).not.toContain('Sahab');
  await expect(monthly.getByTestId('monthly-table')).not.toContainText('Sahab');
  await sahab.getByTestId('toggle-hidden').click();
  await expect(sahab).not.toContainText('Hidden from reports');
  await expect(monthly.getByTestId('monthly-table')).toContainText('Sahab');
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

test('admin chooses the screens a user can open', async ({ browser }) => {
  await page.goto('/users');
  await page.getByTestId('add-user').click();
  await page.locator('input[name="username"]').fill('carrierops');
  await page.locator('input[name="password"]').fill('Carrier-pass-1');
  await page.getByTestId('screen-picker').getByRole('switch').click();
  for (const id of ['dashboard', 'designer', 'branches', 'supervisors', 'regions', 'recipients', 'activity', 'reports']) await page.getByTestId(`screen-${id}`).uncheck();
  await page.getByTestId('screen-group-none-analytics').click();
  await page.getByTestId('screen-ratings').check();
  await page.getByTestId('screen-stuck').check();
  await page.getByTestId('save-user').click();
  await expect(page.getByTestId('user-row').filter({ hasText: 'carrierops' }).getByTestId('user-screens')).toContainText('4 /');

  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:8091' });
  const p2 = await ctx.newPage();
  await p2.addInitScript(() => localStorage.setItem('cardial.lang', 'en'));
  await p2.goto('/');
  await p2.locator('#username').fill('carrierops');
  await p2.locator('#password').fill('Carrier-pass-1');
  await p2.getByRole('button', { name: 'Sign in' }).click();
  await expect(p2).toHaveURL(/\/analytics\/ratings/);
  await expect(p2.getByTestId('screen-ratings')).toBeVisible();
  await expect(p2.getByRole('link', { name: 'Stuck shipments' })).toBeVisible();
  await expect(p2.getByRole('link', { name: 'Unified dashboard' })).toHaveCount(0);
  await expect(p2.getByRole('link', { name: 'Delivery companies' })).toBeVisible();
  expect((await p2.request.get('/api/analytics/overview')).status()).toBe(403);
  expect((await p2.request.get('/api/analytics/delivery/export.xlsx')).status()).toBe(403);
  expect((await p2.request.get('/api/analytics/ratings')).status()).toBe(200);
  expect((await p2.request.get('/api/analytics/monthly')).status()).toBe(200); // through "Delivery companies"
  await p2.goto('/analytics/stores');
  await expect(p2).toHaveURL(/\/analytics\/ratings/);
  await expect(p2.getByRole('link', { name: 'Dashboard' })).toHaveCount(0);
  await expect(p2.getByRole('link', { name: 'Branches' })).toHaveCount(0);
  expect((await p2.request.get('/api/dashboard')).status()).toBe(403);
  expect((await p2.request.get('/api/activity')).status()).toBe(403);
  expect((await p2.request.post('/api/branches', { data: { code: '9999', name: 'x' } })).status()).toBe(403);
  expect((await p2.request.get('/api/carriers/status')).status()).toBe(200);
  await p2.goto('/branches');
  await expect(p2).toHaveURL(/\/analytics\/ratings/);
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
