/** Investments in the browser: product setup, register an investor, capture, approve (someone else), pay a payout, reports. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);
const auth = async (request, email, password = 'Passw0rd!') => ({ Authorization: `Bearer ${(await (await request.post('/api/v1/auth/login', { data: { email, password } })).json()).data.token}` });
const monthsAgo = (n) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10); };

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test('investments: set up, capture, approve, pay, report', async ({ page, request }) => {
  test.setTimeout(180_000);
  const name = `Growth Note ${stamp}`;

  // Administrator: a product with a rate for each term.
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.getByRole('link', { name: 'Investment products' }).click();
  await page.getByRole('button', { name: 'New product' }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Name *').fill(name);
  await dlg.getByLabel('Term 1 rate').fill('20');
  await dlg.getByLabel('Term 2 rate').fill('24');
  await dlg.getByLabel('Term 3 rate').fill('28');
  await dlg.getByLabel('Early-closing rate (% a year) *').fill('10');
  await shot(page, 'iv1-product');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`${name} saved`)).toBeVisible();
  await expect(page.getByRole('cell', { name: /3 mo · 20%/ }).first()).toBeVisible();

  // Cashier: register the investor and capture an investment.
  await login(page, 'cashier.accra@microcredit.local');
  await page.getByRole('link', { name: 'Investors', exact: true }).click();
  await page.getByRole('button', { name: 'Register investor' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Full name *').fill(`Akosua Investor ${stamp}`);
  await dlg.getByLabel('Phone *').fill(`024${stamp}11`);
  await dlg.getByLabel('MoMo number').fill('0244123456');
  await dlg.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByText(/registered as INV\d{6}/)).toBeVisible();
  await page.getByRole('button', { name: 'New investment' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Product *').selectOption({ label: name });
  await dlg.getByLabel('Term *').selectOption('6');
  await dlg.getByLabel('Amount (GH₵) *').fill('10000');
  await dlg.getByLabel('Interest paid *').selectOption('MONTHLY');
  await expect(dlg.getByText('24% a year', { exact: true })).toBeVisible();
  // A rate agreed with the investor: needs a reason, shown to the approver.
  await dlg.getByLabel('Rate (% a year)').fill('25');
  await expect(dlg.getByRole('button', { name: /Capture/ })).toBeDisabled();
  await dlg.getByLabel('Why this rate was agreed *').fill('Large amount, long-standing investor');
  await expect(dlg.getByText('Agreed rate: 25% a year instead of the standard 24%.', { exact: false })).toBeVisible();
  await expect(dlg.getByText(/over 6 payments/)).toBeVisible();
  await shot(page, 'iv2-capture');
  await dlg.getByRole('button', { name: /Capture/ }).click();
  await expect(page.getByText(/IV\d{7} captured \(receipt IR\d{7}\)/)).toBeVisible();
  await expect(page.getByText('Awaiting approval').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0); // the cashier can't approve
  const url = page.url();

  // Manager: approves; the certificate is ready.
  await login(page, 'manager.accra@microcredit.local');
  await page.goto(url);
  await expect(page.getByText('Agreed rate 25% a year instead of the standard 24%')).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText(/approved: it is running/)).toBeVisible();
  await expect(page.getByText('25% a year (agreed; standard 24%)')).toBeVisible();
  await expect(page.getByText('Running').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Certificate' })).toBeVisible();
  await shot(page, 'iv3-approved');

  // A backdated one (captured by the manager, approved by the administrator) has interest due now.
  const manager = await auth(request, 'manager.accra@microcredit.local');
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const invr = (await (await request.get(`/api/v1/investments/investors?q=Akosua Investor ${stamp}`, { headers: manager })).json()).data[0];
  const productId = (await (await request.get('/api/v1/investments/products', { headers: manager })).json()).data.find((p) => p.name === name).id;
  const cap = await request.post('/api/v1/investments', { headers: manager, data: { investorId: invr.id, productId, amount: '5000', termMonths: 3, payoutFrequency: 'MONTHLY', fundedBy: 'CASH', receivedDate: monthsAgo(1) } });
  expect(cap.status(), await cap.text()).toBe(201);
  expect((await request.post(`/api/v1/investments/${(await cap.json()).data.id}/approve`, { headers: admin })).status()).toBe(200);

  // Cashier pays it from the payouts list.
  await login(page, 'cashier.accra@microcredit.local');
  await page.getByRole('link', { name: /Payouts due/ }).click();
  const row = page.getByRole('row', { name: new RegExp(`Akosua Investor ${stamp}`) }).first();
  await expect(row).toBeVisible();
  await shot(page, 'iv4-payouts');
  await row.getByRole('button', { name: 'Pay' }).click();
  dlg = page.getByRole('dialog');
  await expect(dlg.getByText('0244123456')).toBeVisible(); // the investor's MoMo number
  await dlg.getByLabel('Reference').fill('MM-7788');
  await dlg.getByRole('button', { name: /^Paid / }).click();
  await expect(page.getByText(/paid \(advice IP\d{7}\)/)).toBeVisible();

  // Reports: the Investments group.
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Investments' })).toBeVisible();
  await page.getByRole('link', { name: /Investment register/ }).click();
  await page.getByRole('button', { name: 'Run report' }).click();
  await expect(page.getByText(`Akosua Investor ${stamp}`).first()).toBeVisible();
  await shot(page, 'iv5-register');

  // The main dashboard has the investments block.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Investments', exact: true })).toBeVisible();
  await expect(page.getByText('Funds held')).toBeVisible();
  await expect(page.getByText('Invested vs paid out (6 months)')).toBeVisible();
  await page.getByRole('heading', { name: 'Investments', exact: true }).scrollIntoViewIfNeeded();
  await shot(page, 'iv8-dashboard');
});

test('change what happens at maturity: asked by a cashier, approved by a manager', async ({ page, request }) => {
  const admin = await auth(request, 'admin@microcredit.local', 'Admin@12345');
  const cashier = await auth(request, 'cashier.accra@microcredit.local');
  const manager = await auth(request, 'manager.accra@microcredit.local');
  let product = (await (await request.get('/api/v1/investments/products', { headers: admin })).json()).data.find((p) => p.active);
  if (!product) product = (await (await request.post('/api/v1/investments/products', { headers: admin, data: { name: `Change Note ${stamp}`, terms: [{ months: 6, ratePct: 24 }], payoutOptions: ['MATURITY'], minAmount: '100', earlyRatePct: 10 } })).json()).data;
  const me = (await (await request.get('/api/v1/auth/me', { headers: cashier })).json()).data;
  const iv = (await (await request.post('/api/v1/investments/investors', { headers: cashier, data: { name: `Yaw Change ${stamp}`, phone: `020${stamp}22`, branchId: me.branchId } })).json()).data;
  const cap = await request.post('/api/v1/investments', { headers: cashier, data: { investorId: iv.id, productId: product.id, amount: '2000', termMonths: product.terms[0].months, payoutFrequency: product.payoutOptions.split(',')[0], fundedBy: 'CASH', maturityInstruction: 'PAYOUT' } });
  expect(cap.status(), await cap.text()).toBe(201);
  const inv = (await cap.json()).data;
  expect((await request.post(`/api/v1/investments/${inv.id}/approve`, { headers: manager })).status()).toBe(200);

  await login(page, 'cashier.accra@microcredit.local');
  await page.goto(`/investments/${inv.id}`);
  await page.getByRole('button', { name: 'Change at maturity' }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('At maturity *').selectOption('ROLLOVER_ALL');
  await dlg.getByLabel('Reason *').fill('Investor phoned to reinvest everything');
  await dlg.getByRole('button', { name: 'Ask for approval' }).click();
  await expect(page.getByText('Change sent for approval')).toBeVisible();
  await expect(page.getByText('Change asked').first()).toBeVisible();
  await shot(page, 'iv6-change-asked');

  await login(page, 'manager.accra@microcredit.local');
  await page.goto(`/investments/${inv.id}`);
  await page.getByRole('button', { name: 'Decide' }).click();
  dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Roll over principal and interest')).toBeVisible();
  await dlg.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText(/Change approved/)).toBeVisible();
  await expect(page.getByText('Roll over principal and interest').first()).toBeVisible();
  await expect(page.getByText(/At maturity changed from “pay out principal and interest”/)).toBeVisible();
  await shot(page, 'iv7-change-approved');
});
