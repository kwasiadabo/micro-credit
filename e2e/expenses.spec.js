/**
 * Expenses end to end: a cashier records the branch's spending by category with a receipt and sees the accounting
 * effect before saving; a large one waits, and the branch manager approves it. Requires the dev servers and demo
 * data with the books open (see accounting.spec.js).
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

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
const tag = `E2E ${Date.now().toString(36)}`;

test('a cashier records fuel with a receipt and sees the accounting effect first', async ({ page }) => {
  await login(page, 'cashier.accra@microcredit.local');
  await page.getByRole('link', { name: 'Expenses' }).first().click();
  await expect(page.getByRole('heading', { name: 'Expenses' })).toBeVisible();
  await page.getByRole('button', { name: 'Record expense' }).click();

  await page.getByLabel('Category, line 1').selectOption({ label: 'Transport and travel' });
  await page.getByLabel('Amount, line 1').fill('85.50');
  await page.getByLabel('Details *').fill(`${tag} fuel for field visits`);
  await page.getByLabel('Paid to').fill('Goil Kaneshie');
  await page.getByLabel('Receipt file').setInputFiles({ name: 'fuel.png', mimeType: 'image/png', buffer: PNG });

  await expect(page.locator('li').filter({ hasText: /Transport and travel goes up by GH₵\s?85\.50/ })).toBeVisible();
  await expect(page.locator('li').filter({ hasText: /Cash on hand.*goes down by GH₵\s?85\.50/ })).toBeVisible();
  await shot(page, 'expense-new');

  await page.getByRole('button', { name: /^Record · / }).click();
  await expect(page.getByText('Expense recorded')).toBeVisible();
  await expect(page.getByText('Recorded', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'View receipt' })).toBeVisible();
  await shot(page, 'expense-detail');

  await page.getByRole('link', { name: 'Expenses' }).first().click();
  await page.getByPlaceholder('Paid to, details, ref.').fill(tag);
  await expect(page.getByText(`${tag} fuel for field visits`).first()).toBeVisible();
  await shot(page, 'expense-list');
});

test('a large expense waits, and the branch manager approves it', async ({ page }) => {
  await login(page, 'cashier.accra@microcredit.local');
  await page.goto('/expenses/new');
  await page.getByLabel('Category, line 1').selectOption({ label: 'Repairs and maintenance' });
  await page.getByLabel('Amount, line 1').fill('1500');
  await page.getByLabel('Details *').fill(`${tag} generator repair`);
  await expect(page.getByText(/none of this is in the books until someone else approves it/)).toBeVisible();
  await page.getByRole('button', { name: /^Save for approval · / }).click();
  await expect(page.getByText('Expense saved: waiting for approval')).toBeVisible();
  await expect(page.getByText('You recorded this, so someone else must approve it.')).toBeVisible();

  await login(page, 'manager.accra@microcredit.local');
  await page.goto('/expenses');
  await page.getByPlaceholder('Paid to, details, ref.').fill(`${tag} generator`);
  await page.getByText(`${tag} generator repair`).first().click();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved: now in the books')).toBeVisible();
  await expect(page.getByText('Recorded', { exact: true }).first()).toBeVisible();
  await shot(page, 'expense-approved');
});

test('the accountant sets up a category; a cashier can then use it', async ({ page }) => {
  const name = `Security ${tag}`;
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.goto('/expenses');
  await page.getByRole('button', { name: 'Categories' }).click();
  await expect(page.getByRole('heading', { name: 'Expense categories' })).toBeVisible();
  await page.getByRole('button', { name: 'New category' }).click();
  await page.getByLabel('Name *').fill(name);
  await page.getByLabel('What goes here').fill('Night watchmen and guards');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Category added')).toBeVisible();
  await expect(page.getByText(name).first()).toBeVisible();
  await shot(page, 'expense-categories');

  await login(page, 'cashier.accra@microcredit.local');
  await page.goto('/expenses/new');
  await page.getByLabel('Category, line 1').selectOption({ label: name });
  await expect(page.getByText('Night watchmen and guards')).toBeVisible();

  // Hidden again: no longer offered.
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.goto('/expenses/categories');
  await page.getByRole('row').filter({ hasText: name }).first().getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByText(`${name} is no longer offered`)).toBeVisible();
  await login(page, 'cashier.accra@microcredit.local');
  await page.goto('/expenses/new');
  await expect(page.getByLabel('Category, line 1').locator('option', { hasText: name })).toHaveCount(0);
});

test('expense reports: from the Expenses page to the register and the category breakdown', async ({ page }) => {
  await login(page, 'manager.accra@microcredit.local');
  await page.goto('/expenses');
  await page.getByRole('button', { name: 'Reports' }).click();
  await expect(page.getByRole('link', { name: /Expense register/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Expenses by category/ })).toBeVisible();
  await page.getByRole('link', { name: /Expense register/ }).click();
  await expect(page.getByText(`${tag} fuel for field visits`).first()).toBeVisible();
  await expect(page.getByText('Goil Kaneshie').first()).toBeVisible();
  await shot(page, 'expense-register');
  await page.goto('/reports/expenses-by-category');
  await expect(page.getByRole('cell', { name: 'Transport and travel' }).first()).toBeVisible();
  await expect(page.getByLabel('Category')).toBeVisible();
  await shot(page, 'expenses-by-category');
});
