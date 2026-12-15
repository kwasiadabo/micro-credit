/** Roles & responsibilities: create a role from an existing one, take a responsibility away, give it to a user. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);

test('an administrator creates a role and assigns it', async ({ page, request }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.getByRole('link', { name: 'Roles & responsibilities' }).click();
  await expect(page.getByRole('button', { name: /Loan officer/ })).toBeVisible();
  await shot(page, 'r1-roles');

  await page.getByRole('button', { name: 'New role' }).click();
  await page.getByLabel('Name *').fill(`Credit analyst ${stamp}`);
  await page.getByLabel('Start from').selectOption({ label: 'Loan officer' });
  await page.getByRole('radio', { name: /Their branch/ }).click();
  await page.getByLabel('Post repayments').uncheck();
  await page.getByLabel('Record credit bureau checks').check();
  await shot(page, 'r2-new-role');
  await page.getByRole('button', { name: 'Create role' }).click();
  await expect(page.getByText(new RegExp(`Role Credit analyst ${stamp} \\(\\w+\\) created`))).toBeVisible();

  const token = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const branchId = (await (await request.get('/api/v1/branches', { headers: { Authorization: `Bearer ${token}` } })).json()).data[0].id;
  const emp = await request.post('/api/v1/finance/employees', { headers: { Authorization: `Bearer ${token}` }, data: { firstName: 'Ama', lastName: `Analyst${stamp}`, email: `ama.analyst${stamp}@test.local`, position: 'credit analyst', branchId, basicSalary: '1000' } });
  expect(emp.status(), await emp.text()).toBe(201);
  const staffNo = (await emp.json()).data.staffNo;

  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await page.getByRole('button', { name: 'New user' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Role *').selectOption({ label: `Credit analyst ${stamp}` });
  await expect(dlg.getByText('Reach: their branch')).toBeVisible();
  // Apart from administrators, an account is for an active employee: choosing one fills in their details.
  await expect(dlg.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dlg.getByLabel('Employee *').selectOption({ label: `Ama Analyst${stamp} (${staffNo}) — credit analyst` });
  await expect(dlg.getByLabel('Full name *')).toHaveValue(`Ama Analyst${stamp}`);
  await expect(dlg.getByLabel('Email *')).toHaveValue(`ama.analyst${stamp}@test.local`);
  await dlg.getByLabel('Password *').fill('Analyst-pass-2026!');
  await shot(page, 'r2b-new-user');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('User saved')).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`Ama Analyst${stamp}`) })).toContainText('credit analyst');
});

test('a new user chooses their own password at first sign-in', async ({ page, request }) => {
  const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const me = (await (await request.get('/api/v1/auth/me', { headers: { Authorization: `Bearer ${t}` } })).json()).data;
  const branchId = (await (await request.get('/api/v1/branches', { headers: { Authorization: `Bearer ${t}` } })).json()).data[0].id;
  const email = `first${stamp}@microcredit.local`;
  const employeeId = (await (await request.post('/api/v1/finance/employees', { headers: { Authorization: `Bearer ${t}` }, data: { firstName: 'Fiona', lastName: 'First', branchId, basicSalary: '1000' } })).json()).data.id;
  const r = await request.post('/api/v1/users', { headers: { Authorization: `Bearer ${t}` }, data: { name: 'Fiona First', email, role: 'CASHIER', branchId, password: 'Given-pass-2026!', employeeId } });
  expect(r.status(), await r.text()).toBe(201);
  expect(me.role).toBe('ADMIN');

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Given-pass-2026!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Choose your own password' })).toBeVisible();
  await shot(page, 'r3-choose-password');
  await page.getByLabel('Password you were given').fill('Given-pass-2026!');
  await page.getByLabel('New password').fill('Fiona-own-2026');
  await page.getByLabel('Type it again').fill('Fiona-own-2026');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening), Fiona/)).toBeVisible();
});
