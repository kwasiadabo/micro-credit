/** Dashboard cards explain themselves: hover a card (or focus its ⓘ) for what the figure means. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;

test('hovering a dashboard card shows what it means', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();

  const tip = (text) => page.getByRole('tooltip').filter({ hasText: text });
  await expect(tip('Principal still owed on all running loans')).toBeHidden();
  await page.getByText('Outstanding portfolio', { exact: true }).hover();
  await expect(tip('Principal still owed on all running loans')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dh1-portfolio-hint.png` });

  await page.getByText('Pending approval', { exact: true }).hover();
  await expect(tip('Loan applications waiting for a decision')).toBeVisible();
  await expect(tip('Principal still owed on all running loans')).toBeHidden();

  await page.getByRole('heading', { name: /Portfolio quality/ }).hover();
  await expect(tip('Principal outstanding split by days late')).toBeVisible();

  // Keyboard and touch: the ⓘ opens it too.
  await page.mouse.move(0, 0);
  await page.getByText('Collection rate', { exact: true }).first().scrollIntoViewIfNeeded();
  await page.locator('p', { hasText: /^Collection rate/ }).first().getByRole('button', { name: 'What is this?' }).focus();
  await expect(tip('Of the instalments that fell due in the period')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dh2-collection-rate-hint.png` });
});
