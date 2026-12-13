/** Daily accounts: a manager takes a loan officer's account of the day; a shortage needs a note. */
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

test('an administrator takes an officer\'s account; officers have no such page', async ({ page, request }) => {
  const auth = await (await request.post('/api/v1/auth/login', { data: { email: 'kofi@microcredit.local', password: 'Passw0rd!' } })).json();
  const headers = { Authorization: `Bearer ${auth.data.token}` };
  const loan = (await (await request.get('/api/v1/loans?status=ACTIVE&pageSize=100', { headers })).json()).data.find((l) => l.totalOutstanding > 1_000);
  const paid = await request.post(`/api/v1/loans/${loan.id}/repayments`, { headers, data: { amount: '5', method: 'CASH' } });
  expect(paid.status()).toBe(201);
  const name = auth.data.user.name;

  await login(page, 'kofi@microcredit.local');
  await expect(page.getByRole('link', { name: 'Daily accounts' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: "Today's collections" })).toHaveCount(0);

  await login(page, 'admin@microcredit.local', 'Admin@12345');
  // Today's collections shows the officer's money before they account; the row opens them in Daily accounts.
  await page.getByRole('link', { name: "Today's collections" }).first().click();
  await expect(page.getByRole('heading', { name: "Today's collections" })).toBeVisible();
  const card = (title) => page.locator('section', { has: page.getByRole('heading', { name: title }) });
  await expect(card('By loan officer').getByRole('row').filter({ hasText: name })).toContainText('GH₵');
  await expect(card('Payments').getByRole('link', { name: loan.loanNo }).first()).toBeVisible();
  await card('Payments').getByLabel('Method').selectOption('CHEQUE');
  await expect(card('Payments').getByRole('link', { name: loan.loanNo })).toHaveCount(0);
  await card('Payments').getByLabel('Method').selectOption('');
  await page.getByLabel('Loan officer').selectOption({ label: name });
  await expect(card('By loan officer').locator('tbody tr')).toHaveCount(1);
  await expect(card('Payments').getByRole('link', { name: loan.loanNo }).first()).toBeVisible();
  if (SHOTS) { await page.waitForTimeout(1800); await page.screenshot({ path: `${SHOTS}/tc1.png`, fullPage: true }); }
  await card('By loan officer').getByRole('row').filter({ hasText: name }).click();
  await expect(page).toHaveURL(/\/collections\/accounts\?officer=\d+&date=/);
  await expect(page.getByRole('button', { name: /Take account|^Open$/ })).toHaveCount(1);
  await page.getByRole('link', { name: 'Dashboard' }).first().click();
  await page.getByRole('link', { name: 'Daily accounts' }).first().click();
  await expect(page.getByRole('heading', { name: 'Daily accounts' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await page.getByLabel('Loan officer').selectOption({ label: name });
  await expect(page.getByRole('button', { name: /Take account|^Open$/ })).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/da1-day.png`, fullPage: true });
  await row.getByRole('button', { name: /Take account|Open/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(`Recorded by ${name}`)).toBeVisible();
  const recorded = Number((await dialog.getByRole('row', { name: /^Cash / }).getByRole('cell').nth(1).innerText()).replace(/[^\d.]/g, ''));
  for (const m of ['Mobile money', 'Bank transfer', 'Cheque']) {
    const v = (await dialog.getByRole('row', { name: new RegExp(`^${m}`) }).getByRole('cell').nth(1).innerText()).replace(/[^\d.]/g, '');
    await dialog.getByLabel(`${m} handed over`).fill(v);
  }
  await dialog.getByLabel('Cash handed over').fill((recorded - 1).toFixed(2));
  await expect(dialog.getByText(/Short GH₵\s?1\.00/).first()).toBeVisible();
  const save = dialog.getByRole('button', { name: /Save/ });
  await dialog.getByPlaceholder(/20 short/).fill('');
  await expect(save).toBeDisabled();
  await dialog.getByPlaceholder(/20 short/).fill('GH₵ 1 to follow');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/da2-short.png` });
  await save.click();
  await expect(row.getByText('Short', { exact: true })).toBeVisible();

  // The rest is brought: the account is corrected and agrees.
  await row.getByRole('button', { name: 'Open' }).click();
  await dialog.getByLabel('Cash handed over').fill(recorded.toFixed(2));
  await save.click();
  await expect(row.getByText('Agrees')).toBeVisible();
  await page.getByRole('button', { name: 'Past accounts' }).click();
  await expect(page.getByRole('row').filter({ hasText: name }).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/da3-past.png`, fullPage: true });
});
