/** Menu → Transfer customers: a branch manager moves a customer (and open loans) from one officer to another. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const stamp = Date.now().toString().slice(-6);

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}
const token = async (request, email, password = 'Passw0rd!') => (await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data;

test('a branch manager transfers a customer to another loan officer; officers cannot', async ({ page, request }) => {
  const adm = await token(request, 'admin@microcredit.local', 'Admin@12345');
  const admin = { Authorization: `Bearer ${adm.token}` };
  const kofi = await token(request, 'kofi@microcredit.local');
  const kofiH = { Authorization: `Bearer ${kofi.token}` };
  // A second officer in Kofi's branch, and a new customer of Kofi's.
  const u = await request.post('/api/v1/users', { headers: admin, data: { name: `Esi Transfer ${stamp}`, email: `esi.t${stamp}@test.local`, role: 'LOAN_OFFICER', branchId: kofi.user.branchId, password: 'Transfer-pass-2026!', mustChangePassword: false } });
  expect(u.status(), await u.text()).toBe(201);
  const esi = (await u.json()).data;
  const c = await request.post('/api/v1/customers', { headers: kofiH, data: { branchId: kofi.user.branchId, firstName: 'Mover', lastName: `Tx${stamp}`, phone: `054${stamp}1` } });
  expect(c.status(), await c.text()).toBe(201);
  const cust = (await c.json()).data;

  // Officers don't get the menu item, and the page refuses them.
  await login(page, 'kofi@microcredit.local');
  await expect(page.getByRole('link', { name: 'Transfer customers' })).toHaveCount(0);
  await page.goto('/transfer-customers');
  await expect(page.getByText('Only a branch manager or an administrator can move customers between loan officers.')).toBeVisible();

  await login(page, 'manager.accra@microcredit.local');
  await page.getByRole('link', { name: 'Transfer customers' }).first().click();
  await page.waitForURL(/\/transfer-customers$/);
  await page.getByLabel('Customers now with *').selectOption(String(kofi.user.id));
  await expect(page.getByRole("link", { name: `Mover Tx${stamp}` }).first()).toBeVisible();
  // Only the new customer moves: untick all, then tick them.
  await page.getByLabel('Tick all shown').uncheck();
  await page.getByPlaceholder('Find a customer by name, number or phone').fill(`Tx${stamp}`);
  await page.getByLabel(`Transfer Mover Tx${stamp}`).first().check();
  await page.getByLabel('New loan officer *').selectOption(String(esi.id));
  await page.getByLabel('Reason').fill('Esi takes over the new market');
  await expect(page.getByText(/^1 of \d+ ticked/)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/tc1-page.png`, fullPage: true });
  await page.getByRole('button', { name: 'Transfer 1 customer' }).click();
  await expect(page.getByRole('dialog').getByText(`from ${kofi.user.name} to Esi Transfer ${stamp}`, { exact: false })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/tc2-confirm.png` });
  await page.getByRole('dialog').getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(page.getByText(`1 customer transferred to Esi Transfer ${stamp}`)).toBeVisible();

  const after = (await (await request.get(`/api/v1/customers/${cust.id}`, { headers: admin })).json()).data;
  expect(after.officerId).toBe(esi.id);
  expect((await request.get(`/api/v1/customers/${cust.id}`, { headers: kofiH })).status()).toBe(403);
});
