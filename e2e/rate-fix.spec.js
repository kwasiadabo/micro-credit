/** Data import → Fix imported interest rates: the card lists fractional rates (or says there are none). */
import { expect, test } from '@playwright/test';

test('the imported rate fix is on the Data import page', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.getByRole('link', { name: 'Data import' }).click();
  await expect(page.getByText('Fix imported interest rates')).toBeVisible();
  await expect(page.getByText(/No imported running loans with a rate below|loans chosen/)).toBeVisible();
});
