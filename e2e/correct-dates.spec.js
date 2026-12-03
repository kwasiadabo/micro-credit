/** Correct a loan's disbursement date: the administrator previews the effect before saving. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

test('preview a corrected disbursement date', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/loans?status=ACTIVE');
  await page.getByText(/^LN\d{7}$/).first().click();
  await page.getByRole('button', { name: 'Correct dates' }).click();
  const dlg = page.getByRole('dialog');
  const recorded = await dlg.getByLabel('Actual disbursement date *').inputValue();
  // A date in the future is refused, and the reason shows in the form.
  const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await dlg.getByLabel('Actual disbursement date *').fill(future);
  await dlg.getByRole('button', { name: 'Preview' }).click();
  await expect(dlg.getByText('The disbursement date cannot be in the future')).toBeVisible();
  // Keep the recorded date, move the first payment: the preview shows before and after.
  await dlg.getByLabel('Actual disbursement date *').fill(recorded);
  const first = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  await dlg.getByLabel('First payment date').fill(first);
  await dlg.getByRole('button', { name: 'Preview' }).click();
  await expect(dlg.getByText('After correction')).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Save correction' })).toBeDisabled(); // reason still needed
  await shot(page, 'cd1-preview');
});
