/** Customer list report: on the Reports page, and downloadable from Customers as Excel or PDF. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

// Downloads here are checked as browser downloads: no Save box (a test cannot answer it).
test.beforeEach(({ page }) => page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })));

test('the customer list is a report and downloads from the Customers page', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('manager.accra@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();

  await page.goto('/reports');
  await page.getByText('Customer list', { exact: true }).click();
  await expect(page.getByText('KYC verified')).toBeVisible();
  await expect(page.getByLabel('Customer status')).toBeVisible();
  await shot(page, 'cl1-report');

  await page.goto('/customers');
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).click()]);
  expect(xlsx.suggestedFilename()).toBe('customers.xlsx');
});
