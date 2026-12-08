/** A new application: the collateral the customer already has in savings is offered, and only a top-up is collected. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);
const auth = async (request, email, password = 'Passw0rd!') => ({ Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data.token}` });

test('use savings already held as collateral, with a top-up', async ({ page, request }) => {
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const officer = await auth(request, 'kofi@microcredit.local');
  const cashier = await auth(request, 'cashier.accra@microcredit.local');
  const p = await request.post('/api/v1/products', { headers: admin, data: { name: `Weekly U ${stamp}`, minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN', penaltyMode: 'NONE', collateralPct: 10 } });
  expect(p.status(), await p.text()).toBe(201);
  const me = (await (await request.get('/api/v1/auth/me', { headers: officer })).json()).data;
  const c = await request.post('/api/v1/customers', { headers: officer, data: { branchId: me.branchId, firstName: 'Ama', lastName: `Reuse${stamp}`, gender: 'FEMALE', phone: `053${stamp}8`, occupation: 'Trader' } });
  expect(c.status(), await c.text()).toBe(201);
  const customerId = (await c.json()).data.id;
  const sav = (await (await request.post('/api/v1/accounts', { headers: officer, data: { customerId, type: 'SAVINGS' } })).json()).data;
  expect((await request.post(`/api/v1/accounts/${sav.id}/deposit`, { headers: cashier, data: { amount: '50', method: 'CASH' } })).status()).toBe(201);
  const l = await request.post('/api/v1/loans', { headers: officer, data: { customerId, productId: (await p.json()).data.id, principal: '1200', instalments: 4, frequency: 'WEEKLY' } });
  expect(l.status(), await l.text()).toBe(201);
  const loan = (await l.json()).data;
  const fee = loan.upfront.fee;

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('cashier.accra@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto(`/loans/${loan.id}`);
  // Collateral needed: 120. Already in savings: 50. Top-up: 70.
  await expect(page.getByText(/already has GH₵50\.00 that can be used as collateral/)).toBeVisible();
  await expect(page.getByText('collateral top-up of GH₵70.00')).toBeVisible();
  await page.getByRole('button', { name: /Record fee/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('checkbox')).toBeChecked();
  await expect(dlg.getByText('Collateral top-up to collect')).toBeVisible();
  const now = (fee + 7_000) / 100;
  const label = `Record GH₵${now.toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
  await expect(dlg.getByRole('button', { name: label })).toBeVisible();
  await shot(page, 'ru1-reuse-collateral');
  // Unticked: the whole collateral is collected.
  await dlg.getByRole('checkbox').uncheck();
  await expect(dlg.getByRole('button', { name: `Record GH₵${((fee + 12_000) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}` })).toBeVisible();
  await dlg.getByRole('checkbox').check();
  await dlg.getByRole('button', { name: label }).click();
  await expect(page.getByText(/Fee and collateral recorded/)).toBeVisible();
  await shot(page, 'ru2-paid');
  const after = (await (await request.get(`/api/v1/loans/${loan.id}`, { headers: admin })).json()).data;
  expect(after.upfront).toMatchObject({ paid: true, collateralHeld: 12_000, collateralFromSavings: 5_000 });
});
