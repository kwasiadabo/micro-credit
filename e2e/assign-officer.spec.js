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

test('Users → Move customers opens the officer\'s customers, all ticked, ready to assign', async ({ page, request }) => {
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const branches = (await (await request.get('/api/v1/branches', { headers: admin })).json()).data;
  const branchId = branches[0].id;
  const mk = async (name) => {
    // Apart from administrators, every account belongs to an active employee.
    const [firstName, lastName] = name.split(' ');
    const employeeId = (await (await request.post('/api/v1/finance/employees', { headers: admin, data: { firstName, lastName, branchId, basicSalary: '1000' } })).json()).data.id;
    const r = await request.post('/api/v1/users', { headers: admin, data: { mustChangePassword: false, name, email: `${name.toLowerCase().replace(/\s/g, '.')}@test.local`, role: 'LOAN_OFFICER', branchId, password: 'Leaving-pass-2026!', employeeId } });
    expect(r.status(), await r.text()).toBe(201);
    return (await r.json()).data;
  };
  const leaving = await mk(`Leaving ${stamp}`);
  const taking = await mk(`Taking ${stamp}`);
  for (const n of ['Yaa', 'Afua', 'Abena']) {
    const c = await request.post('/api/v1/customers', { headers: admin, data: { branchId, officerId: leaving.id, firstName: n, lastName: `Move${stamp}`, phone: `050${stamp}${n.length}` } });
    expect(c.status(), await c.text()).toBe(201);
  }
  // The officer has left: disabled, but their customers still need a new officer.
  await request.put(`/api/v1/users/${leaving.id}`, { headers: admin, data: { active: false } });

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/customers');
  await expect(page.getByText('Tick customers to assign them to a loan officer.')).toBeVisible();

  await page.goto('/admin/users');
  await page.getByRole('row').filter({ hasText: `Leaving ${stamp}` }).getByRole('button', { name: 'Move customers' }).click();
  await page.waitForURL(/\/customers/);
  await expect(page.getByText('3 customers selected')).toBeVisible();
  await expect(page.getByLabel('Loan officer')).toHaveValue(String(leaving.id));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ao2-move-customers.png` });
  await page.getByRole('button', { name: 'Assign officer' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Loan officer *').selectOption(String(taking.id));
  await dlg.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText(`3 customers assigned to Taking ${stamp}`)).toBeVisible();
  const left = (await (await request.get(`/api/v1/customers?officerId=${leaving.id}`, { headers: admin })).json()).data;
  expect(left).toHaveLength(0);
});
