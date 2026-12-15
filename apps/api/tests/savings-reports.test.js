/** Savings reports: accounts over a period (opening, in, out, closing, collateral, idle days) and every entry. */
import { beforeAll, describe, expect, it } from 'vitest';
import { FEATURES } from '@mc/shared';
import { as, login } from './helpers.js';

const PASS = 'Savings-pass-2026';
let admin, cashier, officer, branchId, acct, custNo;
const today = () => new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'SAV', name: 'Savings Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  cashier = await mk('Sara Cashier', 's.cashier@test.local', 'CASHIER');
  officer = await mk('Sam Officer', 's.officer@test.local', 'LOAN_OFFICER');
  const c = await officer.post('/customers', { branchId, firstName: 'Adwoa', lastName: 'Saver', gender: 'FEMALE', phone: '0209876543', occupation: 'Seamstress' });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  custNo = c.body.data.customerNo;
  acct = (await cashier.post('/accounts', { customerId: c.body.data.id, type: 'SAVINGS' })).body.data;
  expect((await cashier.post(`/accounts/${acct.id}/deposit`, { amount: '100', method: 'CASH' })).status).toBe(201);
  expect((await cashier.post(`/accounts/${acct.id}/deposit`, { amount: '50', method: 'CASH' })).status).toBe(201);
  expect((await cashier.post(`/accounts/${acct.id}/withdraw`, { amount: '30', method: 'CASH' })).status).toBe(201);
});

describe('savings reports', () => {
  it('savings accounts: opening, money in and out, closing, available and last activity', async () => {
    const r = (await cashier.get(`/reports/savings-accounts?q=${encodeURIComponent('Adwoa Saver')}`)).body.data;
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ accountNo: acct.accountNo, opening: 0, moneyIn: 15_000, moneyOut: 3_000, closing: 12_000, collateral: 0, available: 12_000, lastActivity: today(), idle: 0, status: 'Active', officer: 'Sam Officer' });
    // A period before the account existed: nothing moved and the balance was nil.
    const before = (await cashier.get(`/reports/savings-accounts?q=${custNo}&from=2020-01-01&to=2020-01-31`)).body.data.rows[0];
    expect(before).toMatchObject({ opening: 0, moneyIn: 0, moneyOut: 0, closing: 0, lastActivity: null });
    if (FEATURES.susu) expect((await cashier.get(`/reports/savings-accounts?q=${custNo}&accountType=SUSU`)).body.data.rows).toHaveLength(0);
    // Officers see their own customers' accounts.
    expect((await officer.get(`/reports/savings-accounts?q=${custNo}`)).body.data.rows).toHaveLength(1);
  });

  it('savings deposits and withdrawals: every entry with the balance after it and who posted it', async () => {
    const r = (await cashier.get(`/reports/savings-transactions?q=${custNo}`)).body.data;
    expect(r.rows.map((x) => [x.entry, x.moneyIn, x.moneyOut, x.balance, x.by])).toEqual([
      ['Deposit', 10_000, 0, 10_000, 'Sara Cashier'],
      ['Deposit', 5_000, 0, 15_000, 'Sara Cashier'],
      ['Withdrawal', 0, 3_000, 12_000, 'Sara Cashier'],
    ]);
    expect(r.summary.find((s) => s.label === 'Deposits').value).toBe(15_000);
    expect(r.summary.find((s) => s.label === 'Withdrawals').value).toBe(3_000);
    for (const key of ['savings-accounts', 'savings-transactions']) for (const format of ['pdf', 'xlsx']) expect((await cashier.get(`/reports/${key}?format=${format}`)).status).toBe(200);
    // The search box on the customer reports.
    for (const key of ['customers', 'customer-balances']) {
      const rows = (await cashier.get(`/reports/${key}?q=${encodeURIComponent('saver adwoa')}`)).body.data.rows;
      expect(rows.map((x) => x.customerNo), key).toEqual([custNo]);
      expect((await cashier.get(`/reports/${key}?q=nobody-at-all`)).body.data.rows, key).toHaveLength(0);
    }
    const list = (await cashier.get('/reports')).body.data;
    expect(list.filter((x) => x.category === 'Savings').map((x) => x.key)).toEqual(expect.arrayContaining(['customer-balances', 'savings-accounts', 'savings-transactions']));
  });
});
