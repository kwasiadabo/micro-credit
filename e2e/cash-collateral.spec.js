/** Cash collateral added to a loan already paid out, from the loan's Security tab. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);
const auth = async (request, email, password = 'Passw0rd!') => ({ Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data.token}` });

test('add cash collateral to a loan already paid out', async ({ page, request }) => {
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const officer = await auth(request, 'kofi@microcredit.local');
  const manager = await auth(request, 'manager.accra@microcredit.local');
  const cashier = await auth(request, 'cashier.accra@microcredit.local');
  const p = await request.post('/api/v1/products', { headers: admin, data: { name: `Weekly C ${stamp}`, minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN', penaltyMode: 'NONE' } });
  expect(p.status(), await p.text()).toBe(201);
  const me = (await (await request.get('/api/v1/auth/me', { headers: officer })).json()).data;
  const c = await request.post('/api/v1/customers', { headers: officer, data: { branchId: me.branchId, firstName: 'Cora', lastName: `Collat${stamp}`, gender: 'FEMALE', phone: `055${stamp}6`, occupation: 'Trader' } });
  expect(c.status(), await c.text()).toBe(201);
  const l = await request.post('/api/v1/loans', { headers: officer, data: { customerId: (await c.json()).data.id, productId: (await p.json()).data.id, principal: '1200', instalments: 4, frequency: 'WEEKLY' } });
  expect(l.status(), await l.text()).toBe(201);
  const loan = (await l.json()).data;
  await request.post(`/api/v1/loans/${loan.id}/upfront-payment`, { headers: cashier, data: { method: 'CASH' } }); // only if fees are required
  expect((await request.post(`/api/v1/loans/${loan.id}/approve`, { headers: manager })).status()).toBe(200);
  const d = await request.post(`/api/v1/loans/${loan.id}/disburse`, { headers: cashier, data: { method: 'CASH' } });
  expect(d.status(), await d.text()).toBe(200);

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto(`/loans/${loan.id}`);
  await page.getByRole('button', { name: 'Security', exact: true }).click();
  await expect(page.getByText('No cash collateral on this loan.')).toBeVisible();
  await page.getByRole('button', { name: 'Add cash collateral' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Amount (GH₵) *').fill('120');
  await dlg.getByLabel('Reference').fill('Paid at the branch');
  await shot(page, 'cc2-add-cash-collateral');
  await dlg.getByRole('button', { name: 'Record collateral' }).click();
  await expect(page.getByText(/GH₵120\.00 cash collateral recorded \(receipt UP\d{7}\)/)).toBeVisible();
  await expect(page.getByText('Held in savings').first()).toBeVisible();
  const after = (await (await request.get(`/api/v1/loans/${loan.id}`, { headers: admin })).json()).data;
  expect(after.upfront).toMatchObject({ collateralHeld: 12_000 });
  // The report: every customer's cash collateral, filtered to this one.
  await page.goto('/reports');
  await page.getByRole('link', { name: /Cash collateral/ }).click();
  await page.getByLabel('Collateral').selectOption('HELD');
  // The full name, then Enter: runs the report.
  await page.getByLabel('Search').fill(`Cora Collat${stamp}`);
  await page.getByLabel('Search').press('Enter');
  await expect(page.getByText(`Cora Collat${stamp}`).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Held in savings' }).first()).toBeVisible();
  await shot(page, 'cc3-cash-collateral-report');
});
