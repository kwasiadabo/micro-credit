/** Field staff must share their location: a loan officer whose device gives none is held at "Turn on location". */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);

test('a loan officer cannot use the app until location is allowed', async ({ browser, request }) => {
  const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const branchId = (await (await request.get('/api/v1/branches', { headers: { Authorization: `Bearer ${t}` } })).json()).data[0].id;
  const email = `field${stamp}@microcredit.local`;
  const r = await request.post('/api/v1/users', { headers: { Authorization: `Bearer ${t}` }, data: { name: 'Fiifi Field', email, role: 'LOAN_OFFICER', branchId, password: 'Field-pass-2026!', mustChangePassword: false } });
  expect(r.status(), await r.text()).toBe(201);

  const signIn = async (page) => {
    await page.goto('/');
    await page.getByLabel('Username').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('Field-pass-2026!');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };

  // Location blocked for the site: held at the gate.
  const blocked = await browser.newContext({ permissions: [] });
  const p1 = await blocked.newPage();
  await signIn(p1);
  await expect(p1.getByRole('heading', { name: /Turn on location to continue|Finding your location/ })).toBeVisible();
  await expect(p1.getByRole('heading', { name: 'Turn on location to continue' })).toBeVisible({ timeout: 30_000 });
  await shot(p1, 'l1-location-required');
  await blocked.close();

  // Allowed (the suite's default context has a position): straight into the app.
  const allowed = await browser.newContext({ geolocation: { latitude: 5.603717, longitude: -0.186964, accuracy: 20 }, permissions: ['geolocation'] });
  const p2 = await allowed.newPage();
  await signIn(p2);
  await expect(p2.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  await allowed.close();
});
