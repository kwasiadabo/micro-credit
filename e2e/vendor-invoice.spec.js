/** Software vendor: each monthly bill shows loans × fee and opens its invoice. */
import { expect, test } from '@playwright/test';

test('the software vendor page shows the invoice for each month', async ({ page, request }) => {
  const token = (await (await request.post('/api/v1/auth/login', { data: { email: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
  await request.post('/api/v1/vendor/bills', { headers: { Authorization: `Bearer ${token}` }, data: { period: d.toISOString().slice(0, 7) } }); // last month's, if not raised yet
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/admin/vendor');
  await expect(page.getByRole('columnheader', { name: 'Loans × fee' })).toBeVisible();
  await expect(page.getByText(/VX-\d{6}/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Invoice' }).first().click();
  await expect(page.getByRole('dialog').or(page.locator('[role="dialog"]')).first()).toBeVisible();
});
