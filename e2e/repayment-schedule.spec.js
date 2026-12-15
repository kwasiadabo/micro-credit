/** Repayment schedule for the customer: opens from any loan (proposed until paid out) with Print and Download. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

// No Save box in the test browser: Download falls back to an ordinary download.
test.beforeEach(({ page }) => page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })));

async function signIn(page) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

for (const status of ['PENDING', 'ACTIVE']) {
  test(`a ${status.toLowerCase()} loan's schedule can be printed or downloaded`, async ({ page, request }) => {
    const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
    const loans = (await (await request.get(`/api/v1/loans?status=${status}`, { headers: { Authorization: `Bearer ${t}` } })).json()).data;
    const loan = (loans.rows ?? loans)[0];
    test.skip(!loan, `no ${status.toLowerCase()} loan in the demo data`);
    await signIn(page);
    await page.goto(`/loans/${loan.id}`);
    await page.getByRole('button', { name: 'Repayment schedule' }).click();
    await expect(page.getByRole('button', { name: 'Download' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print' })).toBeEnabled({ timeout: 15000 });
    await page.waitForTimeout(800);
    await shot(page, `rs-${status.toLowerCase()}`);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download' }).click();
    expect((await download).suggestedFilename()).toMatch(/^schedule-.+\.pdf$/);
  });
}
