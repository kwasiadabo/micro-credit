/**
 * Processing fee on a credit product: switched on as a % of the principal or a fixed sum, it comes off the
 * amount disbursed. Uses a product made for the test, so the demo products are untouched.
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);

test('an administrator adds a processing fee to a product', async ({ page, request }) => {
  const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const headers = { Authorization: `Bearer ${t}` };
  const made = await request.post('/api/v1/products', { headers, data: { code: `PF${stamp}`, name: `Fee product ${stamp}`, minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', charges: [] } });
  expect(made.status(), await made.text()).toBe(201);
  const product = (await made.json()).data;

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();

  await page.goto(`/products/${product.id}`);
  await expect(page.getByText('No processing fee.')).toBeVisible();
  await page.getByLabel('Charge a processing fee on this product').check();
  await page.getByLabel('Charged as').selectOption('PERCENT');
  await page.getByLabel('Fee rate (% of principal) *').fill('2.5');
  await expect(page.getByText(/Deducted from the amount disbursed/)).toBeVisible();
  await shot(page, 'pf1-form');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByText(`Product PF${stamp} saved`)).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`Fee product ${stamp}`) })).toContainText('2.5% of principal');
  await shot(page, 'pf2-list');

  const pv = await request.post('/api/v1/loans/preview-schedule', { headers, data: { productId: product.id, principal: '1000', instalments: 4, frequency: 'MONTHLY', disbursementDate: new Date().toISOString().slice(0, 10) } });
  expect((await pv.json()).data.netDisbursement).toBe(975_00);

  // Switched to a fixed sum, then off again.
  await page.goto(`/products/${product.id}`);
  await expect(page.getByLabel('Fee rate (% of principal) *')).toHaveValue('2.5');
  await page.getByLabel('Charged as').selectOption('FIXED');
  await page.getByLabel('Fee amount (GH₵) *').fill('20');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByRole('row', { name: new RegExp(`Fee product ${stamp}`) })).toContainText('20.00');
  await page.goto(`/products/${product.id}`);
  await page.getByLabel('Charge a processing fee on this product').uncheck();
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByRole('row', { name: new RegExp(`Fee product ${stamp}`) }).getByRole('cell').nth(0)).toBeVisible();
  await request.put(`/api/v1/products/${product.id}`, { headers, data: { active: false } });
});
