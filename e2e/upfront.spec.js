/**
 * Processing fee + collateral before approval: the administrator sets the company-wide rates, an
 * application cannot be approved until the fee and collateral are recorded, and the collateral then
 * shows as held on the customer's savings. Rates are reset to 0 afterwards so the other specs are
 * unaffected. Requires the dev servers and demo data (see loan-flow.spec.js).
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-6);
let loanUrl, customerId;

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}
async function token(request, email, password = 'Passw0rd!') {
  const r = await request.post('/api/v1/auth/login', { data: { email, password } });
  return (await r.json()).data;
}

test.describe.configure({ mode: 'serial' });

test.afterAll(async ({ request }) => {
  const { token: t } = await token(request, 'admin@microcredit.local', 'Admin@12345');
  await request.put('/api/v1/calendar/settings', { headers: { Authorization: `Bearer ${t}` }, data: { processingFeePct: 0, collateralPct: 0 } });
});

test('administrator sets the processing fee and collateral rates', async ({ page }) => {
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.goto('/admin/company');
  await page.getByLabel('Processing fee (% of loan)').fill('2');
  await page.getByLabel('Cash collateral (% of loan)').fill('10');
  await expect(page.getByText(/On a GH₵1,000\.00 loan: fee GH₵20\.00 \+ collateral GH₵100\.00/)).toBeVisible();
  await shot(page, 'u1-company-rates');
  await page.getByRole('button', { name: 'Save' }).last().click();
  await expect(page.getByText('Loan requirements saved')).toBeVisible();
});

test('an application cannot be approved until its fee and collateral are paid', async ({ page, request }) => {
  const { token: t, user } = await token(request, 'kofi@microcredit.local');
  const headers = { Authorization: `Bearer ${t}` };
  const c = await request.post('/api/v1/customers', { headers, data: { branchId: user.branchId, firstName: 'Abena', lastName: `Upfront${stamp}`, gender: 'FEMALE', phone: `055${stamp}9`, occupation: 'Seamstress' } });
  expect(c.status(), await c.text()).toBe(201);
  customerId = (await c.json()).data.id;
  const products = (await (await request.get('/api/v1/products', { headers })).json()).data;
  const product = products.find((p) => p.code === 'MKT-W');
  const l = await request.post('/api/v1/loans', { headers, data: { customerId, productId: product.id, principal: '1500', instalments: 8, frequency: 'WEEKLY' } });
  expect(l.status(), await l.text()).toBe(201);
  loanUrl = `/loans/${(await l.json()).data.id}`;

  await login(page, 'manager.accra@microcredit.local');
  await page.goto('/approvals');
  await expect(page.getByRole('row', { name: new RegExp(`Upfront${stamp}`) }).getByText(/Unpaid · GH₵180\.00/)).toBeVisible();
  await page.goto(loanUrl);
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
  await expect(page.getByText(/must pay the processing fee GH₵30\.00 \(2%\) \+ cash collateral GH₵150\.00 \(10%\)/)).toBeVisible();
  await shot(page, 'u2-unpaid');

  await page.getByRole('button', { name: 'Record fee & collateral' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Total to receive')).toBeVisible();
  await shot(page, 'u3-pay-modal');
  const popup = page.waitForEvent('popup').catch(() => null);
  await dlg.getByRole('button', { name: /Record GH₵180\.00/ }).click();
  await expect(page.getByText(/Receipt UP\d{7}: fee and collateral recorded/)).toBeVisible();
  await popup;
  await expect(page.getByText(/GH₵150\.00 held in savings/)).toBeVisible();
  await shot(page, 'u4-paid');

  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
});

test('the customer page shows the collateral held in savings', async ({ page }) => {
  await login(page, 'cashier.accra@microcredit.local');
  await page.goto(`/customers/${customerId}`);
  await expect(page.getByText(/GH₵150\.00 held as collateral · GH₵0\.00 available/).first()).toBeVisible();
  await shot(page, 'u5-customer-savings');
});
