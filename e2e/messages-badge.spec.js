/** Messages held for review (reminders before they go) show as a count on the Messages menu item. */
import { expect, test } from '@playwright/test';

test('the Messages menu shows how many messages wait for review', async ({ page }) => {
  let waiting = 3;
  // The count comes from the messages list filtered to REVIEW; answer it here so the test needs no due loans.
  await page.route(/\/api\/v1\/ops\/sms\?.*status=REVIEW/, (route) => route.fulfill({ json: { success: true, data: [], meta: { page: 1, pageSize: 1, total: waiting } } }));
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  const item = page.getByRole('link', { name: /^Messages/ }).first();
  await expect(item.getByLabel('3 waiting to be sent')).toHaveText('3');
  // Customers and running loans show their counts too (totals, not alerts).
  const loans = page.getByRole('link', { name: 'Loans', exact: true }).first();
  await expect(loans.locator('span[title$="running loans"], span[title$="running loan"]')).toHaveText(/^\d[\d,]*$/);
  await expect(page.getByRole('link', { name: 'Customers', exact: true }).first().locator('span[title*="active customer"]')).toHaveText(/^\d[\d,]*$/);
  // Arrears: loans behind now (the e2e data has some), announced with the link.
  const arrearsLink = page.getByRole('link', { name: /^Arrears \d[\d,]* loans? in arrears$/ }).first();
  await expect(arrearsLink).toBeVisible();
  await expect(arrearsLink.locator('span[title*="in arrears"]')).toHaveText(/^\d[\d,]*$/);
  // Once they are dealt with the badge goes.
  waiting = 0;
  await item.click();
  await page.reload();
  await expect(page.getByRole('link', { name: /^Messages/ }).first().getByLabel(/waiting to be sent/)).toHaveCount(0);
});
