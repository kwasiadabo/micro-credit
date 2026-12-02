/**
 * Data import end to end: the administrator checks and imports customers, savings balances and loans in
 * progress from CSV files. Unique references each run, so it can be repeated on the same demo data.
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-6);
const iso = (d) => d.toISOString().slice(0, 10);
const disbursed = iso(new Date(Date.now() - 49 * 86_400_000)); // seven weeks ago

async function login(page) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

async function importFile(page, title, name, text, expectRows) {
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: title }) });
  await card.getByLabel(`${title} file`).setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
  await card.getByRole('button', { name: 'Check' }).click();
  await expect(card.getByText(new RegExp(`All ${expectRows} rows are fine`))).toBeVisible();
  await card.getByRole('button', { name: `Import ${expectRows} rows` }).click();
  await expect(card.getByText(`Imported ${expectRows} rows.`)).toBeVisible();
}

test('administrator brings customers, savings and loans over from the old system', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'Data import' }).click();
  await expect(page.getByRole('heading', { name: 'Bring data over from the old system' })).toBeVisible();

  // A file with a problem is refused with the row and the reason.
  const custCard = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Customers' }) });
  await custCard.getByLabel('Customers file').setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from(`Old customer ID,First name,Last name,Phone,Branch code\nX${stamp},Bad,Branch,0244999999,NOWHERE\n`) });
  await custCard.getByRole('button', { name: 'Check' }).click();
  await expect(custCard.getByText('Unknown branch code "NOWHERE"')).toBeVisible();
  await expect(custCard.getByRole('button', { name: /^Import/ })).toBeDisabled();
  await shot(page, 'i1-errors');

  await importFile(page, 'Customers', 'customers.csv', `Old customer ID,First name,Last name,Phone,Branch code,KYC verified\nA${stamp},Adwoa,Import${stamp},0245${stamp},ACC,YES\nB${stamp},Yaw,Import${stamp},0246${stamp},ACC,NO\n`, 2);
  await importFile(page, 'Savings balances', 'savings.csv', `Old customer ID,Savings balance\nA${stamp},800\nB${stamp},150.50\n`, 2);
  await importFile(page, 'Loans in progress', 'loans.csv', `Old loan number,Old customer ID,Product code,Amount disbursed,Disbursement date,Repayment frequency,Number of instalments,Amount repaid so far,Balance still owed,Cash collateral held\nOL${stamp},A${stamp},MKT-W,1500,${disbursed},WEEKLY,12,450,,150\nOM${stamp},B${stamp},MKT-W,800,${disbursed},WEEKLY,8,,500,\n`, 2);
  await shot(page, 'i2-imported');

  await page.goto(`/customers?q=Import${stamp}`);
  await page.getByText(`Adwoa Import${stamp}`).first().click();
  await expect(page.getByText(/GH₵150\.00 held as collateral/).first()).toBeVisible();
  await page.getByText(/^LN\d{7}$/).first().click();
  await expect(page.getByRole('heading', { name: /LN\d{7}/ })).toBeVisible();
  await expect(page.getByText(/Balance brought forward|Days past due|past due/).first()).toBeVisible();
  await shot(page, 'i3-loan');
  await page.goto('/accounting');
  await expect(page.getByText(/difference GH₵/)).toHaveCount(0); // the ledger still agrees
});
