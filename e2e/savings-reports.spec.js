/** Reports → Savings: savings accounts and deposits & withdrawals open, filter and show figures. */
import { expect, test } from '@playwright/test';
import { FEATURES } from '@mc/shared';

const SHOTS = process.env.E2E_SHOTS;

test('savings reports', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Savings', exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Savings accounts/ }).click();
  await page.getByLabel('From').fill('2026-01-01');
  if (FEATURES.susu) await page.getByLabel('Account type').selectOption('SAVINGS');
  else await expect(page.getByLabel('Account type')).toHaveCount(0); // savings only while susu is switched off
  await page.getByRole('button', { name: 'Run report' }).click();
  await expect(page.getByRole('columnheader', { name: 'Available (now)' })).toBeVisible();
  await expect(page.getByText('Idle 180+ days')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/sv1-accounts.png`, fullPage: true });
  await page.goto('/reports');
  await page.getByRole('link', { name: /Savings deposits and withdrawals/ }).click();
  await page.getByLabel('From').fill('2026-01-01');
  await page.getByRole('button', { name: 'Run report' }).click();
  await expect(page.getByRole('columnheader', { name: 'Balance after' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Deposit', exact: true }).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/sv2-transactions.png`, fullPage: true });
});
