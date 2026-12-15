/** Susu is a product the company sets up: a susu account can only be opened on one. */
import { expect, test } from '@playwright/test';
import { FEATURES } from '@mc/shared';

const SHOTS = process.env.E2E_SHOTS;

test.skip(!FEATURES.susu, 'susu is switched off');

test('a susu account is opened on a susu product, and says so when none is set up', async ({ page, request }) => {
  // A customer without a susu account (found through the API).
  const token = (await (await request.post('/api/v1/auth/login', { data: { email: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const get = async (url) => (await (await request.get(`/api/v1${url}`, { headers: { Authorization: `Bearer ${token}` } })).json()).data;
  const withSusu = new Set((await get('/accounts?type=SUSU&pageSize=500')).map((a) => a.customerId));
  const customer = (await get('/customers?pageSize=100')).find((c) => !withSusu.has(c.id) && c.status === 'ACTIVE');

  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();

  // No susu product yet: the box says so, points to where one is set up, and Open stays off.
  await page.route('**/api/v1/savings/products', (r) => r.fulfill({ json: { data: [] } }));
  await page.goto(`/customers/${customer.id}`);
  await page.getByRole('button', { name: 'Open account' }).click();
  const dlg = page.getByRole('dialog', { name: 'Open an account' });
  await dlg.getByLabel('Account').selectOption('SUSU');
  await expect(dlg.getByRole('alert')).toContainText('No susu product is set up yet');
  await expect(dlg.getByRole('link', { name: /Set one up/ })).toHaveAttribute('href', '/savings?tab=products');
  await expect(dlg.getByRole('button', { name: 'Open', exact: true })).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/su1-no-product.png` });
  await page.unroute('**/api/v1/savings/products');

  // Set one up on the Products tab.
  await dlg.getByRole('link', { name: /Set one up/ }).click();
  await expect(page.getByRole('heading', { name: 'Savings products' })).toBeVisible();
  const name = `Market susu ${Date.now() % 100000}`;
  await page.getByRole('button', { name: 'New product' }).click();
  const form = page.getByRole('dialog', { name: 'New savings product' });
  await form.getByLabel('Name', { exact: true }).fill(name);
  await form.getByLabel('Kind').selectOption('SUSU');
  await form.getByLabel('Cycle (days)').fill('30');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: new RegExp(name) })).toBeVisible();

  // Open the account on it: product and daily amount both needed.
  await page.goto(`/customers/${customer.id}`);
  await page.getByRole('button', { name: 'Open account' }).click();
  await dlg.getByLabel('Account').selectOption('SUSU');
  await dlg.getByLabel('Agreed daily contribution (GH₵) *').fill('15');
  await expect(dlg.getByRole('button', { name: 'Open', exact: true })).toBeDisabled();
  await dlg.getByLabel('Susu product *').selectOption({ label: name });
  await expect(dlg.getByText('kept as commission every 30 days')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/su2-open.png` });
  await dlg.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByText(/Account SU\d+ opened/)).toBeVisible();
});
