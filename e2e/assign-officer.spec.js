/** Customers list: tick several customers and give them one loan officer. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const stamp = Date.now().toString().slice(-6);
const auth = async (request, email, password = 'Passw0rd!') => ({ Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data.token}` });

test('a manager assigns ticked customers to one loan officer', async ({ page, request }) => {
  const manager = await auth(request, 'manager.accra@microcredit.local');
  const me = (await (await request.get('/api/v1/auth/me', { headers: manager })).json()).data;
  const made = [];
  for (const n of ['Ama', 'Esi']) {
    const c = await request.post('/api/v1/customers', { headers: manager, data: { branchId: me.branchId, firstName: n, lastName: `Assign${stamp}`, phone: `024${stamp}${made.length}` } });
    expect(c.status(), await c.text()).toBe(201);
    made.push((await c.json()).data);
  }
  const officers = (await (await request.get(`/api/v1/users?portfolio=true&active=true&branchId=${me.branchId}`, { headers: manager })).json()).data;
  const officer = officers[0];

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('manager.accra@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/customers');
  await page.getByPlaceholder('Search name, phone, customer no. or ID number').fill(`Assign${stamp}`);
  for (const c of made) await page.getByLabel(`Select ${c.firstName} Assign${stamp}`).first().check();
  await expect(page.getByText('2 customers selected')).toBeVisible();
  await page.getByRole('button', { name: 'Assign officer' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Loan officer *').selectOption(String(officer.id));
  await dlg.getByLabel('Reason').fill('New officer takes over');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ao1-assign-officer.png` });
  await dlg.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText(`2 customers assigned to ${officer.name}`)).toBeVisible();
  await expect(page.getByText('2 customers selected')).toBeHidden();
  for (const c of made) {
    const now = (await (await request.get(`/api/v1/customers/${c.id}`, { headers: manager })).json()).data;
    expect(now.officerId).toBe(officer.id);
  }
});
