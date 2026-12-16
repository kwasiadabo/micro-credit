/**
 * Expenses: branch staff record their branch's spending by category; each is a payment voucher (Dr the expense,
 * Cr the cash it came from), with the voucher approval limit, branch scoping and a receipt.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, login } from './helpers.js';

const PASS = 'Expense-pass-2026';
let admin, accountant, cashierA, managerA, managerB, officerA;
let branchA, branchB, cashA, cashB, bankGl, fuel, rent, salaries, limitBefore;

const opts = async (who) => (await who.get('/expenses/options')).body.data;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchA = (await admin.post('/branches', { code: 'EXA', name: 'Expense A' })).body.data.id;
  branchB = (await admin.post('/branches', { code: 'EXB', name: 'Expense B' })).body.data.id;
  const mk = async (name, email, role, b) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, ...(b && { branchId: b }), password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  accountant = await mk('Efua Accountant', 'x.accountant@test.local', 'ACCOUNTANT', null);
  cashierA = await mk('Esi Cashier', 'x.cashier@test.local', 'CASHIER', branchA);
  managerA = await mk('Edem Manager', 'x.managera@test.local', 'BRANCH_MANAGER', branchA);
  managerB = await mk('Ebo Manager', 'x.managerb@test.local', 'BRANCH_MANAGER', branchB);
  officerA = await mk('Eli Officer', 'x.officer@test.local', 'LOAN_OFFICER', branchA);
  await opts(managerB); // makes branch B's cash account

  // Run on its own the books are not open yet (the accounting tests open them): open them with a little cash.
  const status = (await admin.get('/accounting/status')).body.data;
  if (!status.booksOpenedDate) {
    const preview = (await admin.get('/accounting/opening-balances')).body.data;
    const share = preview.enterable.find((a) => a.code === '3010');
    const cash = preview.enterable.find((a) => a.isCash);
    expect((await admin.post('/accounting/opening-balances', { lines: [{ accountId: cash.id, debit: '100' }, { accountId: share.id, credit: '100' }] })).status).toBe(201);
  }
  limitBefore = (await admin.get('/accounting/status')).body.data.voucherApprovalLimit;
  expect((await admin.put('/accounting/settings', { voucherApprovalLimit: '500' })).status).toBe(200);

  const accounts = (await accountant.get('/accounting/accounts')).body.data;
  cashA = accounts.find((a) => a.systemKey === 'CASH' && a.branchId === branchA);
  cashB = accounts.find((a) => a.systemKey === 'CASH' && a.branchId === branchB);
  bankGl = (await admin.post('/bank-accounts', { bankName: 'Expense Bank', accountName: 'Ops', accountNumber: '7700880099' })).body.data;
  fuel = accounts.find((a) => a.code === '5040');
  rent = accounts.find((a) => a.code === '5020');
  salaries = accounts.find((a) => a.code === '5010');
});

afterAll(async () => {
  await admin.put('/accounting/settings', { voucherApprovalLimit: (limitBefore / 100).toFixed(2) });
});

describe('who records what, and from where', () => {
  it('offers spending categories by name, and branch staff only their own branch\'s cash', async () => {
    const o = await opts(cashierA);
    const names = o.categories.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Rent', 'Transport and travel', 'Bank charges', 'Other expenses']));
    expect(names).not.toContain('Salaries and wages'); // paid through payroll
    expect(names).not.toContain('Depreciation'); // the app works it out
    expect(o.payFrom.map((a) => a.id)).toEqual([cashA.id]);
    expect(o.approvalLimit).toBe(500_00);
    expect((await opts(accountant)).payFrom.length).toBeGreaterThan(2); // company-wide: every cash, bank and MoMo account
    expect((await officerA.get('/expenses/options')).status).toBe(403);
  });

  it('refuses another branch\'s cash, a company bank account for branch staff, and non-expense categories', async () => {
    const body = (payFromId, categoryId) => ({ payFromId, narration: 'Fuel for motorbike', lines: [{ categoryId, amount: '50' }] });
    expect((await cashierA.post('/expenses', body(cashB.id, fuel.id))).status).toBe(400);
    await opts(accountant); // the company bank account's ledger account exists
    const bank = (await accountant.get('/accounting/accounts')).body.data.find((a) => a.bankAccountId === bankGl.id);
    expect(bank, 'ledger account for the company bank account').toBeTruthy();
    expect((await cashierA.post('/expenses', body(bank.id, fuel.id))).status).toBe(400);
    expect((await accountant.post('/expenses', body(bank.id, fuel.id))).status).toBe(201); // company-wide staff may (company level)
    expect((await cashierA.post('/expenses', body(cashA.id, salaries.id))).status).toBe(400);
    expect((await cashierA.post('/expenses', body(cashA.id, cashB.id))).status).toBe(400);
    expect((await officerA.post('/expenses', body(cashA.id, fuel.id))).status).toBe(403);
  });
});

describe('the accounting effect', () => {
  let small, big;

  it('a small expense posts at once: Dr the category, Cr the cash it came from', async () => {
    const r = await cashierA.post('/expenses', { payFromId: cashA.id, payee: 'Shell Kasoa', reference: 'R-881', narration: 'Fuel for field visits', lines: [{ categoryId: fuel.id, amount: '120' }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    small = r.body.data;
    expect(small.status).toBe('POSTED');
    expect(small.branchId).toBe(branchA);
    expect(small.categories).toEqual(['Transport and travel']);
    expect(small.lines.map((l) => [l.account.code, l.debit, l.credit])).toEqual([[fuel.code, 120_00, 0], [cashA.code, 0, 120_00]]);
    // The same entry is in the books as a payment voucher.
    const j = (await accountant.get(`/accounting/journals/${small.id}`)).body.data;
    expect([j.sourceType, j.total, j.payee]).toEqual(['PAYMENT', 120_00, 'Shell Kasoa']);
  });

  it('above the voucher limit it waits for someone else, and only counts once approved', async () => {
    const r = await cashierA.post('/expenses', { payFromId: cashA.id, narration: 'Office rent for December', lines: [{ categoryId: rent.id, amount: '600' }, { categoryId: fuel.id, amount: '30', memo: 'Taxi to landlord' }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    big = r.body.data;
    expect(big.status).toBe('PENDING');
    expect(big.total).toBe(630_00);
    let list = (await managerA.get(`/expenses?branchId=${branchA}`)).body.data;
    expect(list.summary.pending).toEqual({ count: 1, amount: 630_00 });
    expect(list.summary.total).toBe(120_00); // only what's posted
    expect((await managerA.post(`/accounting/journals/${big.id}/approve`)).status).toBe(200);
    list = (await managerA.get('/expenses')).body.data;
    expect(list.summary.total).toBe(750_00);
    expect(list.summary.byCategory).toEqual([
      { id: rent.id, name: 'Rent', amount: 600_00 },
      { id: fuel.id, name: 'Transport and travel', amount: 150_00 },
    ]);
  });

  it('filters by category and search, and keeps each branch to its own', async () => {
    const byFuel = (await managerA.get(`/expenses?categoryId=${fuel.id}`)).body.data;
    expect(byFuel.rows.map((e) => e.id).sort()).toEqual([small.id, big.id].sort());
    expect(byFuel.summary.total).toBe(150_00);
    expect((await managerA.get('/expenses?q=Shell')).body.data.rows.map((e) => e.id)).toEqual([small.id]);
    expect((await managerB.get('/expenses')).body.data.rows).toEqual([]);
    expect((await managerB.get(`/expenses?branchId=${branchA}`)).body.data.rows).toEqual([]); // can't widen their reach
    expect((await managerB.get(`/expenses/${small.id}`)).status).toBe(403);
    expect((await accountant.get(`/expenses?branchId=${branchA}`)).body.data.rows.length).toBe(2);
  });

  it('a receipt can be attached and read back; only the accountant replaces one', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const up = (who) => api().post(`/api/v1/expenses/${small.id}/receipt`).set('Authorization', who.token).attach('file', png, { filename: 'fuel.png', contentType: 'image/png' });
    const text = await api().post(`/api/v1/expenses/${small.id}/receipt`).set('Authorization', cashierA.token).attach('file', Buffer.from('not a picture'), { filename: 'x.png', contentType: 'image/png' });
    expect(text.status).toBe(400);
    const first = await up(cashierA);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data.hasReceipt).toBe(true);
    const get = await api().get(`/api/v1/expenses/${small.id}/receipt`).set('Authorization', managerA.token);
    expect([get.status, get.headers['content-type']]).toEqual([200, 'image/png']);
    expect((await up(cashierA)).status).toBe(403);
    expect((await up(accountant)).status).toBe(200);
    expect((await api().get(`/api/v1/expenses/${small.id}/receipt`).set('Authorization', managerB.token)).status).toBe(403);
  });
});

describe('categories (setup)', () => {
  it('the accountant adds a category; it gets the next expense code and is offered at once', async () => {
    expect((await cashierA.get('/expenses/categories')).status).toBe(403);
    expect((await managerA.post('/expenses/categories', { name: 'Security' })).status).toBe(403);
    const r = await accountant.post('/expenses/categories', { name: 'Watchmen and guards', description: 'Night watchmen and guards' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ type: 'EXPENSE', name: 'Watchmen and guards', active: true, expenseCategory: true });
    expect(r.body.data.code).toMatch(/^5\d{3}$/);
    expect((await accountant.post('/expenses/categories', { name: ' watchmen AND guards ' })).status).toBe(409);
    expect((await opts(cashierA)).categories.find((c) => c.id === r.body.data.id)).toMatchObject({ name: 'Watchmen and guards', description: 'Night watchmen and guards' });
    const rec = await cashierA.post('/expenses', { payFromId: cashA.id, narration: 'Watchman, first week', lines: [{ categoryId: r.body.data.id, amount: '40' }] });
    expect(rec.status, JSON.stringify(rec.body)).toBe(201);
  });

  it('lists what was spent on each; switching one off hides it from recording but keeps its history', async () => {
    const list = (await accountant.get('/expenses/categories')).body.data;
    expect(list.map((c) => c.name)).not.toContain('Salaries and wages'); // the app fills it
    const transport = list.find((c) => c.id === fuel.id);
    expect(transport.spent).toBeGreaterThanOrEqual(150_00);
    expect(transport.offered).toBe(true);

    expect((await accountant.put(`/expenses/categories/${fuel.id}`, { offered: false, name: 'Transport and fuel' })).status).toBe(200);
    expect((await opts(cashierA)).categories.map((c) => c.id)).not.toContain(fuel.id);
    expect((await cashierA.post('/expenses', { payFromId: cashA.id, narration: 'More fuel', lines: [{ categoryId: fuel.id, amount: '10' }] })).status).toBe(400);
    const past = (await managerA.get(`/expenses?categoryId=${fuel.id}`)).body.data;
    expect(past.summary.total).toBeGreaterThanOrEqual(150_00); // earlier spending still there
    expect(past.summary.byCategory[0].name).toBe('Transport and fuel');

    expect((await accountant.put(`/expenses/categories/${fuel.id}`, { offered: true, name: 'Transport and travel' })).status).toBe(200);
    expect((await opts(cashierA)).categories.map((c) => c.id)).toContain(fuel.id);
    expect((await accountant.put(`/expenses/categories/${salaries.id}`, { offered: true })).status).toBe(404);
    expect((await accountant.put(`/expenses/categories/${rent.id}`, { name: 'Utilities' })).status).toBe(409);
  });
});

describe('expense reports', () => {
  const run = async (who, key, qs = '') => who.get(`/reports/${key}?from=2000-01-01${qs}`);

  it('are listed for staff who record expenses or read the books, not for loan officers', async () => {
    const keys = (who) => who.get('/reports').then((r) => r.body.data.filter((x) => x.category === 'Expenses').map((x) => x.key));
    expect(await keys(cashierA)).toEqual(['expense-register', 'expenses-by-category', 'expenses-by-branch']);
    expect(await keys(officerA)).toEqual([]);
    expect((await run(officerA, 'expense-register')).status).toBe(403);
  });

  it('register: each approved expense line, with where the money came from, within the branch', async () => {
    const r = await run(managerA, 'expense-register');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const rows = r.body.data.rows;
    expect(rows.every((x) => x.branch === 'Expense A')).toBe(true);
    const fuelRow = rows.find((x) => x.payee === 'Shell Kasoa');
    expect(fuelRow).toMatchObject({ category: 'Transport and travel', paidFrom: cashA.name, amount: 120_00, recordedBy: 'Esi Cashier', reference: 'R-881' });
    expect(rows.find((x) => x.details === 'Office rent for December (undefined)')).toBeUndefined();
    expect(rows.find((x) => x.details === 'Office rent for December (Taxi to landlord)')).toMatchObject({ amount: 30_00, approvedBy: 'Edem Manager' });
    expect(r.body.data.totals.amount).toBe(rows.reduce((a, x) => a + x.amount, 0));
    // Branch B's manager can't see branch A, even by asking.
    expect((await run(managerB, 'expense-register', `&branchId=${branchA}`)).body.data.rows).toEqual([]);
    const fuelOnly = (await run(accountant, 'expense-register', `&branchId=${branchA}&expenseCategoryId=${fuel.id}`)).body.data.rows;
    expect(fuelOnly.length).toBeGreaterThan(0);
    expect(fuelOnly.every((x) => x.category === 'Transport and travel')).toBe(true);
  });

  it('by category: totals and shares add up; more than 12 months shows totals only', async () => {
    const thisYear = `${new Date().getFullYear()}-01-01`;
    const r = (await managerA.get(`/reports/expenses-by-category?from=${thisYear}`)).body.data;
    const total = r.rows.reduce((a, x) => a + x.total, 0);
    expect(r.totals.total).toBe(total);
    expect(r.rows.find((x) => x.category === 'Rent')).toMatchObject({ total: 600_00, count: 1 });
    expect(Math.round(r.rows.reduce((a, x) => a + x.share, 0))).toBe(100);
    expect(r.columns.some((c) => /^\d{4}-\d{2}$/.test(c.key))).toBe(true);
    const long = (await run(managerA, 'expenses-by-category')).body.data;
    expect(long.columns.some((c) => /^\d{4}-\d{2}$/.test(c.key))).toBe(false);
    expect(long.totals.total).toBe(total);
  });

  it('by branch: one row per branch for the accountant, only their own for a manager', async () => {
    const all = (await run(accountant, 'expenses-by-branch')).body.data.rows.map((x) => x.branch);
    expect(all).toEqual(expect.arrayContaining(['Expense A', 'Company level']));
    expect((await run(managerA, 'expenses-by-branch')).body.data.rows.map((x) => x.branch)).toEqual(['Expense A']);
    const pdf = await api().get('/api/v1/reports/expenses-by-branch?format=pdf&from=2000-01-01').set('Authorization', accountant.token);
    expect([pdf.status, pdf.headers['content-type']]).toEqual([200, 'application/pdf']);
  });
});
