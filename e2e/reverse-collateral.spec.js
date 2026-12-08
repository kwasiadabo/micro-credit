/** A cash collateral payment recorded in error, reversed from the loan's Security tab. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);
const auth = async (request, email, password = 'Passw0rd!') => ({ Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data.token}` });

test('reverse a cash collateral payment recorded in error', async ({ page, request }) => {
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const officer = await auth(request, 'kofi@microcredit.local');
  const manager = await auth(request, 'manager.accra@microcredit.local');
  const cashier = await auth(request, 'cashier.accra@microcredit.local');
  const p = await request.post('/api/v1/products', { headers: admin, data: { name: `Weekly R ${stamp}`, minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN', penaltyMode: 'NONE' } });
  expect(p.status(), await p.text()).toBe(201);
  const me = (await (await request.get('/api/v1/auth/me', { headers: officer })).json()).data;
  const c = await request.post('/api/v1/customers', { headers: officer, data: { branchId: me.branchId, firstName: 'Rita', lastName: `Revers${stamp}`, gender: 'FEMALE', phone: `054${stamp}7`, occupation: 'Trader' } });
  expect(c.status(), await c.text()).toBe(201);
  const l = await request.post('/api/v1/loans', { headers: officer, data: { customerId: (await c.json()).data.id, productId: (await p.json()).data.id, principal: '1200', instalments: 4, frequency: 'WEEKLY' } });
  const loan = (await l.json()).data;
  await request.post(`/api/v1/loans/${loan.id}/upfront-payment`, { headers: cashier, data: { method: 'CASH' } }); // only if fees are required
  expect((await request.post(`/api/v1/loans/${loan.id}/approve`, { headers: manager })).status()).toBe(200);
  expect((await request.post(`/api/v1/loans/${loan.id}/disburse`, { headers: cashier, data: { method: 'CASH' } })).status()).toBe(200);
  const added = await request.post(`/api/v1/loans/${loan.id}/collateral`, { headers: cashier, data: { amount: '150', method: 'CASH' } });
  expect(added.status(), await added.text()).toBe(201);
  const receiptNo = (await added.json()).data.collateralReceiptNo;

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('manager.accra@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto(`/loans/${loan.id}`);
  await page.getByRole('button', { name: 'Security', exact: true }).click();
  await expect(page.getByText('Collateral payments added to this loan')).toBeVisible();
  await expect(page.getByText(receiptNo)).toBeVisible();
  await page.getByRole('button', { name: 'Reverse', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText(/comes out of the customer's savings again/)).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Reverse GH₵150.00' })).toBeDisabled();
  await dlg.getByLabel('Reason *').fill('Recorded on the wrong customer');
  await shot(page, 'rc1-reverse-collateral');
  await dlg.getByRole('button', { name: 'Reverse GH₵150.00' }).click();
  await expect(page.getByText(`Collateral payment ${receiptNo} reversed`)).toBeVisible();
  await expect(page.getByText(/Reversed .* by .*: Recorded on the wrong customer/)).toBeVisible();
  await expect(page.getByText('No cash collateral on this loan.')).toBeVisible();
  await shot(page, 'rc2-reversed');
  const after = (await (await request.get(`/api/v1/loans/${loan.id}`, { headers: admin })).json()).data;
  expect(after.upfront).toMatchObject({ collateralHeld: 0 }); // the registration fee (if any) still stands
});
