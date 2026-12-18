/**
 * Software vendor workflow: ask for a yearly invoice (12 months for 10), see it on the page with its invoice, open
 * Pay (the bill with Paystack's charge, then on to Paystack's checkout; not followed here), the report link,
 * then withdraw the invoice again so the data is left as it was.
 */
import { expect, test } from '@playwright/test';

test('the software vendor page: yearly invoice, paying through Paystack, the report', async ({ page, request }) => {
  const token = (await (await request.post('/api/v1/auth/login', { data: { email: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const asked = await request.post('/api/v1/vendor/year', auth);
  const made = asked.status() === 201 ? (await asked.json()).data : null; // 409: one is already waiting
  try {
    await page.goto('/');
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto('/');
    await page.getByLabel('Username').fill('admin@microcredit.local');
    await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();

    await page.goto('/admin/vendor');
    await expect(page.getByText('Yearly plan', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/VX-Y\d{6}/).first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Plan' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Report: paid, owing and prepaid' })).toBeVisible();

    // Paying: the bill and Paystack's charge, then on to Paystack (or a note when Paystack isn't set up on this server).
    await page.getByRole('button', { name: 'Pay', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/Paystack charge|not set up on this server/).first()).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continue to Paystack' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    if (made) await request.post(`/api/v1/vendor/bills/${made.id}/cancel`, auth);
  }
});
