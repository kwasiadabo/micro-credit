/**
 * Amounts typed the way people write them ("1 200", "GH₵ 85.50", "1,200") are accepted on the voucher form, and
 * the form says what is still missing instead of just greying out the button.
 */
import { expect, test } from '@playwright/test';

test('the payment voucher takes amounts as typed and says what is missing', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/accounting/new/payment');

  const missing = page.getByTestId('missing');
  await expect(missing).toContainText('choose the account it was paid from');
  await expect(missing).toContainText('fill in Details');
  await page.getByLabel('Paid from *').selectOption({ label: '1010-ACC Cash on hand – Accra Central' });
  await page.getByLabel('Details *').fill('Electricity, typed amounts check');
  await page.getByLabel('Amount, line 1').fill('85');
  await expect(missing).toContainText('line 1: choose the account');
  await page.getByLabel('Account, line 1').selectOption({ label: '5030 Utilities' });

  const button = page.getByRole('button', { name: /^(Post|Save for approval) · / });
  for (const [typed, shown] of [['1 200', '1,200.00'], ['GH₵120', '120.00'], ['1,200', '1,200.00'], ['120.', '120.00']]) {
    await page.getByLabel('Amount, line 1').fill(typed);
    await expect(button, typed).toBeEnabled();
    await expect(button).toContainText(shown);
  }
  await page.getByLabel('Amount, line 1').fill('12a');
  await expect(button).toBeDisabled();
  await expect(missing).toContainText('"12a" is not an amount');

  await page.getByLabel('Amount, line 1').fill('GH₵ 85.50');
  await button.click();
  await expect(page.getByText(/JV\d{7} posted/)).toBeVisible();
  await expect(page.getByText('GH₵85.50').first()).toBeVisible();
});
