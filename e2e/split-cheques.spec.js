/**
 * Paying a loan out with more than one cheque: the form adds cheques, shows what is left to cover, and the loan
 * then lists each cheque. Uses its own customer, product and bank accounts.
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const stamp = Date.now().toString().slice(-6);

test('a loan is paid out with two cheques from two bank accounts', async ({ page, request }) => {
  const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const H = { headers: { Authorization: `Bearer ${t}` } };
  const post = async (path, data, h = H) => {
    const r = await request.post(`/api/v1${path}`, { ...h, data });
    expect(r.status(), `${path}: ${await r.text()}`).toBeLessThan(300);
    return (await r.json()).data;
  };
  const branchId = (await (await request.get('/api/v1/branches', H)).json()).data[0].id;
  const product = await post('/products', { code: `SC${stamp}`, name: `Split cheques ${stamp}`, minPrincipal: '100', maxPrincipal: '50000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', charges: [] });
  const officer = (await (await request.get(`/api/v1/users?portfolio=true&active=true&branchId=${branchId}`, H)).json()).data.find((u) => u.canSignIn);
  const customer = await post('/customers', { branchId, officerId: officer.id, firstName: 'Kweku', lastName: `Cheques${stamp}`, phone: `054${stamp}1` });
  const kofi = { headers: { Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { username: officer.email, password: 'Passw0rd!' } })).json()).data.token}` } };
  const loan = await post('/loans', { customerId: customer.id, productId: product.id, principal: '10000', instalments: 4, frequency: 'MONTHLY' }, kofi);
  if (loan.upfront?.required && !loan.upfront?.paid) await post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' });
  await post(`/loans/${loan.id}/approve`, { notes: 'Split cheque test' });
  const a = await post('/bank-accounts', { bankName: `Bank A${stamp}`, bankBranch: 'Ring Road', accountName: 'Disbursement', accountNumber: `71${stamp}` });
  const b = await post('/bank-accounts', { bankName: `Bank B${stamp}`, bankBranch: 'Osu', accountName: 'Disbursement', accountNumber: `72${stamp}` });

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto(`/loans/${loan.id}`);
  await page.getByRole('button', { name: 'Disburse', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Paid from (company bank account) *').selectOption(String(a.id));
  await dlg.getByLabel('Cheque number *').fill(`A${stamp}`);
  await dlg.getByRole('button', { name: 'Add another cheque' }).click();
  await dlg.getByLabel('Cheque 1 amount (GH₵) *').fill('6000');
  await dlg.getByLabel('Cheque 2 number *').fill(`B${stamp}`);
  await dlg.getByLabel('Cheque 2 amount (GH₵) *').fill('3000');
  await expect(dlg.getByText(/1,000\.00 short/)).toBeVisible();
  await expect(dlg.getByRole('button', { name: /^Disburse/ })).toBeDisabled();
  await dlg.getByLabel('Cheque 2 amount (GH₵) *').fill('4000');
  await dlg.getByLabel('Cheque 2 drawn on').selectOption(String(b.id));
  await expect(dlg.getByText(/Cheques total .*10,000\.00 of .*10,000\.00/)).toBeVisible();
  await shot(page, 'sc1-form');
  await dlg.getByRole('button', { name: /^Disburse/ }).click();
  await expect(page.getByText('2 cheques recorded — loan disbursed')).toBeVisible();

  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const card = page.locator('section', { has: page.getByRole('heading', { name: /^Disbursement cheques/ }) }).last();
  await expect(card.getByText(`A${stamp}`, { exact: true }).first()).toBeVisible();
  await expect(card.getByText(`B${stamp}`, { exact: true }).first()).toBeVisible();
  await expect(card.getByRole('heading', { name: /Disbursement cheques — 2 cheques, .*10,000\.00/ })).toBeVisible();
  await shot(page, 'sc2-cheques');
});
