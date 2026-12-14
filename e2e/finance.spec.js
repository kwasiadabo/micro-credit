/**
 * Finance (phase 2) end to end: a supplier bill and payment, a fixed asset with depreciation, a payroll month
 * approved by a second person, a budget, the tax settings, a Bank of Ghana return and the export page.
 * Runs after accounting.spec.js (books open, demo accountant exists). Safe to re-run on the same data.
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const ACCOUNTANT = { email: 'accountant@microcredit.local', password: 'Ledger-Pass-2026' };
const stamp = Date.now().toString().slice(-6);
const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(new Date()).slice(0, 7);

async function login(page, email, password) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test('a supplier bill is entered and paid', async ({ page }) => {
  await login(page, ACCOUNTANT.email, ACCOUNTANT.password);
  await page.goto('/finance/bills/new');
  await page.getByRole('button', { name: 'New supplier' }).click();
  await page.getByRole('dialog').getByLabel('Name *').fill(`Stationers ${stamp}`);
  await page.getByRole('dialog').getByLabel('Withholding tax').selectOption('GOODS');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Supplier saved')).toBeVisible();
  await page.getByLabel('Supplier *').selectOption({ label: `Stationers ${stamp}` });
  await page.getByLabel('Invoice number').fill(`INV-${stamp}`);
  await page.getByLabel('Account, line 1').selectOption({ label: '5050 Stationery and printing' });
  await page.getByLabel('Amount, line 1').fill('400');
  await page.getByLabel('VAT 15%').check();
  await page.getByLabel('NHIL 2.5%').check();
  await page.getByLabel('GETFund levy 2.5%').check();
  await expect(page.getByRole('button', { name: /Save · GH₵480\.00/ })).toBeVisible();
  await shot(page, 'f1-new-bill');
  await page.getByRole('button', { name: /Save · GH₵480\.00/ }).click();
  await expect(page.getByText(/BL\d{7} posted/)).toBeVisible();
  await expect(page.getByText('Unpaid', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Pay from *').selectOption({ label: '1100-1 Bank – GCB Bank 1011130045678' });
  await dlg.getByRole('button', { name: 'All' }).first().click();
  await shot(page, 'f2-pay-supplier');
  await dlg.getByRole('button', { name: /^Pay GH₵/ }).click();
  await expect(page.getByText(/SP\d{7}: paid/)).toBeVisible();
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
});

test('a fixed asset is bought and depreciated', async ({ page }) => {
  await login(page, ACCOUNTANT.email, ACCOUNTANT.password);
  await page.goto('/finance/assets');
  await page.getByRole('button', { name: 'Add asset' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Description *').fill(`HP laptop ${stamp}`);
  await dlg.getByLabel('Category').selectOption('COMPUTER');
  await dlg.getByLabel('Cost (GH₵) *').fill('3600');
  await dlg.getByLabel('Paid from *').selectOption({ label: '1100-1 Bank – GCB Bank 1011130045678' });
  await dlg.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByText(/FA\d{6} added to the register/)).toBeVisible();
  // The new asset has its first month due.
  await page.getByRole('button', { name: /Charge depreciation GH₵/ }).click();
  await expect(page.getByText(/Depreciation of GH₵[\d,.]+ charged/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Depreciation up to date' })).toBeVisible();
  await shot(page, 'f3-assets');
});

test('payroll is prepared, approved by a second person and paid', async ({ page }) => {
  await login(page, ACCOUNTANT.email, ACCOUNTANT.password);
  await page.goto('/finance/payroll?tab=employees');
  await page.getByRole('button', { name: 'Employee', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('First name *').fill('Yaw');
  await dlg.getByLabel('Last name *').fill(`Mensah${stamp}`);
  await dlg.getByLabel('Basic salary (GH₵ a month) *').fill('2500');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Employee saved')).toBeVisible();

  await page.goto('/finance/payroll');
  await expect(page.getByRole('button', { name: 'Prepare payroll' })).toBeVisible(); // page loaded
  const existing = page.getByRole('row', { name: new RegExp(month) });
  if (await existing.count()) await existing.first().click();
  else {
    await page.getByRole('button', { name: 'Prepare payroll' }).click();
    await expect(page.getByText(/Payroll for \d{4}-\d{2} prepared/)).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: new RegExp(`Payroll ${month}`) })).toBeVisible();
  await shot(page, 'f4-payroll');
  const url = page.url();

  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.goto(url);
  const approve = page.getByRole('button', { name: 'Approve' });
  if (await approve.isVisible()) {
    await approve.click();
    await expect(page.getByText('Payroll approved and booked')).toBeVisible();
  }
  const pay = page.getByRole('button', { name: 'Record salaries paid' });
  if (await pay.isVisible()) {
    await pay.click();
    await page.getByRole('dialog').getByLabel('Paid from *').selectOption({ label: '1100-1 Bank – GCB Bank 1011130045678' });
    await page.getByRole('dialog').getByRole('button', { name: 'Record payment' }).click();
    await expect(page.getByText('Net salaries recorded as paid')).toBeVisible();
  }
  await page.getByRole('link', { name: 'PAYE schedule' }).click();
  await expect(page.getByText(/PAYE schedule — \d{4}-\d{2}/)).toBeVisible();
  await shot(page, 'f5-paye');
});

test('budget, tax settings, Bank of Ghana return and export pages', async ({ page }) => {
  await login(page, ACCOUNTANT.email, ACCOUNTANT.password);
  await page.goto('/finance/budgets/new');
  await page.getByLabel('Name').fill(`Budget ${stamp}`);
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel('Account, row 1').selectOption({ label: '5030 Utilities' });
  await page.getByLabel('Month 1, row 1').fill('150');
  await page.getByRole('button', { name: '=' }).click();
  await expect(page.getByRole('cell', { name: 'GH₵1,800.00' })).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Budget saved')).toBeVisible();
  await page.getByRole('tab', { name: 'Budget vs actual' }).or(page.getByRole('button', { name: 'Budget vs actual' })).first().click();
  await expect(page.getByText(/Net result to date/)).toBeVisible();
  await shot(page, 'f6-budget');

  await page.goto('/finance/settings');
  await expect(page.getByText('PAYE monthly bands (resident individuals)')).toBeVisible();
  await shot(page, 'f7-settings');
  await page.goto('/finance/bog-profile');
  const card = (title) => page.locator('section', { has: page.getByRole('heading', { name: title }) });
  await expect(card('The company').getByText('Company name')).toBeVisible();
  await expect(card('The company').locator('dd').first()).not.toHaveText('Missing');
  for (const [title, who] of [['Key management staff', `Boss ${stamp}`], ['Advisory committee', `Chair ${stamp}`]]) {
    await card(title).getByRole('button', { name: 'Add' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Full name').fill(who);
    await dialog.getByLabel('Educational qualification').fill('BSc Accounting');
    await dialog.getByLabel('Appointment date').fill('2024-02-01');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(card(title).getByRole('row').filter({ hasText: who })).toContainText('BSc Accounting');
  }
  await shot(page, 'f7b-bog-profile');
  page.on('dialog', (d) => d.accept());
  for (const who of [`Boss ${stamp}`, `Chair ${stamp}`]) {
    await page.getByRole('button', { name: `Remove ${who}` }).click();
    await expect(page.getByRole('row').filter({ hasText: who })).toHaveCount(0);
  }
  await page.goto('/reports/bog-prudential');
  await expect(page.getByText('Capital adequacy ratio')).toBeVisible();
  await shot(page, 'f8-prudential');
  await page.goto('/finance/export');
  await expect(page.getByRole('button', { name: 'Download' })).toBeVisible();
  await page.goto('/accounting');
  await expect(page.getByText(/difference GH₵/)).toHaveCount(0); // control check still agrees
});
