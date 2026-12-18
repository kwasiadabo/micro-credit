/**
 * Software vendor workflow: ask for a yearly invoice (12 months for 10), see it on the page with its invoice, open
 * Record payment (MoMo ID and the vendor's receipt number, confirmed by Variable-X afterwards), the report link,
 * then withdraw the invoice again so the data is left as it was.
 */
import { expect, test } from '@playwright/test';

test('the software vendor page: yearly invoice, paying with the vendor receipt number, the report', async ({ page, request }) => {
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

    // Paying needs the MoMo ID and the receipt number Variable-X issued.
    await page.getByRole('button', { name: 'Record payment' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/receipt number \*/)).toBeVisible();
    await expect(dialog.getByText(/counts as paid once .* confirms the receipt number/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    if (made) await request.post(`/api/v1/vendor/bills/${made.id}/cancel`, auth);
  }
});
