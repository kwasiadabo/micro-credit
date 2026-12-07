/**
 * Payments made in the previous system show on the loan's Repayments tab: each one imported from the old
 * payment history, plus a "not itemised" line for the rest, and a wrong one can be reversed there.
 * Imports its own customer and loan (unique references), so it can run again. Requires the dev servers and demo data.
 */
import { expect, test } from '@playwright/test';

const stamp = Date.now().toString().slice(-7);
const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 86_400_000));

test('previous-system payments are listed with the repayments and a wrong one is reversed', async ({ page, request }) => {
  const login = await (await request.post('/api/v1/auth/login', { data: { email: 'admin@microcredit.local', password: 'Admin@12345' } })).json();
  const headers = { Authorization: `Bearer ${login.data.token}` };
  const branch = (await (await request.get('/api/v1/branches', { headers })).json()).data[0];
  const upload = async (kind, csv) => {
    const r = await request.post(`/api/v1/migration/${kind}?mode=import`, { headers, multipart: { file: { name: `${kind}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) } } });
    const body = await r.json();
    expect(body.data?.committed, JSON.stringify(body)).toBe(true);
  };
  const cust = `PP-${stamp}`;
  const loanRef = `PPL-${stamp}`;
  await upload('customers', `Old customer ID,First name,Last name,Phone,Branch code\n${cust},Prior,Payer${stamp},024${stamp},${branch.code}`);
  await upload('loans', `Old loan number,Old customer ID,Product code,Amount disbursed,Disbursement date,Repayment frequency,Number of instalments,Amount repaid so far\n${loanRef},${cust},MKT-W,1000,${daysAgo(70)},WEEKLY,12,300`);
  await upload('payments', `Old loan number,Payment date,Amount paid,Old receipt number,Method\n${loanRef},${daysAgo(63)},100,OLD-R1-${stamp},CASH\n${loanRef},${daysAgo(56)},100,OLD-R2-${stamp},CASH`);
  const loan = (await (await request.get(`/api/v1/loans?q=${loanRef}`, { headers })).json()).data.find((l) => l.externalRef === loanRef)
    ?? (await (await request.get(`/api/v1/loans?q=Payer${stamp}`, { headers })).json()).data[0];
  expect(loan).toBeTruthy();

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();

  await page.goto(`/loans/${loan.id}`);
  await page.getByRole('button', { name: /^Repayments/ }).click();
  await expect(page.getByText(/Repaid in the previous system before the import/)).toBeVisible();
  await expect(page.getByText(`OLD-R1-${stamp}`).first()).toBeVisible();
  await expect(page.getByText(`OLD-R2-${stamp}`).first()).toBeVisible();
  await expect(page.getByText('Not itemised').first()).toBeVisible();

  const row = page.getByRole('row').filter({ hasText: `OLD-R2-${stamp}` });
  await row.getByRole('button', { name: 'Reverse' }).click();
  await expect(page.getByRole('dialog').getByText(/comes off what was repaid before the import/)).toBeVisible();
  await page.getByRole('dialog').getByLabel(/Reason/).fill('Paid by another customer in the old system');
  await page.getByRole('dialog').getByRole('button', { name: 'Reverse payment' }).click();
  await expect(page.getByText('Payment reversed')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: `OLD-R2-${stamp}` }).getByText('Reversed')).toBeVisible();
  const after = (await (await request.get(`/api/v1/loans/${loan.id}`, { headers })).json()).data;
  expect(after.totalPaid).toBe(20_000);
});
