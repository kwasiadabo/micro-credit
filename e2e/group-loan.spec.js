/**
 * Group lending end to end: an officer forms a group and applies for a group loan, the branch manager
 * approves it, the cashier disburses to every member and records one payment from the group.
 * Requires the dev servers and demo data (see loan-flow.spec.js).
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-6);
const groupName = `Unity Traders ${stamp}`;
const members = ['Ama', 'Akua', 'Efua'].map((first, i) => ({ first, last: `G${stamp}${'abc'[i]}` }));
const fullName = (m) => `${m.first} ${m.last}`;
let groupLoanUrl;

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test('officer forms a group, adds members and applies for a group loan', async ({ page, request }) => {
  // Three fresh customers for the officer (registered through the API to keep the test short).
  const auth = await request.post('/api/v1/auth/login', { data: { email: 'kofi@microcredit.local', password: 'Passw0rd!' } });
  const { token, user } = (await auth.json()).data;
  for (const [i, m] of members.entries()) {
    const r = await request.post('/api/v1/customers', {
      headers: { Authorization: `Bearer ${token}` },
      data: { branchId: user.branchId, firstName: m.first, lastName: m.last, gender: 'FEMALE', phone: `054${stamp}${i}`, occupation: 'Trader' },
    });
    expect(r.status(), await r.text()).toBe(201);
  }

  await login(page, 'kofi@microcredit.local');
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await page.getByRole('button', { name: 'New group' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Group name *').fill(groupName);
  await form.getByLabel('Meeting day').selectOption('TUESDAY');
  await form.getByLabel('Meeting place').fill('Makola market, shed 12');
  await form.getByRole('button', { name: 'Create group' }).click();
  await expect(page.getByRole('heading', { name: groupName })).toBeVisible();

  for (const [i, m] of members.entries()) {
    await page.getByRole('button', { name: 'Add member' }).first().click();
    const dlg = page.getByRole('dialog');
    await dlg.getByPlaceholder(/Type at least 2 letters/).fill(m.last);
    await dlg.getByRole('button', { name: new RegExp(fullName(m)) }).click();
    if (i === 0) await dlg.getByLabel('Role in the group').selectOption('LEADER');
    await dlg.getByRole('button', { name: 'Add member' }).click();
    await expect(page.getByRole('link', { name: fullName(m) })).toBeVisible();
  }
  await expect(page.getByLabel(`Role of ${fullName(members[0])}`).first()).toHaveValue('LEADER');
  await shot(page, 'g1-group');

  await page.getByRole('button', { name: 'Apply for group loan' }).click();
  await page.getByLabel('Credit product *').selectOption({ label: 'Market Women Weekly (MKT-W)' });
  await page.getByLabel('Number of instalments *').fill('8');
  for (const [i, m] of members.entries()) await page.getByLabel(`Amount for ${fullName(m)}`).fill(String(1000 - i * 200));
  await expect(page.getByText(/× 8 · repays/)).toHaveCount(3);
  await shot(page, 'g2-apply');
  await page.getByRole('button', { name: /Submit for approval/ }).click();
  await expect(page.getByText('Pending').first()).toBeVisible();
  await expect(page.getByText(`Group loan to ${groupName}`)).toBeVisible();
  groupLoanUrl = page.url();
  expect(groupLoanUrl).toMatch(/\/group-loans\/\d+$/);
});

test('manager approves the group loan from the approvals queue', async ({ page }) => {
  await login(page, 'manager.accra@microcredit.local');
  await page.getByRole('link', { name: 'Approvals & disbursement' }).click();
  await page.getByRole('button', { name: /^Group loans awaiting approval/ }).click();
  await page.getByText(groupName).first().click();
  await page.getByRole('button', { name: 'Approve all' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve all' }).click();
  await expect(page.getByText('Group loan approved for every member')).toBeVisible();
  await expect(page.getByText('Approved').first()).toBeVisible();
});

test('cashier disburses to every member and records one payment from the group', async ({ page }) => {
  await login(page, 'cashier.accra@microcredit.local');
  await page.goto(groupLoanUrl);
  await page.getByRole('button', { name: 'Disburse to members' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Disburse GH/ }).click();
  await expect(page.getByText(/Disbursed to 3 members/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record group payment' })).toBeVisible();

  await page.getByRole('button', { name: 'Record group payment' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel(/Amount received from the group/).fill('150');
  await expect(dlg.getByText(/Shared GH₵150\.00 of GH₵150\.00/)).toBeVisible();
  await shot(page, 'g3-group-payment');
  await dlg.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByText(/Group payment recorded\. Receipt GR\d{7}/)).toBeVisible();
  await expect(page.getByTestId('document-pages')).toHaveCount(0); // the receipt is not pushed on screen; it is under Receipts
  await page.getByRole('tab', { name: /Group payments/ }).or(page.getByRole('button', { name: /Group payments/ })).first().click();
  await expect(page.getByText(/^GR\d{7}$/).first()).toBeVisible();
  await shot(page, 'g4-group-loan');
});
