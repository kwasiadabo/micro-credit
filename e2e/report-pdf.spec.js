/**
 * Reports open as PDFs inside the page, covering no control; downloads ask where to save
 * (a stand-in Save box records what would have been saved).
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__saved = [];
    window.showSaveFilePicker = async ({ suggestedName }) => ({
      createWritable: async () => {
        let size = 0;
        return { write: async (b) => { size += b.size; }, close: async () => { window.__saved.push({ name: suggestedName, size }); } };
      },
    });
  });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
});

/** The control is on screen and nothing is drawn over its middle. */
async function uncovered(locator) {
  await expect(locator).toBeVisible();
  await locator.scrollIntoViewIfNeeded();
  expect(await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el === top || el.contains(top);
  })).toBe(true);
}

const shown = (panel) => panel.getByTestId('document-frame').or(panel.getByTestId('document-pages').getByRole('img').first());
const saved = (page) => page.evaluate(() => window.__saved);

test('a report opens as a PDF in the page and follows the filters', async ({ page }) => {
  await page.goto('/reports/portfolio');
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  const panel = page.getByRole('region', { name: /portfolio/i });
  await expect(shown(panel)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('table')).toHaveCount(0); // in place of the table
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rp1-in-page.png` });

  // Nothing covers the filters, the buttons, the menu or the panel's own buttons.
  for (const control of [
    page.getByRole('button', { name: 'Run report' }),
    page.getByRole('button', { name: 'Table' }),
    page.getByRole('button', { name: 'Excel' }),
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Reports', exact: true }),
    panel.getByRole('button', { name: 'Download' }),
    panel.getByRole('button', { name: 'Print' }),
    panel.getByRole('button', { name: 'Close PDF' }),
  ]) await uncovered(control);
  // The frame ends above the Ask Sikaba button when the panel is at the top.
  const frame = panel.getByTestId('document-frame');
  if (await frame.count()) {
    await panel.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const f = await frame.boundingBox();
    const ask = await page.getByRole('button', { name: 'Ask Sikaba' }).boundingBox();
    expect(f.y + f.height).toBeLessThanOrEqual(ask.y);
  }

  // Run again with other filters: the PDF follows, still in the page.
  await page.getByLabel('Branch').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Run report' }).click();
  await expect(page).toHaveURL(/branchId=/);
  await expect(shown(panel)).toBeVisible();

  // Download asks where to save.
  await panel.getByRole('button', { name: 'Download' }).click();
  await expect.poll(() => saved(page)).toEqual([expect.objectContaining({ name: expect.stringMatching(/\.pdf$/) })]);
  await page.getByRole('button', { name: 'Excel' }).click();
  await expect.poll(async () => (await saved(page)).at(-1)?.name).toMatch(/\.xlsx$/);
  expect((await saved(page)).every((s) => s.size > 1000)).toBe(true);

  // Back to the table.
  await page.getByRole('button', { name: 'Table' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('table')).toBeVisible();
});

test('a report from a screen opens at the top of its page, and closes on leaving', async ({ page }) => {
  await page.goto('/arrears');
  await expect(page.getByText('Loans in arrears')).toBeVisible();
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Arrears list' }); // titled from the PDF itself
  await expect(shown(panel)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0); // not a window over the page
  for (const control of [page.getByRole('button', { name: 'PDF', exact: true }), page.getByRole('button', { name: 'Excel' }), panel.getByRole('button', { name: 'Close PDF' })]) await uncovered(control);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rp2-arrears.png` });
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(page.getByRole('region', { name: /arrears/i })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByText('Loans in arrears')).toBeVisible();
  await expect(page.getByRole('region', { name: /arrears/i })).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('the PDF shows as page pictures in the page', async ({ page }) => {
    await page.goto('/reports/portfolio');
    await page.getByRole('button', { name: 'PDF', exact: true }).click();
    const panel = page.getByRole('region', { name: /portfolio/i });
    await expect(panel.getByTestId('document-pages').getByRole('img').first()).toBeVisible({ timeout: 15_000 });
    await uncovered(panel.getByRole('button', { name: 'Close PDF' }));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/rp3-phone.png` });
  });
});
