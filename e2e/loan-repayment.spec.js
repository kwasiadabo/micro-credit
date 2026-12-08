/** Menu → Loan repayment: a loan officer sees only their own customers' running loans and takes a payment. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test('the Loan repayment menu opens the officer\'s running loans, not Receipts', async ({ page, request }) => {
  const auth = await (await request.post('/api/v1/auth/login', { data: { email: 'kofi@microcredit.local', password: 'Passw0rd!' } })).json();
  const headers = { Authorization: `Bearer ${auth.data.token}` };
  const mine = (await (await request.get('/api/v1/loans?status=ACTIVE&pageSize=100', { headers })).json()).data;
  expect(mine.length).toBeGreaterThan(0);
  expect(mine.every((l) => l.officerId === auth.data.user.id)).toBe(true);

  await login(page, 'kofi@microcredit.local');
  await page.getByRole('link', { name: 'Loan repayment' }).first().click();
  await page.waitForURL(/\/loan-repayment$/);
  await expect(page.getByRole('heading', { name: 'Loan repayment' })).toBeVisible();
  await expect(page.getByText('Your customers with a running loan.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Receipts' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: mine[0].loanNo })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Amt due' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Overdue' })).toHaveCount(0);
  await expect(page.getByText(/^(Overdue · \d+ days?|Due today|Due \d)/).first()).toBeVisible();
  // The old /repayments address still goes to Receipts.
  await page.goto('/repayments');
  await page.waitForURL(/\/receipts$/);
  await page.goto('/loan-repayment');
  await page.getByPlaceholder('Customer name, number, phone or loan no.').fill(mine[0].loanNo);
  await expect(page.getByRole('link', { name: mine[0].loanNo })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lr1-list.png`, fullPage: true });
  await page.getByRole('button', { name: 'Take payment' }).first().click();
  await expect(page.getByRole('dialog').getByText(`Repayment — ${mine[0].loanNo}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Post repayment' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lr2-pay.png` });
  await page.getByRole('button', { name: 'Cancel' }).click();
});
