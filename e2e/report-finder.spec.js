/** Reports page: filter by group and find a report by name; both kept in the address. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;

test('reports can be filtered by group and found by name', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto('/reports');
  const groups = page.getByRole('group', { name: 'Report group' });
  await expect(groups.getByRole('button', { name: /^All \d+/ })).toHaveAttribute('aria-pressed', 'true');

  // One group.
  await groups.getByRole('button', { name: /^Savings \d+/ }).click();
  await expect(page.getByRole('link', { name: /Savings accounts/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Portfolio at risk/ })).toHaveCount(0);
  await expect(page).toHaveURL(/group=Savings/);

  // By name, across all groups: every word must appear in the name.
  await groups.getByRole('button', { name: /^All \d+/ }).click();
  await page.getByLabel('Find a report by name').fill('loan bal');
  await expect(page.getByRole('link', { name: /Customer loan balances/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Savings accounts/ })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rf1-search.png`, fullPage: true });

  // Kept when coming back from a report.
  await page.getByRole('link', { name: /Customer loan balances/ }).click();
  await expect(page.getByRole('heading', { name: 'Customer loan balances' })).toBeVisible();
  await page.getByRole('link', { name: 'Reports', exact: true }).first().click();
  await expect(page.getByLabel('Find a report by name')).toHaveValue('loan bal');
  await expect(page.getByRole('link', { name: /Customer loan balances/ })).toBeVisible();

  // Nothing found, then everything again.
  await page.getByLabel('Find a report by name').fill('zzz');
  await expect(page.getByText(/No report is called/)).toBeVisible();
  await page.getByRole('button', { name: 'Show all reports' }).click();
  await expect(page.getByLabel('Find a report by name')).toHaveValue('');
  await expect(page.getByRole('link', { name: /Portfolio at risk/ })).toBeVisible();
});

test('the search in a report filters customers as you type', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  for (const key of ['customer-balances', 'customer-loan-balances', 'portfolio']) {
    const who = /Kofi( Adjei)? Kukubor/;
    await page.goto(`/reports/${key}`);
    const rows = page.locator('tbody tr');
    await expect(rows.first()).toBeVisible();
    const before = await rows.count();
    await page.getByLabel('Search', { exact: true }).fill('kofi kukubor'); // no Run report
    await expect(page.getByText(who).first()).toBeVisible();
    await expect.poll(() => rows.count()).toBeLessThan(before);
    await expect(page).toHaveURL(/q=kofi/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/rf2-${key}.png`, fullPage: true });
    await page.getByLabel('Search', { exact: true }).fill('');
    await expect.poll(() => rows.count()).toBe(before);
  }
});
