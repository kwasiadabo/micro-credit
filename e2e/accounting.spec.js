/**
 * Accounting end to end: the accountant opens the books (first run only), posts a payment voucher, reads
 * the statements; a cashier counts the cash; the bank reconciliation and month-end pages load.
 * Requires the dev servers and demo data (see loan-flow.spec.js).
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const ACCOUNTANT = { email: 'accountant@microcredit.local', password: 'Ledger-Pass-2026' };

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  // The demo data may predate the Accountant role: make sure the demo accountant exists.
  const auth = await request.post('/api/v1/auth/login', { data: { email: 'admin@microcredit.local', password: 'Admin@12345' } });
  const { token } = (await auth.json()).data;
  const headers = { Authorization: `Bearer ${token}` };
  const users = (await (await request.get('/api/v1/users', { headers })).json()).data;
  const existing = users.find((u) => u.email === ACCOUNTANT.email);
  const r = existing
    ? await request.put(`/api/v1/users/${existing.id}`, { headers, data: { password: ACCOUNTANT.password, active: true, mustChangePassword: false } })
    : await request.post('/api/v1/users', { headers, data: { mustChangePassword: false, name: 'Akosua Mensah', email: ACCOUNTANT.email, role: 'ACCOUNTANT', password: ACCOUNTANT.password } });
  expect(r.ok(), await r.text()).toBe(true);
  // Clear counts an earlier run left waiting, so today's count can be recorded.
  const acc = (await (await request.post('/api/v1/auth/login', { data: ACCOUNTANT })).json()).data.token;
  const pending = (await (await request.get('/api/v1/accounting/cash-counts?status=PENDING', { headers: { Authorization: `Bearer ${acc}` } })).json()).data ?? [];
  for (const c of pending) await request.post(`/api/v1/accounting/cash-counts/${c.id}/reject`, { headers: { Authorization: `Bearer ${acc}` } });
  // Earlier test runs may have paid out more than the test cash: bring Accra's cash back above zero from the bank.
  const h = { Authorization: `Bearer ${acc}` };
  const cash = ((await (await request.get('/api/v1/accounting/cash-position', { headers: h })).json()).data ?? []).find((a) => a.code === '1010-ACC');
  const bank = ((await (await request.get('/api/v1/accounting/accounts', { headers: h })).json()).data ?? []).find((a) => a.systemKey === 'BANK');
  if (cash && bank && cash.balance < 0) {
    const t = await (await request.post('/api/v1/accounting/transfers', { headers: h, data: { fromAccountId: bank.id, toAccountId: cash.id, amount: ((-cash.balance + 100_000) / 100).toFixed(2), narration: 'Test float top-up' } })).json();
    // Above the approval limit a transfer waits for a second person: the administrator approves it.
    if (t.data?.status === 'PENDING') await request.post(`/api/v1/accounting/journals/${t.data.id}/approve`, { headers: { Authorization: `Bearer ${token}` } });
  }
});

test('accountant opens the books and the control check agrees', async ({ page }) => {
  await login(page, ACCOUNTANT.email, ACCOUNTANT.password);
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page.getByText(/The books are not open yet|Control check/).first()).toBeVisible();
  if (await page.getByRole('button', { name: 'Enter opening balances' }).isVisible()) {
    await page.getByRole('button', { name: 'Enter opening balances' }).click();
    await expect(page.getByRole('heading', { name: 'Opening balances' })).toBeVisible();
    await page.getByLabel('Debit, line 1').fill('5000');
    await shot(page, 'a1-opening');
    await page.getByRole('button', { name: 'Open the books' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Open the books' }).click();
    await expect(page.getByText(/The books are open/)).toBeVisible();
  }
  await expect(page.getByText('Control check')).toBeVisible();
  await expect(page.getByText(/difference GH₵/)).toHaveCount(0);
  await shot(page, 'a2-overview');
});

test('a payment voucher posts and appears in the statements', async ({ page }) => {
  await login(page, ACCOUNTANT.email, ACCOUNTANT.password);
  await page.goto('/accounting/new/payment');
  await page.getByLabel('Paid from *').selectOption({ label: '1010-ACC Cash on hand – Accra Central' });
  await page.getByLabel('Paid to').fill('ECG');
  await page.getByLabel('Details *').fill('Electricity bill, November');
  await page.getByLabel('Account, line 1').selectOption({ label: '5030 Utilities' });
  await page.getByLabel('Amount, line 1').fill('120');
  await shot(page, 'a3-voucher-form');
  await page.getByRole('button', { name: /^Post · GH₵120\.00/ }).click();
  await expect(page.getByText(/JV\d{7} posted/)).toBeVisible();
  await expect(page.getByText('Posted', { exact: true })).toBeVisible();
  await shot(page, 'a4-voucher');

  await page.getByRole('link', { name: 'Financial reports' }).click();
  await page.getByRole('link', { name: /Trial balance/ }).click();
  await expect(page.getByText('Balanced:')).toBeVisible();
  await expect(page.getByText('Yes', { exact: true })).toBeVisible();
  await shot(page, 'a5-trial-balance');
  await page.goto('/reports/balance-sheet');
  await expect(page.getByText('Total liabilities and equity')).toBeVisible();
  await shot(page, 'a6-balance-sheet');
  await page.goto('/reports/income-statement');
  await expect(page.getByRole('cell', { name: 'Utilities' })).toBeVisible();
});

test('cashier counts the cash; reconciliation and month-end pages load', async ({ page }) => {
  await login(page, 'cashier.accra@microcredit.local');
  await page.getByRole('link', { name: 'Cash count' }).click();
  const box = page.getByText('The ledger says there should be').locator('..');
  await expect(box).toContainText(/GH₵[\d,]+\.\d{2}/);
  const expected = (await box.innerText()).split('\n').pop();
  await page.getByLabel('Cash counted (GH₵) *').fill(expected.replace(/[^\d.]/g, ''));
  await expect(page.getByText('The cash agrees with the ledger')).toBeVisible();
  await shot(page, 'a7-cash-count');
  await page.getByRole('button', { name: 'Record count' }).click();
  await expect(page.getByText(/Count recorded/)).toBeVisible();

  await login(page, ACCOUNTANT.email, ACCOUNTANT.password);
  await page.goto('/accounting/bank');
  await expect(page.getByText('Balance per books')).toBeVisible();
  await shot(page, 'a8-bank');
  await page.goto('/accounting/close');
  await expect(page.getByText('Loan loss provision', { exact: true })).toBeVisible();
  await shot(page, 'a9-close');
  await page.goto('/accounting/accounts');
  await expect(page.getByText('Gross loan portfolio').first()).toBeVisible();
});
