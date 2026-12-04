/** Correct loan: a charge that should not be on a booked loan is removed; the preview shows 6,400 and 400 a week. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);
const auth = async (request, email, password = 'Passw0rd!') => ({ Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data.token}` });

test('remove a charge from a booked loan', async ({ page, request }) => {
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const officer = await auth(request, 'kofi@microcredit.local');
  const manager = await auth(request, 'manager.accra@microcredit.local');
  const cashier = await auth(request, 'cashier.accra@microcredit.local');
  const p = await request.post('/api/v1/products', { headers: admin, data: { name: `Weekly 28 ${stamp}`, minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '28', rateBasis: 'PER_LOAN', penaltyMode: 'NONE', charges: [{ name: 'Admin charge', calcType: 'FIXED', amount: '433.36', timing: 'CAPITALISED' }] } });
  expect(p.status(), await p.text()).toBe(201);
  const me = (await (await request.get('/api/v1/auth/me', { headers: officer })).json()).data;
  const c = await request.post('/api/v1/customers', { headers: officer, data: { branchId: me.branchId, firstName: 'Sandra', lastName: `Charge${stamp}`, gender: 'FEMALE', phone: `055${stamp}7`, occupation: 'Trader' } });
  expect(c.status(), await c.text()).toBe(201);
  const l = await request.post('/api/v1/loans', { headers: officer, data: { customerId: (await c.json()).data.id, productId: (await p.json()).data.id, principal: '5000', instalments: 16, frequency: 'WEEKLY' } });
  expect(l.status(), await l.text()).toBe(201);
  const loan = (await l.json()).data;
  await request.post(`/api/v1/loans/${loan.id}/upfront-payment`, { headers: cashier, data: { method: 'CASH' } }); // only if fees are required
  expect((await request.post(`/api/v1/loans/${loan.id}/approve`, { headers: manager })).status()).toBe(200);
  const d = await request.post(`/api/v1/loans/${loan.id}/disburse`, { headers: cashier, data: { method: 'CASH' } });
  expect(d.status(), await d.text()).toBe(200);

  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto(`/loans/${loan.id}`);
  await page.getByRole('button', { name: 'Correct loan' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Charges on this loan')).toBeVisible();
  await dlg.getByLabel('Keep Admin charge').uncheck();
  await dlg.getByRole('button', { name: 'Preview' }).click();
  await expect(dlg.getByRole('row', { name: /^Each instalment GH₵427\.08 GH₵400\.00$/ })).toBeVisible();
  await expect(dlg.getByRole('row', { name: /^Total to repay GH₵6,833\.36 GH₵6,400\.00$/ })).toBeVisible();
  await expect(dlg.getByRole('row', { name: /^Admin charge \(charge\) GH₵433\.36 Removed$/ })).toBeVisible();
  await shot(page, 'cc1-remove-charge');
  await dlg.getByLabel('Reason *').fill('No admin charge on this loan');
  await dlg.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByText(/corrected: schedule, payments and books updated/)).toBeVisible();
});
