/** Customers → Verify all KYC: counts, reason and confirmation before anything changes. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

test('the bulk KYC dialog asks for a reason and a confirmation', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Verify all KYC' }).click();
  const dlg = page.getByRole('dialog', { name: 'Mark all pending customers as KYC verified' });
  await expect(dlg.getByText(/waiting for KYC/)).toBeVisible();
  const verify = dlg.getByRole('button', { name: /^Verify \d/ });
  await dlg.getByLabel('Reason *').fill('All Ghana Cards checked at the branches');
  await expect(verify).toBeDisabled(); // confirmation still needed
  await dlg.getByLabel(/I confirm these customers/).check();
  await shot(page, 'k1-bulk-kyc');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toHaveCount(0);
});
