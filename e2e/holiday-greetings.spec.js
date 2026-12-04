/** Holiday greetings: a holiday gets its own message; settings show the default wording and the next greeting. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

test('an administrator sets holiday greetings', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();

  await page.getByRole('link', { name: 'Calendar & holidays' }).first().click();
  const christmas = page.getByRole('row', { name: /Christmas/ });
  await expect(christmas).toBeVisible();
  await christmas.getByRole('button', { name: /Greeting for Christmas/ }).click();
  const dlg = page.getByRole('dialog', { name: /Greeting for Christmas/ });
  await dlg.getByLabel('Own message (optional)').fill('Merry Christmas, {name}! Thank you for a wonderful year. {company}');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Greeting saved')).toBeVisible();
  await expect(christmas.getByText('Own message')).toBeVisible();
  await shot(page, 'h1-calendar-greeting');

  await page.getByRole('link', { name: 'Operations settings' }).click();
  await expect(page.getByRole('heading', { name: 'Holiday greetings' })).toBeVisible();
  await expect(page.getByLabel(/^Greeting \(holidays without their own message\)/)).toHaveValue(/\{holiday\}/);
  await expect(page.getByText(/^(Next|Today):/)).toBeVisible();
  await shot(page, 'h2-ops-greetings');

  // Put Christmas back to the default wording.
  await page.getByRole('link', { name: 'Calendar & holidays' }).first().click();
  await christmas.getByRole('button', { name: /Greeting for Christmas/ }).click();
  await dlg.getByLabel('Own message (optional)').fill('');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(christmas.getByText('Default')).toBeVisible();
});
