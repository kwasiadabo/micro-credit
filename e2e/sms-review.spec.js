/** Messages: reminders wait for review; staff take a customer off and send the rest. Skipped when none are waiting. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

test('review reminders: remove one, send the others', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('manager.accra@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/messages');
  await page.waitForLoadState('networkidle');
  // Needs reminders waiting (they are created by the 07:00 job, or "Queue today's reminders").
  test.skip(!(await page.getByText(/waiting for review/).count()), 'No reminders waiting for review in this database');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  const boxes = page.getByRole('checkbox', { name: /Select message to/ });
  const n = await boxes.count();
  expect(n).toBeGreaterThanOrEqual(2);
  await boxes.first().check();
  await shot(page, 's1-review');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remove selected' }).click();
  await expect(page.getByText(/1 customer taken off/)).toBeVisible();
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: 'Send selected' }).click();
  await expect(page.getByText(/sent to the provider/)).toBeVisible();
  await page.getByLabel('Any status').or(page.locator('select').filter({ hasText: 'Waiting for review' })).first().selectOption('CANCELLED');
  await expect(page.getByText(/Removed by/).first()).toBeVisible();
  await shot(page, 's2-removed');
});
