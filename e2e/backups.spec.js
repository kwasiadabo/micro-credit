/** Administration → Backups: the warning banner, Back up now, and the run appearing as Succeeded. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;

async function login(page, email, password) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test('an administrator sees backup problems and takes a backup', async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  // Not copied off the server (no bucket here), so the banner shows on ordinary pages.
  await expect(page.getByRole('alert').filter({ hasText: 'Backups need attention.' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bk0-banner.png` });
  await page.getByRole('link', { name: 'Open Backups' }).click();
  await page.waitForURL(/\/admin\/backups$/);
  await expect(page.getByRole('heading', { name: 'Backups', exact: true })).toBeVisible();
  await expect(page.getByText('Backups are not being copied off the server.')).toBeVisible();
  await page.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.getByText('Backup started. It appears below when it finishes.')).toBeVisible();
  // The worker takes it; the page refreshes every few seconds while it runs.
  await expect(page.getByRole('cell', { name: 'Succeeded' }).first()).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText(/^By /).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bk1-page.png`, fullPage: true });
  // Loan officers have no Backups menu item.
  await login(page, 'kofi@microcredit.local', 'Passw0rd!');
  await expect(page.getByRole('link', { name: 'Backups' })).toHaveCount(0);
  await expect(page.getByText('Backups need attention.')).toHaveCount(0);
});
