/** The Defaulters list on the dashboard: the longest overdue first, opens a loan, links to the full report. */
import { expect, test } from '@playwright/test';

async function login(page, email, password) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

const row = (i, dpd) => ({ loanId: 1, loanNo: `LN00000${10 + i}`, customer: `Customer ${i}`, phone: '0240000000', branch: 'Head Office', officer: 'Kofi Mensah', product: 'SME-M', dpd, arrears: 50000, outstanding: 200000, lastPayment: '2026-10-01', guarantor: 'Ama Boateng 0550000000' });

test('the dashboard lists defaulters, longest overdue first', async ({ page }) => {
  const rows = Array.from({ length: 12 }, (_, i) => row(i, 120 - i * 5));
  await page.route('**/api/v1/reports/defaulters?format=json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { key: 'defaulters', title: 'Defaulters list', columns: [], rows, totals: {}, summary: [] } }) }));
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  const card = page.locator('section', { has: page.getByRole('link', { name: 'Full report' }) });
  await expect(card).toBeVisible();
  await expect(card.getByText('12', { exact: true })).toBeVisible(); // the count
  await expect(card.getByText('GH₵6,000.00')).toBeVisible(); // 12 × GH₵500 arrears
  await expect(card.locator('tbody tr')).toHaveCount(10);
  await expect(card.getByText('Showing the 10 longest overdue of 12.')).toBeVisible();
  await expect(card.getByRole('columnheader', { name: 'Officer' })).toBeVisible();
  await card.getByRole('link', { name: 'Full report' }).click();
  await expect(page).toHaveURL(/\/reports\/defaulters$/);
  await page.goBack();
  await page.locator('section', { has: page.getByRole('link', { name: 'Full report' }) }).locator('tbody tr').first().click();
  await expect(page).toHaveURL(/\/loans\/1$/);
});

test('a loan officer sees "My defaulters" (their own), without the officer column', async ({ page }) => {
  await page.route('**/api/v1/reports/defaulters?format=json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { rows: [row(1, 45)] } }) }));
  await login(page, 'kofi@microcredit.local', 'Passw0rd!');
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'My defaulters' }) });
  await expect(card).toBeVisible();
  await expect(card.getByRole('columnheader', { name: 'Officer' })).toHaveCount(0);
  await expect(card.getByText('Showing the')).toHaveCount(0);
});
