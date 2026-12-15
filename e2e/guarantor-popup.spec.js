/**
 * New loan application: a product that needs a guarantor, for a customer with none on file, opens the guarantor
 * popup; the guarantor saved there is kept on the customer and chosen for the loan.
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const stamp = Date.now().toString().slice(-6);

test('a guarantor is added from the loan application and attached to the customer', async ({ page, request }) => {
  const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const H = { headers: { Authorization: `Bearer ${t}` } };
  const post = async (path, data) => {
    const r = await request.post(`/api/v1${path}`, { ...H, data });
    expect(r.status(), `${path}: ${await r.text()}`).toBeLessThan(300);
    return (await r.json()).data;
  };
  const branchId = (await (await request.get('/api/v1/branches', H)).json()).data[0].id;
  const product = await post('/products', { code: `GR${stamp}`, name: `Guarantor needed ${stamp}`, minPrincipal: '100', maxPrincipal: '50000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: true, charges: [] });
  const officer = (await (await request.get(`/api/v1/users?portfolio=true&active=true&branchId=${branchId}`, H)).json()).data.find((u) => u.canSignIn);
  const customer = await post('/customers', { branchId, officerId: officer.id, firstName: 'Yaa', lastName: `Guarantee${stamp}`, phone: `055${stamp}2` });

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(officer.email);
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await page.goto(`/loans/new?customerId=${customer.id}`);
  await page.getByLabel('Credit product *').selectOption(String(product.id));

  // No guarantor on file: the popup opens by itself.
  const dlg = page.getByRole('dialog', { name: /Add guarantor for Yaa/ });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('This product needs a guarantor')).toBeVisible();
  await dlg.getByLabel('Full name *').fill(`Kojo Surety${stamp}`);
  await dlg.getByLabel('Phone *').fill('0244111222');
  await dlg.getByLabel('Relationship').fill('brother');
  await shot(page, 'gp1-popup');
  await dlg.getByRole('button', { name: 'Save guarantor' }).click();
  await expect(page.getByText(`Guarantor Kojo Surety${stamp} added to Yaa Guarantee${stamp}`)).toBeVisible();
  await expect(dlg).toBeHidden();
  const select = page.getByLabel('Guarantor *');
  await expect(select.locator('option:checked')).toHaveText(`Kojo Surety${stamp} (0244111222) — brother`);

  await page.getByLabel(/Principal/).first().fill('1000');
  await shot(page, 'gp2-chosen');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText(/Loan LN\d+ submitted for approval/)).toBeVisible();

  // Kept on the customer's record.
  const c = (await (await request.get(`/api/v1/customers/${customer.id}`, H)).json()).data;
  expect(c.guarantors.map((g) => g.name)).toEqual([`Kojo Surety${stamp}`]);
  await request.put(`/api/v1/products/${product.id}`, { ...H, data: { active: false } });
});
