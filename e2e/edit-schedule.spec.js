/** Edit instalments: remove the last instalment of a booked loan, move its principal, and save. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);
const auth = async (request, email, password = 'Passw0rd!') => ({ Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data.token}` });

test('remove an instalment from a booked loan and move its principal', async ({ page, request }) => {
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const officer = await auth(request, 'kofi@microcredit.local');
  const manager = await auth(request, 'manager.accra@microcredit.local');
  const cashier = await auth(request, 'cashier.accra@microcredit.local');
  const p = await request.post('/api/v1/products', { headers: admin, data: { name: `Weekly 20 ${stamp}`, minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN', penaltyMode: 'NONE' } });
  expect(p.status(), await p.text()).toBe(201);
  const me = (await (await request.get('/api/v1/auth/me', { headers: officer })).json()).data;
  const c = await request.post('/api/v1/customers', { headers: officer, data: { branchId: me.branchId, firstName: 'Edith', lastName: `Instal${stamp}`, gender: 'FEMALE', phone: `055${stamp}8`, occupation: 'Trader' } });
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
  await page.getByRole('button', { name: 'Edit instalments' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Remove instalment 4' }).click();
  await expect(dlg.getByText(/The principal is short by GH₵300\.00/)).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Preview' })).toBeDisabled();
  await dlg.getByRole('button', { name: 'Put the difference on the last instalment' }).click();
  await expect(dlg.getByLabel('Principal of instalment 3')).toHaveValue('600.00');
  await dlg.getByRole('button', { name: 'Preview' }).click();
  await expect(dlg.getByRole('row', { name: /^Instalments 4 3$/ })).toBeVisible();
  await expect(dlg.getByRole('row', { name: /^Total to repay GH₵1,440\.00 GH₵1,380\.00$/ })).toBeVisible();
  await shot(page, 'es1-edit-instalments');
  await dlg.getByLabel('Reason *').fill('Instalment 4 was entered twice');
  await dlg.getByRole('button', { name: 'Save instalments' }).click();
  await expect(page.getByText(/instalments updated; payments and books follow/)).toBeVisible();
  await expect(page.getByText(/Instalments edited by hand on/)).toBeVisible();
  const after = (await (await request.get(`/api/v1/loans/${loan.id}`, { headers: admin })).json()).data;
  expect(after).toMatchObject({ instalments: 3, totalRepayable: 138_000 });
});
