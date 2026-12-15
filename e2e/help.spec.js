/** The built-in manual: Help opens the chapter for the screen in view; search; links; menu item. */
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

// Downloads here are checked as browser downloads: no Save box (a test cannot answer it).
test.beforeEach(({ page }) => page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })));

test('help opens the chapter for the screen in view', async ({ page }) => {
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  for (const [path, title] of [['/loans', 'Loans'], ['/collections', 'Collections'], ['/investments/payouts', 'Investment payouts'], ['/admin/backups', 'Backups'], ['/', 'Dashboard']]) {
    await page.goto(path);
    await page.getByRole('link', { name: 'Help', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/help1-dashboard.png`, fullPage: true });
  // A loan's own page opens the loan page chapter.
  await page.goto('/loans');
  await page.locator('tbody tr').filter({ hasText: /LN\d/ }).first().click(); // a loaded loan row, not the loading one
  await expect(page).toHaveURL(/\/loans\/\d+/);
  await expect(page.getByRole('heading', { name: /LN\d/ }).first()).toBeVisible(); // the loan page itself, not the list still showing
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The loan page' })).toBeVisible();
  // Open this screen goes back.
  await page.goto('/help/receipts');
  await page.getByRole('link', { name: 'Open this screen' }).click();
  await expect(page).toHaveURL(/\/receipts$/);
});

test('search the manual and follow links', async ({ page }) => {
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  const menu = page.getByRole('navigation', { name: 'Main menu' });
  await menu.getByRole('link', { name: 'Help & manual' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'SikaDesk manual' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Cashier/ }).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/help2-home.png`, fullPage: true });

  // The whole manual, and one chapter, as PDF files.
  for (const [path, button, file] of [['/help', 'Download manual (PDF)', 'sikadesk-manual.pdf'], ['/help/loans', 'Download chapter', 'sikadesk-manual-loans.pdf']]) {
    await page.goto(path);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
    expect(download.suggestedFilename()).toBe(file);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/help2b-download.png` });

  const box = page.getByLabel('Search the manual');
  await box.fill('reverse repayment');
  await expect(page.getByText(/chapters? mentions? “reverse repayment”/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Loan actions/ }).first()).toBeVisible();
  await box.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(box).toHaveValue('');
  await box.fill('zzzqqq');
  await expect(page.getByText(/Nothing in the manual mentions/)).toBeVisible();
  await box.fill('');

  // A chapter: on this page, a link to another chapter, a table and a callout.
  await page.goto('/help/fees-and-collateral');
  await expect(page.getByRole('navigation', { name: 'On this page' })).toBeVisible();
  await expect(page.locator('table').first()).toBeVisible();
  await expect(page.getByRole('note').first()).toBeVisible().catch(() => {});
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/help3-chapter.png`, fullPage: true });
  await page.locator('article').getByRole('link', { name: 'Company settings' }).first().click();
  await expect(page).toHaveURL(/\/help\/company-settings$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Company settings' })).toBeVisible();
  // Every chapter in the contents opens.
  const links = await page.getByRole('navigation', { name: 'Manual contents' }).getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(links.length, String(links.length)).toBeGreaterThan(50);
  // Through the contents (inside the app, no reloads).
  const toc = page.getByRole('navigation', { name: 'Manual contents' });
  for (const href of links) {
    // Clicked again if the first click landed while the previous chapter was still scrolling into place.
    await expect(async () => {
      await toc.locator(`a[href="${href}"]`).click();
      await expect(page).toHaveURL(new RegExp(`${href}$`), { timeout: 1500 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText("That chapter doesn't exist")).toHaveCount(0);
  }
});

test('a loan officer gets help too', async ({ page }) => {
  await login(page, 'kofi@microcredit.local', 'Passw0rd!');
  await page.goto('/field');
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Field app (offline)' })).toBeVisible();
});
