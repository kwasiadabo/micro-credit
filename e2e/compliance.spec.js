/**
 * Risk, compliance and savings screens: two-step sign-in, the application's affordability box, the loan's
 * assessment / security / cost tabs, the customer's identity, credit bureau and collateral cards, the
 * compliance hub, savings & deposits, and the software vendor page. Requires the dev servers and demo data.
 */
import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-6);

/** RFC 6238 code for a base32 secret (as an authenticator app shows it). */
function totp(secret, offset = 0) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0; let value = 0; const out = [];
  for (const ch of secret.replace(/\s/g, '')) { value = (value << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = crypto.createHmac('sha1', Buffer.from(out)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
}

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
const home = (page) => expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
async function api(request, email, password = 'Passw0rd!') {
  const r = await request.post('/api/v1/auth/login', { data: { username: email, password } });
  const { token } = (await r.json()).data;
  return { headers: { Authorization: `Bearer ${token}` } };
}

test.describe.configure({ mode: 'serial' });

test('two-step sign-in: set up from the user menu, then asked for a code', async ({ page, request }) => {
  const admin = await api(request, 'admin@microcredit.local', 'Admin@12345');
  const email = `twostep${stamp}@microcredit.local`;
  const r = await request.post('/api/v1/users', { ...admin, data: { mustChangePassword: false, name: 'Tina Twostep', email, role: 'AUDITOR', password: 'Twostep-pass-2026' } });
  expect(r.status(), await r.text()).toBe(201);
  await login(page, email, 'Twostep-pass-2026');
  await home(page);
  await page.goto('/security');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByAltText('QR code to scan with the authenticator app')).toBeVisible();
  const secret = await page.locator('p.select-all').innerText();
  await shot(page, 'c1-twostep-setup');
  await page.getByLabel('Code from the authenticator app').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
  await expect(page.getByText('Keep these recovery codes somewhere safe')).toBeVisible();
  await shot(page, 'c2-recovery-codes');
  await page.getByRole('button', { name: 'I have saved them' }).click();
  await expect(page.getByText(/^On/).first()).toBeVisible();

  await login(page, email, 'Twostep-pass-2026');
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await shot(page, 'c3-code-step');
  await page.getByLabel('Code from the authenticator app').fill(totp(secret, 1));
  await page.getByRole('button', { name: 'Verify' }).click();
  await home(page);
});

let loanId;
let customerId;
test('loan application checks affordability; the loan shows score, security and cost', async ({ page, request }) => {
  const officer = await api(request, 'kofi@microcredit.local');
  const me = (await (await request.get('/api/v1/auth/me', officer)).json()).data;
  const c = await request.post('/api/v1/customers', { ...officer, data: { branchId: me.branchId, firstName: 'Comfort', lastName: `Risk${stamp}`, gender: 'FEMALE', phone: `054${stamp}1`, occupation: 'Baker', idType: 'GHANA_CARD', idNumber: `GHA-${stamp}123-4`, monthlyIncome: '2000', monthlyExpenses: '800', guarantors: [{ name: 'Yaw Guarantor', phone: `020${stamp}7` }] } });
  expect(c.status(), await c.text()).toBe(201);
  customerId = (await c.json()).data.id;

  await login(page, 'kofi@microcredit.local');
  await home(page);
  await page.goto(`/loans/new?customerId=${customerId}`);
  const product = page.getByLabel('Credit product *');
  const mkt = await product.locator('option').filter({ hasText: '(MKT-W)' }).getAttribute('value');
  await product.selectOption(mkt);
  await page.getByLabel('Principal (GH₵) *').fill('1200');
  await page.getByLabel('Number of instalments *').fill('12');
  const g = page.getByLabel(/^Guarantor/);
  await g.selectOption(await g.locator('option').filter({ hasText: 'Yaw Guarantor' }).getAttribute('value'));
  await expect(page.getByText(/Repayments would take/)).toBeVisible();
  await expect(page.getByText('APR (all costs)')).toBeVisible();
  await shot(page, 'c4-application');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await page.waitForURL(/\/loans\/\d+$/);
  loanId = page.url().split('/').pop();

  await page.getByRole('tab', { name: 'Assessment' }).or(page.getByRole('button', { name: 'Assessment', exact: true })).first().click();
  await expect(page.getByText('Credit score')).toBeVisible();
  await expect(page.getByText('Repayment history', { exact: true })).toBeVisible();
  await shot(page, 'c5-assessment');
  await page.getByRole('tab', { name: 'Security' }).or(page.getByRole('button', { name: 'Security', exact: true })).first().click();
  await expect(page.getByText('Cash collateral', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add item' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Description *').fill('Industrial oven, Butterfly brand');
  await dlg.getByLabel('Market value (GH₵) *').fill('3000');
  await dlg.getByLabel('Forced-sale value (GH₵)').fill('1800');
  await dlg.getByLabel('Kept at').fill('At the bakery (seen)');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Collateral COL\d{6} recorded/)).toBeVisible();
  await expect(page.getByText('Yaw Guarantor')).toBeVisible();
  await shot(page, 'c6-security');
  await page.getByRole('tab', { name: 'Cost & documents' }).or(page.getByRole('button', { name: 'Cost & documents', exact: true })).first().click();
  await expect(page.getByText('Annual percentage rate (APR)')).toBeVisible();
  await shot(page, 'c7-cost');
});

