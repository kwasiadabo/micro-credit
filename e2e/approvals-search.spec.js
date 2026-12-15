/** Approvals & disbursement: the loans awaiting approval, and those approved awaiting payout, can be searched. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const stamp = Date.now().toString().slice(-6);

test('searching the approval and disbursement queues', async ({ page, request }) => {
  const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const H = { headers: { Authorization: `Bearer ${t}` } };
  const post = async (path, data, h = H) => {
    const r = await request.post(`/api/v1${path}`, { ...h, data });
    expect(r.status(), `${path}: ${await r.text()}`).toBeLessThan(300);
    return (await r.json()).data;
  };
  const branchId = (await (await request.get('/api/v1/branches', H)).json()).data[0].id;
  const product = await post('/products', { code: `AS${stamp}`, name: `Approval search ${stamp}`, minPrincipal: '100', maxPrincipal: '50000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', charges: [] });
  const officer = (await (await request.get(`/api/v1/users?portfolio=true&active=true&branchId=${branchId}`, H)).json()).data.find((u) => u.canSignIn);
  const asOfficer = { headers: { Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { username: officer.email, password: 'Passw0rd!' } })).json()).data.token}` } };
  const apply = async (first) => {
    const c = await post('/customers', { branchId, officerId: officer.id, firstName: first, lastName: `Queue${stamp}`, phone: `050${stamp}${first.length}` });
    return post('/loans', { customerId: c.id, productId: product.id, principal: '1000', instalments: 3, frequency: 'MONTHLY' }, asOfficer);
  };
  const ama = await apply('Amabel');
  await apply('Kwabena');
  const approvedLoan = await apply('Serwaa');
  if (approvedLoan.upfront?.required && !approvedLoan.upfront?.paid) await post(`/loans/${approvedLoan.id}/upfront-payment`, { method: 'CASH' });
  await post(`/loans/${approvedLoan.id}/approve`, { notes: 'Search test' });

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.getByRole('link', { name: 'Approvals & disbursement' }).click();

  const pending = page.locator('section', { has: page.getByRole('heading', { name: /^Awaiting approval/ }) });
  await pending.getByLabel('Search awaiting approval').fill(`Amabel Queue${stamp}`);
  await expect(pending.getByText(/1 of \d+ match/)).toBeVisible();
  await expect(pending.getByText(ama.loanNo).first()).toBeVisible();
  await expect(pending.getByText(`Kwabena Queue${stamp}`)).toHaveCount(0);
  await pending.getByLabel('Search awaiting approval').fill(ama.loanNo);
  await expect(pending.getByText(`Amabel Queue${stamp}`).first()).toBeVisible();
  await shot(page, 'as1-pending');

  // Each list is on its own tab, with the number waiting.
  await expect(page.getByRole('button', { name: /^Awaiting approval\s*\d+/ })).toBeVisible();
  await page.getByRole('button', { name: /^Approved — awaiting disbursement/ }).click();
  await expect(page).toHaveURL(/tab=approved/);
  await expect(pending).toHaveCount(0);
  const approved = page.locator('section', { has: page.getByRole('heading', { name: /^Approved — awaiting disbursement/ }) });
  await approved.getByLabel('Search approved — awaiting disbursement').fill(`Serwaa Queue${stamp}`);
  await expect(approved.getByText(approvedLoan.loanNo).first()).toBeVisible();
  await approved.getByLabel('Search approved — awaiting disbursement').fill(`Amabel Queue${stamp}`);
  await expect(approved.getByText(/0 of \d+ match/)).toBeVisible();
  await shot(page, 'as2-approved');
  await page.getByRole('button', { name: /^Group loans awaiting approval/ }).click();
  await expect(page.getByRole('heading', { name: /^Group loans awaiting approval/ })).toBeVisible();
  await request.put(`/api/v1/products/${product.id}`, { ...H, data: { active: false } });
});
