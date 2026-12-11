/** The menu can be searched: by name or other words, "/" jumps to it, Enter opens the first match. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;

async function login(page) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test('search the menu', async ({ page }) => {
  await login(page);
  const menu = page.getByRole('navigation', { name: 'Main menu' });
  const box = page.getByRole('searchbox', { name: 'Search the menu' });

  // "/" jumps to the box; a name narrows the menu across sections.
  await page.keyboard.press('/');
  await expect(box).toBeFocused();
  await page.keyboard.type('pay');
  await expect(menu.getByRole('link', { name: 'Payroll', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: /Payouts due/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: /^Customers/ })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ms1-pay.png` });

  // Other words: "sms" finds Messages and Broadcast SMS.
  await box.fill('sms');
  await expect(menu.getByRole('link', { name: /^Messages/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Broadcast SMS' })).toBeVisible();

  // Enter opens the first match and clears the box.
  await box.fill('trial balance');
  await expect(menu.getByRole('link', { name: 'Financial reports' })).toBeVisible();
  await box.press('Enter');
  await expect(page).toHaveURL(/\/accounting\/reports$/);
  await expect(box).toHaveValue('');
  await expect(menu.getByRole('link', { name: /^Customers/ })).toBeVisible();

  // A collapsed section opens for its match; nothing found says so; Esc clears.
  await page.getByRole('button', { name: 'Administration' }).click();
  await box.fill('backups');
  await expect(menu.getByRole('link', { name: /Backups/ })).toBeVisible();
  await box.fill('qwerty');
  await expect(menu.getByText(/Nothing in the menu matches/)).toBeVisible();
  await box.press('Escape');
  await expect(box).toHaveValue('');

  // Ctrl+K from anywhere.
  await page.getByRole('heading').first().click();
  await page.keyboard.press('Control+k');
  await expect(box).toBeFocused();
});

test('search the menu on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await login(page);
  await page.getByRole('button', { name: 'Open menu' }).click();
  const box = page.getByRole('searchbox', { name: 'Search the menu' }).last();
  await box.fill('investors');
  await page.getByRole('navigation', { name: 'Main menu' }).last().getByRole('link', { name: 'Investors' }).click();
  await expect(page).toHaveURL(/\/investments\/investors$/);
  await expect(page.getByRole('button', { name: 'Close menu' })).toHaveCount(0);
});
