/** Customer page → Statement: all the customer's accounts for a period, with PDF and Excel. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;

test('a customer\'s account statement opens from their page and prints', async ({ page, request }) => {
  const login = await (await request.post('/api/v1/auth/login', { data: { email: 'admin@microcredit.local', password: 'Admin@12345' } })).json();
  const headers = { Authorization: `Bearer ${login.data.token}` };
  // A customer with a loan (so there is more than one account).
  const loan = (await (await request.get('/api/v1/loans?status=ACTIVE&pageSize=1', { headers })).json()).data[0];
  const customerId = loan.customerId ?? loan.customer.id;

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto(`/customers/${customerId}`);
  await page.getByRole('button', { name: 'Account statement' }).click();
  await page.waitForURL(/\/reports\/customer-statement\?customerId=/);
  await expect(page.getByRole('heading', { name: /^Account statement — / })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Closing balance' }).first()).toBeVisible();
  await expect(page.getByText(/^Loan LN\d+ owed:/).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cs1-statement.png`, fullPage: true });
  await page.getByRole('button', { name: 'PDF' }).click();
  await expect(page.getByRole('region', { name: /^Account statement/ }).getByTestId('document-frame').or(page.getByTestId('document-pages'))).toBeVisible({ timeout: 15_000 });
  if (SHOTS) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/cs2-statement-pdf.png` });
  }
});
