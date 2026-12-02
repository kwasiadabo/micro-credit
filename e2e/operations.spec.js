/**
 * Operations end to end: the offline field app (payment recorded with no connection, sent when back online),
 * arrears follow-up, early settlement, an MTN MoMo request (mock mode), messages, staff performance and the
 * operations settings. Requires the dev servers with MOMO_MODE=mock and demo data.
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test('field app: a payment recorded offline is sent when the phone is back online', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'kofi@microcredit.local');
  await page.goto('/field');
  await expect(page.getByText(/Downloaded \d+ customers to collect from/)).toBeVisible();
  const first = page.locator('li').filter({ has: page.getByRole('button', { name: 'Payment' }) }).first();
  await expect(first).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await first.getByRole('button', { name: 'Payment' }).click();
  await page.getByRole('dialog').getByLabel('Amount (GH₵)').fill('5');
  await page.getByRole('dialog').getByRole('button', { name: 'Save on this phone' }).click();
  await expect(page.getByText('Waiting', { exact: true })).toBeVisible();
  await shot(page, 'o1-field-offline');
  await context.setOffline(false);
  await expect(page.getByText(/sent to the office/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^RC\d{8}$/).first()).toBeVisible();
  await shot(page, 'o2-field-synced');
});

test('arrears follow-up: a promise to pay is logged from the queue', async ({ page }) => {
  await login(page, 'manager.accra@microcredit.local');
  await page.getByRole('link', { name: 'Follow-up' }).click();
  await page.getByRole('tab', { name: 'All in arrears' }).or(page.getByRole('button', { name: 'All in arrears' })).first().click();
  const row = page.getByRole('button', { name: 'Log' }).first();
  await expect(row).toBeVisible();
  await row.click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('What happened').selectOption('PROMISE');
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await dlg.getByLabel('Promised date *').fill(tomorrow);
  await dlg.getByLabel('Promised amount (GH₵) *').fill('50');
  await dlg.getByLabel('Notes').fill('Will pay after market day');
  await shot(page, 'o3-followup-log');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Follow-up logged')).toBeVisible();
  await shot(page, 'o4-followup');
});

test('loan page: MoMo request (mock), early settlement quote, messages and performance', async ({ page }) => {
  await login(page, 'manager.accra@microcredit.local');
  await page.goto('/loans?status=ACTIVE');
  await page.getByText(/^LN\d{7}$/).first().click();
  await page.getByRole('button', { name: 'MoMo request' }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('MTN mobile money number').fill('0244000111');
  await dlg.getByLabel('Amount (GH₵)').fill('10');
  await dlg.getByRole('button', { name: 'Send request' }).click();
  await dlg.getByRole('button', { name: 'Check status' }).click();
  await expect(dlg.getByText('Received — the repayment has been posted.')).toBeVisible();
  await shot(page, 'o5-momo');
  await dlg.getByRole('button', { name: 'Close', exact: true }).last().click();

  await page.getByRole('button', { name: 'Settle early' }).click();
  dlg = page.getByRole('dialog');
  await expect(dlg.getByText('To settle today')).toBeVisible();
  await shot(page, 'o6-settle-quote');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('tab', { name: 'Follow-up' }).or(page.getByRole('button', { name: 'Follow-up', exact: true })).last().click();
  await expect(page.getByText('Messages to the customer')).toBeVisible();

  await page.goto('/messages');
  await expect(page.getByText(/received GHS 10\.00/).first()).toBeVisible();
  await shot(page, 'o7-messages');
  await page.goto('/performance');
  await expect(page.getByRole('columnheader', { name: 'PAR>30' })).toBeVisible();
  await shot(page, 'o8-performance');
});

test('administrator sees the operations settings', async ({ page }) => {
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.goto('/admin/operations');
  await expect(page.getByText('Repayment receipt')).toBeVisible();
  await expect(page.getByText('MTN MoMo: mock')).toBeVisible();
  await shot(page, 'o9-ops-settings');
});