test('customer page: identity verification, credit bureau check', async ({ page }) => {
  await login(page, 'manager.accra@microcredit.local');
  await home(page);
  await page.goto(`/customers/${customerId}`);
  await expect(page.getByText('Identity & screening')).toBeVisible();
  await page.getByRole('button', { name: 'Verify ID' }).click();
  await page.getByRole('dialog').getByLabel('NIA reference').fill('NIA-778899');
  await page.getByRole('dialog').getByRole('button', { name: 'Record' }).click();
  await expect(page.getByText('Verification recorded')).toBeVisible();
  await page.getByRole('button', { name: 'Record check' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Bureau score').fill('710');
  await dlg.getByLabel('Their repayments a month (GH₵)').fill('150');
  await dlg.getByLabel(/written consent/).check();
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Credit check recorded')).toBeVisible();
  await expect(page.getByText(/score 710/)).toBeVisible();
  await shot(page, 'c8-customer');
});

test('compliance hub, savings and the software vendor page', async ({ page }) => {
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await home(page);
  await page.goto('/compliance');
  await expect(page.getByText('No possible matches waiting.').first()).toBeVisible();
  for (const [tab, text] of [['Cash transactions', /Threshold/], ['Credit bureau file', 'Monthly data for the credit bureaus'], ['Watchlists', 'Upload or replace a list'], ['Collateral', /loan\(s\) · .* held/], ['Settings', 'Two-step sign-in']]) {
    await page.getByRole('tab', { name: tab }).or(page.getByRole('button', { name: tab, exact: true })).first().click();
    await expect(page.getByText(text).first()).toBeVisible();
    await shot(page, `c9-compliance-${tab.split(' ')[0].toLowerCase()}`);
    if (tab === 'Collateral') {
      await page.getByRole('button', { name: 'Other security (items)' }).click();
      await expect(page.getByText('Industrial oven').first()).toBeVisible();
    }
  }

  await page.goto('/savings');
  await page.getByRole('tab', { name: 'Products' }).or(page.getByRole('button', { name: 'Products', exact: true })).first().click();
  await page.getByRole('button', { name: 'New product' }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Name', { exact: true }).fill(`Fixed Deposit Plus ${stamp}`);
  await expect(dlg.getByPlaceholder(`FDP${stamp}`.slice(0, 6), { exact: true })).toBeVisible(); // the code it will get
  await dlg.getByLabel('Kind').selectOption('FIXED_DEPOSIT');
  await dlg.getByLabel('Interest (% a year)').fill('18');
  await dlg.getByLabel('Smallest deposit (GH₵)').fill('500');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/^Product FDP\w* saved$/)).toBeVisible();
  await page.getByRole('tab', { name: 'Fixed deposits' }).or(page.getByRole('button', { name: 'Fixed deposits', exact: true })).first().click();
  await page.getByRole('button', { name: 'New fixed deposit' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder(/Type at least 2 letters/).fill(`Risk${stamp}`);
  await dlg.getByRole('button', { name: new RegExp(`Comfort Risk${stamp}`) }).click();
  await dlg.getByLabel('Product').selectOption({ label: `Fixed Deposit Plus ${stamp} — 18% a year` });
  await dlg.getByLabel('Term').selectOption('6');
  await dlg.getByLabel('Amount (GH₵)').fill('1000');
  await expect(dlg.getByText(/interest at maturity/)).toBeVisible();
  await shot(page, 'c10-new-deposit');
  await dlg.getByRole('button', { name: 'Open deposit' }).click();
  await expect(page.getByText(/Fixed deposit FD\d{7} opened/)).toBeVisible();
  await shot(page, 'c11-deposits');

  await page.goto('/admin/vendor');
  await expect(page.getByText('Pay by mobile money to')).toBeVisible();
  await shot(page, 'c12-vendor');
});
