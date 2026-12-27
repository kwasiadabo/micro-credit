/**
 * Accounting (part 1a): opening the books, automatic postings for every operational event, the control
 * check (ledger = loan and savings records), trial balance, income statement, balance sheet, ledger
 * statements, chart of accounts and access rules.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { api, as, login } from './helpers.js';
import { dropBills, fakePaystack } from './vendor-cleanup.js';
import { AuditLog } from '../src/models/index.js';

const PASS = 'Ledger-pass-2026';
let admin, accountant, manager, officer, cashier;
let branchId, productId, bankAccountId, cashGl, bankGl;
let preLoan; // disbursed before the books were opened
let loanB, loanBRepayment;
let savingsAccountId;

async function customer(first) {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Ledger', gender: 'FEMALE', phone: `026${String(Math.floor(1000000 + Math.random() * 8999999))}`, occupation: 'Trader' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data.id;
}
async function newLoan(first, principal = '1000') {
  const c = await customer(first);
  const r = await officer.post('/loans', { customerId: c, productId, principal, instalments: 4, frequency: 'WEEKLY' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
}
async function payUpfrontApproveDisburse(loan, disburse = { method: 'CASH' }) {
  expect((await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' })).status).toBe(201);
  expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
  const d = await cashier.post(`/loans/${loan.id}/disburse`, disburse);
  expect(d.status, JSON.stringify(d.body)).toBe(200);
  return d.body.data;
}
const journalsFor = async (sourceType) => (await accountant.get(`/accounting/journals?sourceType=${sourceType}&branchId=${branchId}&pageSize=100`)).body.data;
const control = async () => (await accountant.get('/accounting/status')).body.data.control;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'LDG', name: 'Ledger Branch' })).body.data.id;
  const mk = async (name, email, role, b = branchId) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, ...(b && { branchId: b }), password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  accountant = await mk('Akosua Accountant', 'l.accountant@test.local', 'ACCOUNTANT', null);
  manager = await mk('Leticia Manager', 'l.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Lamptey Officer', 'l.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Lydia Cashier', 'l.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'LDG-W', name: 'Ledger Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 10,
    charges: [{ code: 'ADM', name: 'Admin fee', calcType: 'PERCENT', ratePct: '2', timing: 'UPFRONT_DEDUCTED' }],
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
  bankAccountId = (await admin.post('/bank-accounts', { bankName: 'Fidelity Bank', accountName: 'FTG Ledger Test', accountNumber: '2400112233445' })).body.data.id;
  expect((await admin.put('/calendar/settings', { registrationFee: '20' })).status).toBe(200);
});

afterAll(async () => {
  await admin.put('/calendar/settings', { registrationFee: '0' });
});

describe('before the books are opened', () => {
  it('only accounting roles can see the ledger', async () => {
    expect((await officer.get('/accounting/status')).status).toBe(403);
    expect((await cashier.get('/accounting/accounts')).status).toBe(403);
    expect((await accountant.get('/accounting/status')).status).toBe(200);
    expect((await manager.get('/accounting/status')).status).toBe(200);
    expect((await officer.get('/reports')).body.data.map((r) => r.key)).not.toContain('trial-balance');
    expect((await officer.get('/reports/trial-balance')).status).toBe(403);
    expect((await accountant.get('/reports')).body.data.find((r) => r.key === 'balance-sheet')).toMatchObject({ category: 'Accounting' });
  });

  it('operations are not posted while the books are closed; the chart is set up on first use', async () => {
    preLoan = await payUpfrontApproveDisburse(await newLoan('Abla'));
    expect((await cashier.post(`/loans/${preLoan.id}/repayments`, { amount: '100', method: 'CASH' })).status).toBe(201);
    const status = (await accountant.get('/accounting/status')).body.data;
    expect(status.booksOpenedDate).toBeNull();
    expect(status.control.open).toBe(false);
    const accounts = (await accountant.get('/accounting/accounts')).body.data;
    expect(accounts.find((a) => a.code === '1200')).toMatchObject({ name: 'Gross loan portfolio', system: true, balance: 0 });
    cashGl = accounts.find((a) => a.systemKey === 'CASH' && a.branchId === branchId);
    bankGl = accounts.find((a) => a.systemKey === 'BANK' && a.bankAccountId === bankAccountId);
    expect(cashGl).toMatchObject({ code: '1010-LDG', isCash: true });
    expect(bankGl).toBeTruthy();
    expect((await accountant.get('/accounting/journals')).body.meta.total).toBe(0);
    expect((await accountant.post('/accounting/journals/1/approve')).status).toBe(404); // nothing to approve yet
  });
});

describe('opening the books', () => {
  it('the system fills in loans, savings and collateral; the accountant adds cash, bank and capital', async () => {
    const preview = (await accountant.get('/accounting/opening-balances')).body.data;
    const mine = preview.system.filter((l) => l.branchId === branchId);
    const l = (await accountant.get(`/loans/${preLoan.id}`)).body.data;
    expect(mine.find((x) => x.code === '1200')).toMatchObject({ debit: l.principalOutstanding });
    expect(mine.find((x) => x.code === '2020')).toMatchObject({ credit: 10_000 });
    expect(preview.enterable.some((a) => a.code === '1200')).toBe(false); // system-computed
    expect((await manager.get('/accounting/opening-balances')).status).toBe(403);

    const share = preview.enterable.find((a) => a.code === '3010');
    const portfolio = (await accountant.get('/accounting/accounts')).body.data.find((a) => a.code === '1200');
    expect((await accountant.post('/accounting/opening-balances', { lines: [{ accountId: portfolio.id, debit: '5' }] })).status).toBe(400);
    const r = await accountant.post('/accounting/opening-balances', {
      lines: [
        { accountId: cashGl.id, debit: '5000' },
        { accountId: bankGl.id, debit: '20000' },
        { accountId: share.id, credit: '15000' },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await accountant.post('/accounting/opening-balances', { lines: [] })).body.error.code).toBe('BOOKS_OPEN');
    const c = await control();
    expect(c.ok, JSON.stringify(c.checks)).toBe(true);
    const tb = (await accountant.get('/reports/trial-balance')).body.data;
    expect(tb.totals.debit).toBe(tb.totals.credit);
  });
});

describe('automatic postings keep the ledger equal to the loan and savings records', () => {
  it('fee and collateral, cheque disbursement with a deducted fee, cash repayment', async () => {
    const loan = await newLoan('Baaba');
    expect((await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' })).status).toBe(201);
    const up = (await journalsFor('UPFRONT'))[0];
    const upLines = (await accountant.get(`/accounting/journals/${up.id}`)).body.data.lines.map((x) => [x.account.code, x.debit, x.credit]);
    expect(upLines).toEqual([['1010-LDG', 12_000, 0], ['4020', 0, 2_000], ['2020', 0, 10_000]]);

    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
    const d = await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CHEQUE', bankAccountId, cheque: { number: '700001' } });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    loanB = d.body.data;
    const disb = (await journalsFor('DISBURSEMENT'))[0];
    const lines = (await accountant.get(`/accounting/journals/${disb.id}`)).body.data.lines.map((x) => [x.account.code, x.debit, x.credit]);
    expect(lines).toEqual([['1200', 100_000, 0], [bankGl.code, 0, 98_000], ['4030', 0, 2_000]]);

    const rp = await cashier.post(`/loans/${loanB.id}/repayments`, { amount: '300', method: 'CASH' });
    expect(rp.status).toBe(201);
    loanBRepayment = rp.body.data;
    const rj = (await journalsFor('REPAYMENT'))[0];
    const rl = (await accountant.get(`/accounting/journals/${rj.id}`)).body.data;
    expect(rl.lines[0]).toMatchObject({ debit: 30_000, account: { code: '1010-LDG' } });
    expect(rl.lines.slice(1).reduce((a, x) => a + x.credit, 0)).toBe(30_000);
    expect((await control()).ok).toBe(true);
  });

  it('a cancelled cheque moves the money to disbursements payable until it is replaced', async () => {
    const cheque = (await cashier.get(`/loans/${loanB.id}`)).body.data.cheques[0];
    expect((await manager.post(`/cheques/${cheque.id}/cancel`, { reason: 'Payee name misspelt' })).status).toBe(200);
    let c = await control();
    expect(c.checks.find((x) => x.key === 'payable')).toMatchObject({ ledger: 98_000, records: 98_000, ok: true });
    expect((await cashier.post(`/loans/${loanB.id}/cheques`, { number: '700002', bankAccountId })).status).toBe(200);
    c = await control();
    expect(c.checks.find((x) => x.key === 'payable')).toMatchObject({ ledger: 0, records: 0 });
    expect(c.ok).toBe(true);
  });

  it('savings deposits and withdrawals, repayment from savings, collateral applied and reversed', async () => {
    const cust = loanB.customerId;
    const sav = (await cashier.get(`/accounts?type=SAVINGS&customerId=${cust}`)).body.data[0];
    savingsAccountId = sav.id;
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '250' })).status).toBe(201);
    // The customer is repaying loanB: savings can't be withdrawn, only used to pay the loan.
    expect((await cashier.post(`/accounts/${sav.id}/withdraw`, { amount: '50' })).body.error.code).toBe('LOAN_IN_PROGRESS');
    expect((await cashier.post(`/loans/${loanB.id}/repayments`, { amount: '100', method: 'SAVINGS' })).status).toBe(201);
    const applied = await manager.post(`/loans/${loanB.id}/apply-collateral`, { amount: '40' });
    expect(applied.status).toBe(201);
    expect((await control()).ok).toBe(true);
    expect((await manager.post(`/repayments/${applied.body.data.id}/reverse`, { reason: 'Applied in error' })).status).toBe(200);
    expect((await manager.post(`/repayments/${loanBRepayment.id}/reverse`, { reason: 'Cash counted twice' })).status).toBe(200);
    const c = await control();
    expect(c.ok, JSON.stringify(c.checks)).toBe(true);
    expect((await journalsFor('REPAYMENT_REVERSAL')).length).toBe(2);
  });

  it('full repayment releases collateral; reversing the last payment locks it again', async () => {
    const l = (await cashier.get(`/loans/${loanB.id}`)).body.data;
    const last = await cashier.post(`/loans/${loanB.id}/repayments`, { amount: (l.totalOutstanding / 100).toFixed(2), method: 'MOBILE_MONEY' });
    expect(last.status).toBe(201);
    expect((await cashier.get(`/loans/${loanB.id}`)).body.data.status).toBe('CLOSED');
    expect((await journalsFor('COLLATERAL')).length).toBe(1);
    expect((await control()).ok).toBe(true);
    expect((await manager.post(`/repayments/${last.body.data.id}/reverse`, { reason: 'MoMo payment failed' })).status).toBe(200);
    expect((await cashier.get(`/loans/${loanB.id}`)).body.data.upfront.collateralHeld).toBe(10_000);
    const c = await control();
    expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });

  it('write-off applies the collateral, then writes the principal off against the allowance', async () => {
    const w = await manager.post(`/loans/${preLoan.id}/write-off`, { reason: 'Borrower absconded' });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    const wo = (await journalsFor('WRITE_OFF'))[0];
    const lines = (await accountant.get(`/accounting/journals/${wo.id}`)).body.data.lines.map((x) => [x.account.code, x.debit, x.credit]);
    expect(lines[0][0]).toBe('1210');
    expect(lines[1][0]).toBe('1200');
    const c = await control();
    expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });

  it('a rejected application releases its collateral to free savings', async () => {
    const loan = await newLoan('Cecilia');
    expect((await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' })).status).toBe(201);
    expect((await manager.post(`/loans/${loan.id}/reject`, { notes: 'Insufficient business records' })).status).toBe(200);
    expect((await control()).ok).toBe(true);
  });
});

describe('statements', () => {
  it('trial balance and balance sheet balance; income statement shows the loan income', async () => {
    const tb = (await accountant.get('/reports/trial-balance')).body.data;
    expect(tb.totals.debit).toBe(tb.totals.credit);
    const bs = (await accountant.get(`/reports/balance-sheet?branchId=${branchId}`)).body.data;
    expect(bs.summary.find((s) => s.label === 'Balanced').value).toBe('Yes');
    const company = (await accountant.get('/reports/balance-sheet')).body.data;
    expect(company.summary.find((s) => s.label === 'Balanced').value).toBe('Yes');
    const is = (await accountant.get(`/reports/income-statement?branchId=${branchId}`)).body.data;
    const row = (code) => is.rows.find((r) => r.code === code)?.amount ?? 0;
    expect(row('4020')).toBe(4_000); // two applications paid their fee after the books were opened
    expect(row('4030')).toBe(2_000);
    expect(row('4010')).toBeGreaterThan(0);
    expect(is.rows.at(-1).name).toMatch(/Net (profit|loss)/);
  });

  it('cash flow statement explains the change in cash and bank', async () => {
    for (const q of [`?branchId=${branchId}`, '']) {
      const cf = (await accountant.get(`/reports/cash-flow${q}`)).body.data;
      expect(cf.summary.find((s) => s.label === 'Agrees with the cash and bank balances').value).toBe('Yes');
      expect(cf.rows.map((r) => r.name)).toEqual(expect.arrayContaining(['Operating activities', 'Net change in cash', 'Cash and bank at the end']));
    }
    const cf = (await accountant.get(`/reports/cash-flow?branchId=${branchId}`)).body.data;
    expect(cf.rows.find((r) => r.name === 'Loans paid out')?.amount).toBeLessThan(0);
  });

  it('ledger statement of the branch cash account runs from the opening balance', async () => {
    const r = (await accountant.get(`/reports/general-ledger?glAccountId=${cashGl.id}`)).body.data;
    expect(r.rows[0]).toMatchObject({ narration: 'Opening balance' });
    expect(r.rows.some((x) => x.debit === 500_000)).toBe(true); // opening cash 5,000
    const pdf = await accountant.get(`/reports/general-ledger?glAccountId=${cashGl.id}&format=pdf`);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    const xlsx = await accountant.get('/reports/balance-sheet?format=xlsx');
    expect(xlsx.status).toBe(200);
  });

  it('a branch manager only sees their own branch', async () => {
    const bs = (await manager.get('/reports/balance-sheet')).body.data;
    expect(bs.title).toMatch(/Ledger Branch/);
    const js = (await manager.get('/accounting/journals?pageSize=100')).body.data;
    expect(js.every((j) => j.branchId === branchId || j.branchId === null)).toBe(true);
  });
});

describe('chart of accounts', () => {
  it('the accountant adds accounts; system accounts cannot be deactivated', async () => {
    const r = await accountant.post('/accounting/accounts', { code: '5300', name: 'Staff training', type: 'EXPENSE' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await accountant.post('/accounting/accounts', { code: '5300', name: 'Again', type: 'EXPENSE' })).status).toBe(409);
    expect((await manager.post('/accounting/accounts', { code: '5310', name: 'Nope', type: 'EXPENSE' })).status).toBe(403);
    const portfolio = (await accountant.get('/accounting/accounts')).body.data.find((a) => a.code === '1200');
    expect((await accountant.put(`/accounting/accounts/${portfolio.id}`, { active: false })).status).toBe(400);
    expect((await accountant.put(`/accounting/accounts/${r.body.data.id}`, { active: false })).status).toBe(200);
  });
});

// --- Part 1b: vouchers, transfers, journals, approval, cash count --------------------------------------
const acct = async (code) => (await accountant.get('/accounting/accounts')).body.data.find((a) => a.code === code);
const tb = async (q = '') => (await accountant.get(`/reports/trial-balance${q}`)).body.data;

describe('vouchers, transfers and journals', () => {
  let rentVoucher;

  it('a payment voucher within the limit posts at once; above it waits for someone else to approve', async () => {
    const rent = await acct('5020');
    expect((await manager.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: cashGl.id, narration: 'x', lines: [{ accountId: rent.id, amount: '1' }] })).status).toBe(403);
    let r = await accountant.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: cashGl.id, payee: 'Landlord', paymentMethod: 'CASH', narration: 'Office rent, December', lines: [{ accountId: rent.id, amount: '500' }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    rentVoucher = r.body.data;
    expect(rentVoucher).toMatchObject({ status: 'POSTED', sourceType: 'PAYMENT', total: 50_000, journalNo: expect.stringMatching(/^JV\d{7}$/) });
    expect(rentVoucher.lines.map((l) => [l.account.code, l.debit, l.credit])).toEqual([['5020', 50_000, 0], ['1010-LDG', 0, 50_000]]);

    const salaries = await acct('5010');
    r = await accountant.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: cashGl.id, payee: 'Staff', narration: 'Salaries, December', lines: [{ accountId: salaries.id, amount: '1500', memo: 'Two officers' }, { accountId: salaries.id, amount: '1000', memo: 'Cashier' }] });
    expect(r.body.data.status).toBe('PENDING');
    const pendingId = r.body.data.id;
    const before = await tb();
    expect(before.rows.find((x) => x.code === '5010')).toBeUndefined(); // pending entries don't count
    expect((await accountant.post(`/accounting/journals/${pendingId}/approve`)).status).toBe(403); // own entry
    expect((await cashier.post(`/accounting/journals/${pendingId}/approve`)).status).toBe(403);
    expect((await manager.post(`/accounting/journals/${pendingId}/approve`)).status).toBe(200); // own branch
    expect((await tb()).rows.find((x) => x.code === '5010')).toMatchObject({ debit: 250_000 });
  });

  it('receipts, transfers (including between branches) and the control accounts', async () => {
    const capital = await acct('3010');
    const r = await accountant.post('/accounting/vouchers', { type: 'RECEIPT', cashAccountId: bankGl.id, branchId, payee: 'Shareholders', narration: 'Additional share capital', lines: [{ accountId: capital.id, amount: '10000' }] });
    expect(r.body.data.status).toBe('PENDING');
    expect((await admin.post(`/accounting/journals/${r.body.data.id}/approve`)).status).toBe(200);
    const portfolio = await acct('1200');
    expect((await accountant.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: cashGl.id, narration: 'Sneaky', lines: [{ accountId: portfolio.id, amount: '5' }] })).status).toBe(400);
    expect((await accountant.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: (await acct('5020')).id, narration: 'Not cash', lines: [{ accountId: capital.id, amount: '5' }] })).status).toBe(400);

    const t = await accountant.post('/accounting/transfers', { fromAccountId: cashGl.id, toAccountId: bankGl.id, amount: '300', reference: 'DEP-001', narration: 'Cash banked' });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    expect(t.body.data.status).toBe('POSTED');

    const b2 = (await admin.post('/branches', { code: 'LD2', name: 'Ledger Branch Two' })).body.data.id;
    const cash2 = (await accountant.get('/accounting/accounts')).body.data.find((a) => a.systemKey === 'CASH' && a.branchId === b2);
    const x = await accountant.post('/accounting/transfers', { fromAccountId: cashGl.id, toAccountId: cash2.id, amount: '200', narration: 'Float to branch two' });
    expect(x.body.data.lines.map((l) => l.account.code).sort()).toEqual(['1010-LD2', '1010-LDG', '1900', '1900']);
    for (const q of [`?branchId=${branchId}`, `?branchId=${b2}`, '']) {
      const bs = (await accountant.get(`/reports/balance-sheet${q}`)).body.data;
      expect(bs.summary.find((s) => s.label === 'Balanced').value, q).toBe('Yes');
    }
    expect((await control()).ok).toBe(true);
  });

  it('manual journals always need approval by the accountant or an administrator', async () => {
    const rent = await acct('5020');
    const accrued = await acct('2210');
    expect((await accountant.post('/accounting/journals', { narration: 'Unbalanced', lines: [{ accountId: rent.id, debit: '10' }, { accountId: accrued.id, credit: '9' }] })).status).toBe(400);
    const j = await accountant.post('/accounting/journals', { branchId, narration: 'Accrue December electricity', lines: [{ accountId: (await acct('5030')).id, debit: '400' }, { accountId: accrued.id, credit: '400' }] });
    expect(j.status, JSON.stringify(j.body)).toBe(201);
    expect(j.body.data.status).toBe('PENDING');
    expect((await manager.post(`/accounting/journals/${j.body.data.id}/approve`)).status).toBe(403);
    const rej = await admin.post(`/accounting/journals/${j.body.data.id}/reject`, { reason: 'Use the actual bill' });
    expect(rej.body.data).toMatchObject({ status: 'REJECTED', rejectedReason: 'Use the actual bill' });
  });

  it('posted entries are reversed, never deleted; automatic postings are not reversed here', async () => {
    const r = await accountant.post(`/accounting/journals/${rentVoucher.id}/reverse`, { reason: 'Paid twice' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.reversalOf).toMatchObject({ id: rentVoucher.id });
    expect((await accountant.post(`/accounting/journals/${rentVoucher.id}/reverse`, { reason: 'Again' })).body.error.code).toBe('ALREADY_REVERSED');
    const disb = (await journalsFor('DISBURSEMENT'))[0];
    expect((await accountant.post(`/accounting/journals/${disb.id}/reverse`, { reason: 'Not allowed' })).status).toBe(400);
    expect((await accountant.get(`/accounting/journals/${rentVoucher.id}`)).body.data.reversedBy).toBeTruthy();
  });

  it('vouchers print as PDF and carry a supporting document', async () => {
    const pdf = await accountant.get(`/accounting/journals/${rentVoucher.id}/voucher`);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const up = await api().post(`/api/v1/accounting/journals/${rentVoucher.id}/attachment`).set('Authorization', accountant.token).attach('file', png, { filename: 'receipt.png', contentType: 'image/png' });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.data.attachmentName).toBe('receipt.png');
    const get = await accountant.get(`/accounting/journals/${rentVoucher.id}/attachment`);
    expect(get.headers['content-type']).toMatch(/image\/png/);
    // Posted: the document is part of the record now and cannot be swapped.
    const again = await api().post(`/api/v1/accounting/journals/${rentVoucher.id}/attachment`).set('Authorization', accountant.token).attach('file', png, { filename: 'other.png', contentType: 'image/png' });
    expect(again.status).toBe(400);
    expect(again.body.error.message).toMatch(/cannot be replaced/);
  });
});

describe('cash count', () => {
  it('a shortage is posted once someone other than the counter approves it', async () => {
    expect((await officer.post('/accounting/cash-counts', { accountId: cashGl.id, counted: '1' })).status).toBe(403);
    const expected = (await cashier.get(`/accounting/cash-counts/expected?accountId=${cashGl.id}`)).body.data.expected;
    const c = await cashier.post('/accounting/cash-counts', { accountId: cashGl.id, counted: ((expected - 2_000) / 100).toFixed(2), notes: 'Till short' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.data).toMatchObject({ expected, variance: -2_000, status: 'PENDING' });
    expect((await cashier.post(`/accounting/cash-counts/${c.body.data.id}/approve`)).status).toBe(403);
    const ok = await manager.post(`/accounting/cash-counts/${c.body.data.id}/approve`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await tb()).rows.find((x) => x.code === '5110')).toMatchObject({ debit: 2_000 });
    expect((await cashier.get(`/accounting/cash-counts/expected?accountId=${cashGl.id}`)).body.data.expected).toBe(expected - 2_000);
    const dash = (await accountant.get('/accounting/dashboard')).body.data;
    expect(dash.cash.some((a) => a.id === cashGl.id)).toBe(true);
    expect(dash.control.ok).toBe(true);
  });
});

// --- Part 1c: bank reconciliation, provisioning, period close, year-end --------------------------------
describe('bank reconciliation', () => {
  it('matches statement lines, records bank charges and explains the difference', async () => {
    const imp = await accountant.post(`/accounting/bank/${bankGl.id}/statement`, {
      lines: [
        { date: (await accountant.get('/accounting/status')).body.data.booksOpenedDate, description: 'CHQ 700002 paid', reference: '700002', amount: '-980' },
        { date: (await accountant.get('/accounting/status')).body.data.booksOpenedDate, description: 'Cash deposit DEP-001', reference: 'DEP-001', amount: '300' },
        { date: (await accountant.get('/accounting/status')).body.data.booksOpenedDate, description: 'Monthly account fee', amount: '-15' },
      ],
    });
    expect(imp.status, JSON.stringify(imp.body)).toBe(201);
    const m = await accountant.post(`/accounting/bank/${bankGl.id}/auto-match`);
    expect(m.body.data.matched).toBe(2);
    const stmt = (await accountant.get(`/accounting/bank/${bankGl.id}/statement`)).body.data;
    const fee = stmt.find((x) => x.description === 'Monthly account fee');
    expect(fee.matchedLineId).toBeNull();
    let rec = (await accountant.get(`/accounting/bank/${bankGl.id}/reconciliation`)).body.data;
    expect(rec.statementOnly).toHaveLength(1);
    const matchedLine = stmt.find((x) => x.reference === '700002').matchedLineId;
    expect(rec.unpresented.some((l) => l.id === matchedLine)).toBe(false);

    const r = await accountant.post(`/accounting/bank-lines/${fee.id}/record`, { accountId: (await acct('5070')).id, narration: 'Bank charges' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    rec = (await accountant.get(`/accounting/bank/${bankGl.id}/reconciliation`)).body.data;
    expect(rec.statementOnly).toHaveLength(0);
    const sum = (xs) => xs.reduce((a, x) => a + x.amount, 0);
    expect(rec.expectedStatementBalance).toBe(rec.books - sum(rec.unpresented) - sum(rec.uncleared));
    const withBal = (await accountant.get(`/accounting/bank/${bankGl.id}/reconciliation?statementBalance=${(rec.expectedStatementBalance / 100).toFixed(2)}`)).body.data;
    expect(withBal.difference).toBe(0);
    expect((await control()).ok).toBe(true);
  });

  it('branch staff reach only their own branch\'s bank accounts, not head office\'s', async () => {
    expect((await manager.get(`/accounting/bank/${bankGl.id}/reconciliation`)).status).toBe(403); // head-office account (no branch)
    expect((await manager.get(`/accounting/bank/${bankGl.id}/statement`)).status).toBe(403);
    const own = (await admin.post('/bank-accounts', { bankName: 'GCB Bank', accountName: 'FTG Ledger Branch', accountNumber: '1300998877', branchId })).body.data;
    const ownGl = (await accountant.get('/accounting/accounts')).body.data.find((a) => a.systemKey === 'BANK' && a.bankAccountId === own.id);
    expect(ownGl).toBeTruthy();
    expect((await manager.get(`/accounting/bank/${ownGl.id}/reconciliation`)).status).toBe(200);
    expect((await manager.get(`/accounting/bank/${ownGl.id}/statement`)).status).toBe(200);
    expect((await accountant.get(`/accounting/bank/${ownGl.id}/reconciliation`)).status).toBe(200);
  });
});

describe('supporting documents on entries', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  const attach = (who, journalId, filename) => api().post(`/api/v1/accounting/journals/${journalId}/attachment`).set('Authorization', who.token).attach('file', png, { filename, contentType: 'image/png' });

  it('a waiting entry may have its document replaced (the log names both files), only within the user\'s branch', async () => {
    const j = (await accountant.post('/accounting/journals', { branchId, narration: 'Accrue water bill', lines: [{ accountId: (await acct('5030')).id, debit: '50' }, { accountId: (await acct('2210')).id, credit: '50' }] })).body.data;
    expect(j.status).toBe('PENDING');
    expect((await attach(accountant, j.id, 'first.png')).status).toBe(200);
    const second = await attach(accountant, j.id, 'second.png');
    expect(second.status).toBe(200);
    expect(second.body.data.attachmentName).toBe('second.png');
    const log = await AuditLog.findOne({ where: { action: 'journal.attachment', entityId: String(j.id) }, order: [['id', 'DESC']] });
    expect(log.details).toMatchObject({ name: 'second.png', replaced: 'first.png' });
    // A role that posts entries for one branch cannot attach to another branch's entry.
    const role = (await admin.post('/roles', { name: 'Branch Bookkeeper', code: 'BOOKKEEPER', scope: 'BRANCH', permissions: ['accounting.view', 'accounting.post'] })).body.data;
    const other = (await admin.post('/branches', { code: 'LDO', name: 'Ledger Other Branch' })).body.data.id;
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Bea Bookkeeper', email: 'l.bookkeeper@test.local', role: role.code, branchId: other, password: PASS })).status).toBe(201);
    const keeper = as(await login('l.bookkeeper@test.local', PASS));
    expect((await attach(keeper, j.id, 'third.png')).status).toBe(403);
    // Nor match, unmatch or record head office's bank statement lines.
    const hoLine = (await accountant.get(`/accounting/bank/${bankGl.id}/statement`)).body.data[0];
    expect((await keeper.post(`/accounting/bank-lines/${hoLine.id}/unmatch`)).status).toBe(403);
    expect((await keeper.post(`/accounting/bank-lines/${hoLine.id}/match`, { journalLineId: 1 })).status).toBe(403);
    expect((await keeper.post(`/accounting/bank-lines/${hoLine.id}/record`, { accountId: bankGl.id })).status).toBe(403);
    expect((await keeper.post('/accounting/bank-lines/99999999/unmatch')).status).toBe(404);
    // Rejected, it is closed too (and no longer holds up the period close).
    expect((await admin.post(`/accounting/journals/${j.id}/reject`, { reason: 'Test entry only' })).status).toBe(200);
    expect((await attach(accountant, j.id, 'fourth.png')).status).toBe(400);
  });
});

describe('provisioning, period close and year-end', () => {
  it('the allowance is topped up to the PAR-based requirement, per branch', async () => {
    expect((await manager.put('/accounting/settings', { provisionRates: { CURRENT: 2 } })).status).toBe(403);
    const s = await accountant.put('/accounting/settings', { provisionRates: { CURRENT: 2 }, voucherApprovalLimit: '1000' });
    expect(s.body.data.provisionRates).toMatchObject({ CURRENT: 2, PAR_90_PLUS: 100 });
    const p = (await accountant.get('/accounting/provision')).body.data;
    const mine = p.branches.find((b) => b.branchId === branchId);
    const loan = (await accountant.get(`/loans/${loanB.id}`)).body.data;
    expect(mine.buckets.CURRENT.principal).toBe(loan.principalOutstanding);
    expect(mine.required).toBe(Math.round(loan.principalOutstanding * 0.02));
    const run = await accountant.post('/accounting/provision');
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    const after = (await accountant.get('/accounting/provision')).body.data.branches.find((b) => b.branchId === branchId);
    expect(after.adjustment).toBe(0);
    expect((await tb()).totals.debit).toBe((await tb()).totals.credit);
  });

  it('closing a period stops entries dated in it; only an administrator re-opens', async () => {
    const opened = (await accountant.get('/accounting/status')).body.data.booksOpenedDate;
    const pending = await accountant.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: cashGl.id, narration: 'Generator repair', lines: [{ accountId: (await acct('5080')).id, amount: '2000' }] });
    expect(pending.body.data.status).toBe('PENDING');
    expect((await accountant.post('/accounting/close', { through: opened })).body.error.code).toBe('PENDING_ENTRIES');
    await manager.post(`/accounting/journals/${pending.body.data.id}/reject`, { reason: 'Get a second quote' });
    expect((await manager.post('/accounting/close', { through: opened })).status).toBe(403);
    expect((await accountant.post('/accounting/close', { through: opened })).status).toBe(200);
    const blocked = await accountant.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: cashGl.id, date: opened, narration: 'Late bill', lines: [{ accountId: (await acct('5060')).id, amount: '10' }] });
    expect(blocked.status).toBe(400);
    // An operation still goes through; its journal moves to the first open day.
    const rp = await cashier.post(`/loans/${loanB.id}/repayments`, { amount: '10', method: 'CASH' });
    expect(rp.status).toBe(201);
    const j = (await journalsFor('REPAYMENT'))[0];
    expect(j.date > opened).toBe(true);
    expect(j.narration).toMatch(/period closed/);
    expect((await accountant.post('/accounting/close', { through: null })).status).toBe(403);
    expect((await admin.post('/accounting/close', { through: null })).body.data.booksClosedThrough).toBeNull();
    expect((await control()).ok).toBe(true);
  });

  it('year-end moves the profit to retained earnings, keeps the year\'s income statement and closes the year', async () => {
    const opened = (await accountant.get('/accounting/status')).body.data.booksOpenedDate;
    const year = Number(opened.slice(0, 4));
    const before = (await accountant.get(`/reports/income-statement?branchId=${branchId}&from=${year}-01-01&to=${year}-12-31`)).body.data;
    const profit = before.summary.find((s) => s.label === 'Net profit').value;
    expect((await accountant.post('/accounting/year-end', { yearEnd: `${year}-12-31` })).status).toBe(400); // not over yet
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${year + 1}-01-05T10:00:00Z`));
    try {
      accountant = as(await login('l.accountant@test.local', PASS)); // tokens issued "last year" have expired
      expect((await accountant.post('/accounting/year-end', { yearEnd: `${year}-11-30` })).status).toBe(400); // not a year end
      const ye = await accountant.post('/accounting/year-end', { yearEnd: `${year}-12-31` });
      expect(ye.status, JSON.stringify(ye.body)).toBe(201);
      expect((await accountant.post('/accounting/year-end', { yearEnd: `${year}-12-31` })).body.error.code).toBe('YEAR_CLOSED');
      const is = (await accountant.get(`/reports/income-statement?branchId=${branchId}&from=${year}-01-01&to=${year}-12-31`)).body.data;
      expect(is.summary.find((s) => s.label === 'Net profit').value).toBe(profit);
      const bs = (await accountant.get(`/reports/balance-sheet?branchId=${branchId}&date=${year + 1}-01-05`)).body.data;
      expect(bs.rows.find((r) => r.name?.startsWith('Profit / (loss)')).amount).toBe(0);
      expect(bs.rows.find((r) => r.code === '3100').amount).toBe(profit);
      expect(bs.summary.find((s) => s.label === 'Balanced').value).toBe('Yes');
      expect((await accountant.get('/accounting/status')).body.data.booksClosedThrough).toBe(`${year}-12-31`);
    } finally {
      vi.useRealTimers();
      accountant = as(await login('l.accountant@test.local', PASS));
    }
    expect((await admin.post('/accounting/close', { through: null })).status).toBe(200); // leave the books open for other suites
  });
});

// --- Phase 2: fixed assets, suppliers and bills, tax, payroll, budgets, Bank of Ghana, export -----------
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(new Date());
const report = async (key, q = '') => (await accountant.get(`/reports/${key}${q}`)).body.data;

describe('phase 2: finance settings', () => {
  it('defaults follow the 2026 rates and only the accountant or admin change them', async () => {
    const s = (await accountant.get('/finance/settings')).body.data;
    expect(s.tax.rates.map((r) => [r.code, r.ratePct])).toEqual([['VAT', 15], ['NHIL', 2.5], ['GETFUND', 2.5]]);
    expect(s.payroll).toMatchObject({ ssnitEmployeePct: 5.5, ssnitEmployerPct: 13 });
    expect((await manager.put('/finance/settings', { tax: { vatRegistered: true } })).status).toBe(403);
    const r = await accountant.put('/finance/settings', { prudential: { minLiquidityPct: 12 } });
    expect(r.body.data.prudential).toMatchObject({ minLiquidityPct: 12, minCapitalAdequacyPct: 10 });
  });
});

describe('phase 2: fixed assets', () => {
  let laptopId, chairId;
  it('a purchase paid from the bank is capitalised; an existing asset is registered without an entry', async () => {
    const r = await accountant.post('/finance/assets', { name: 'Dell laptop', category: 'COMPUTER', branchId, acquisitionDate: today(), cost: '12000', usefulLifeMonths: 36, paidFromAccountId: bankGl.id });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    laptopId = r.body.data.id;
    expect(r.body.data.assetNo).toMatch(/^FA\d{6}$/);
    const j = (await accountant.get(`/accounting/journals/${r.body.data.journalId}`)).body.data;
    expect(j.lines.map((l) => [l.account.code, l.debit, l.credit])).toEqual([['1520', 1_200_000, 0], [bankGl.code, 0, 1_200_000]]);
    const c = await accountant.post('/finance/assets', { name: 'Office chairs', category: 'FURNITURE', branchId, acquisitionDate: today(), cost: '600', residualValue: '0', usefulLifeMonths: 60 });
    chairId = c.body.data.id;
    expect(c.body.data.journalId).toBeNull();
  });

  it('monthly depreciation is charged once per month, then the asset can be disposed of', async () => {
    const prev = (await accountant.get(`/finance/assets/depreciation?through=${today()}`)).body.data;
    expect(prev.rows.find((r) => r.id === laptopId)).toMatchObject({ months: 1, amount: 33_333 });
    const run = await accountant.post('/finance/assets/depreciation', { through: today() });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    expect((await accountant.post('/finance/assets/depreciation', { through: today() })).status).toBe(400);
    const d = await accountant.post(`/finance/assets/${chairId}/dispose`, { proceeds: '700', cashAccountId: cashGl.id, reason: 'Sold to staff' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.data.gain).toBe(70_000 - (60_000 - 1_000)); // proceeds − book value after one month
    const reg = await report('fixed-asset-register', `?branchId=${branchId}`);
    expect(reg.rows.find((r) => r.name === 'Dell laptop')).toMatchObject({ cost: 1_200_000, depreciation: 33_333, book: 1_166_667 });
    expect((await control()).ok).toBe(true);
  });
});

describe('phase 2: suppliers, bills and withholding tax', () => {
  let supplierId, billId;
  it('a bill with VAT and levies above the limit waits for approval, then owes the supplier', async () => {
    supplierId = (await accountant.post('/finance/suppliers', { name: 'CleanPro Services', tin: 'C0001234567', whtCategory: 'SERVICES' })).body.data.id;
    const repairs = await acct('5080');
    const r = await accountant.post('/finance/bills', { supplierId, branchId, invoiceNo: 'INV-889', billDate: today(), dueDate: today(), description: 'Office cleaning, December', lines: [{ accountId: repairs.id, amount: '3000' }], taxCodes: ['VAT', 'NHIL', 'GETFUND'] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ status: 'PENDING', subtotal: 300_000, taxTotal: 60_000, total: 360_000, billNo: expect.stringMatching(/^BL\d{7}$/) });
    billId = r.body.data.id;
    expect((await accountant.post(`/finance/bills/${billId}/approve`)).status).toBe(403);
    const ok = await manager.post(`/finance/bills/${billId}/approve`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.status).toBe('OPEN');
    const c = await control();
    expect(c.checks.find((x) => x.key === 'suppliers')).toMatchObject({ ledger: 360_000, records: 360_000, ok: true });
    const ap = await acct('2200');
    expect((await accountant.post('/accounting/vouchers', { type: 'PAYMENT', cashAccountId: cashGl.id, narration: 'Sneaky', lines: [{ accountId: ap.id, amount: '5' }] })).status).toBe(400);
  });

  it('paying the bill withholds 7.5% of the amount before VAT', async () => {
    expect((await accountant.post('/finance/supplier-payments', { supplierId, cashAccountId: bankGl.id, allocations: [{ billId, amount: '4000' }] })).status).toBe(400);
    const p = await accountant.post('/finance/supplier-payments', { supplierId, cashAccountId: bankGl.id, reference: 'TRF-55', allocations: [{ billId, amount: '3600' }] });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(p.body.data).toMatchObject({ amount: 360_000, withholding: 22_500, netPaid: 337_500, paymentNo: expect.stringMatching(/^SP\d{7}$/) });
    expect((await accountant.get(`/finance/bills/${billId}`)).body.data).toMatchObject({ status: 'PAID', paid: 360_000 });
    const wht = await report('wht-return');
    expect(wht.rows.find((r) => r.supplier === 'CleanPro Services')).toMatchObject({ base: 300_000, rate: 7.5, withheld: 22_500 });
    const vat = await report('vat-levies');
    expect(vat.totals).toMatchObject({ VAT: 45_000, NHIL: 7_500, GETFUND: 7_500 });
    expect((await control()).ok).toBe(true);
  });

  it('an unpaid bill under the limit posts at once and can be voided', async () => {
    const r = await accountant.post('/finance/bills', { supplierId, branchId, billDate: today(), dueDate: today(), lines: [{ accountId: (await acct('5050')).id, amount: '200' }] });
    expect(r.body.data.status).toBe('OPEN');
    const aging = await report('ap-aging');
    expect(aging.rows.find((x) => x.supplier === 'CleanPro Services')).toMatchObject({ total: 20_000 });
    const v = await accountant.post(`/finance/bills/${r.body.data.id}/void`, { reason: 'Duplicate invoice' });
    expect(v.body.data.status).toBe('VOID');
    expect((await control()).ok).toBe(true);
  });
});

describe('phase 2: payroll', () => {
  let runId;
  it('employees are confidential to payroll roles', async () => {
    expect((await manager.get('/employees')).status).toBe(403);
    const a = await accountant.post('/employees', { staffNo: 'E001', firstName: 'Kwaku', lastName: 'Ansah', branchId, position: 'Loan officer', ghanaCard: 'GHA-123456789-0', ssnitNo: 'C123456789', basicSalary: '3000', allowances: [{ name: 'Transport', amount: '500', taxable: true }], deductions: [{ name: 'Staff loan', amount: '100' }] });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect((await accountant.post('/employees', { staffNo: 'E002', firstName: 'Ama', lastName: 'Pensioner', branchId, basicSalary: '1000', ssnitExempt: true })).status).toBe(201);
    expect((await accountant.post('/employees', { staffNo: 'E002', firstName: 'Dup', lastName: 'Licate', basicSalary: '1' })).status).toBe(409);
  });

  it('a monthly run computes PAYE and SSNIT, is approved by someone else and paid', async () => {
    const period = today().slice(0, 7);
    const r = await accountant.post('/finance/payroll', { period });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    runId = r.body.data.id;
    expect((await accountant.post('/finance/payroll', { period })).status).toBe(409);
    const run = (await accountant.get(`/finance/payroll/${runId}`)).body.data;
    const k = run.payslips.find((p) => p.employee.staffNo === 'E001');
    expect(k).toMatchObject({ gross: 350_000, ssnitEmployee: 16_500, ssnitEmployer: 39_000, taxable: 333_500, otherDeductions: 10_000 });
    expect(k.net).toBe(350_000 - 16_500 - k.paye - 10_000);
    expect((await accountant.post(`/finance/payroll/${runId}/approve`)).status).toBe(403);
    const ok = await admin.post(`/finance/payroll/${runId}/approve`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const tbNow = await tb();
    expect(tbNow.rows.find((x) => x.code === '2310')).toMatchObject({ credit: run.totalPaye });
    expect((await control()).ok).toBe(true);
    const paid = await accountant.post(`/finance/payroll/${runId}/pay`, { cashAccountId: bankGl.id });
    expect(paid.body.data.status).toBe('PAID');
    expect((await tb()).rows.find((x) => x.code === '2240')).toBeUndefined(); // net salaries payable cleared
    const pdf = await accountant.get(`/finance/payroll/${runId}/payslips.pdf`);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    const paye = await report('paye-return', `?payrollRunId=${runId}`);
    expect(paye.totals.paye).toBe(run.totalPaye);
    const ssnit = await report('ssnit-return', `?payrollRunId=${runId}`);
    expect(ssnit.rows).toHaveLength(1); // the exempt pensioner has no contributions
    expect(ssnit.totals.tier1 + ssnit.totals.tier2).toBe(16_500 + 39_000);
    expect((await manager.get(`/reports/paye-return?payrollRunId=${runId}`)).status).toBe(403);
  });
});

describe('phase 2: budgets, Bank of Ghana returns and export', () => {
  it('a budget is approved by a second person and compared with actuals', async () => {
    const yearStart = `${today().slice(0, 4)}-01-01`;
    const salaries = await acct('5010');
    const interest = await acct('4010');
    const b = await accountant.post('/finance/budgets', { name: 'Ledger Branch budget', yearStart, branchId, lines: [{ accountId: salaries.id, amounts: Array(12).fill('4000') }, { accountId: interest.id, amounts: Array(12).fill('2000') }] });
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    expect((await accountant.post(`/finance/budgets/${b.body.data.id}/approve`)).status).toBe(403);
    expect((await admin.post(`/finance/budgets/${b.body.data.id}/approve`)).body.data.status).toBe('APPROVED');
    expect((await accountant.put(`/finance/budgets/${b.body.data.id}`, { name: 'Changed', yearStart, lines: [] })).status).toBe(409);
    const va = (await accountant.get(`/finance/budgets/${b.body.data.id}/actual?through=${today()}`)).body.data;
    const months = Number(today().slice(5, 7));
    const sal = va.rows.find((r) => r.code === '5010');
    expect(sal.budget).toBe(400_000 * months);
    expect(sal.actual).toBeGreaterThan(0);
    expect(sal.variance).toBe(sal.budget - sal.actual);
    expect(va.rows.some((r) => r.code === '5080' && r.budget === 0 && r.actual > 0)).toBe(true); // unbudgeted spend shows
  });

  it('prudential returns come from the ledger and the loan book', async () => {
    const cls = await report('bog-loan-classification');
    expect(cls.rows.map((r) => r.class)).toEqual(['Current (0 days)', 'OLEM (1–30 days)', 'Substandard (31–60 days)', 'Doubtful (61–90 days)', 'Loss (over 90 days)']);
    const pru = await report('bog-prudential');
    expect(pru.rows.find((r) => r.item === 'Capital adequacy ratio').text).toMatch(/%$/);
    const big = await report('bog-large-exposures');
    expect(big.rows.length).toBeLessThanOrEqual(20);
  });

  it('the ledger exports for Xero and QuickBooks', async () => {
    const q = `from=${today()}&to=${today()}`;
    expect((await manager.get(`/finance/export?format=xero&${q}`)).status).toBe(403);
    const x = await accountant.get(`/finance/export?format=xero&${q}`);
    expect(x.headers['content-disposition']).toMatch(/xero-journals/);
    const lines = x.text.trim().split('\r\n');
    expect(lines[0]).toBe('*Narration,*Date,Description,*AccountCode,*TaxRate,*Amount,TrackingName1,TrackingOption1');
    const total = lines.slice(1).reduce((a, l) => a + Math.round(Number(l.match(/,(-?\d+\.\d{2}),Branch,/)[1]) * 100), 0);
    expect(total).toBe(0);
    const qb = await accountant.get(`/finance/export?format=quickbooks&${q}`);
    expect(qb.text.split('\r\n')[0]).toBe('Journal No,Journal Date,Account,Debits,Credits,Description,Location');
    const iif = await accountant.get(`/finance/export?format=iif&${q}`);
    expect(iif.text.startsWith('!TRNS\tTRNSTYPE')).toBe(true);
    const coa = await accountant.get('/finance/export?format=accounts');
    expect(coa.text).toMatch(/^Code,Name,Type/);
    const t = await tb();
    expect(t.totals.debit).toBe(t.totals.credit);
    expect((await control()).ok).toBe(true);
  });
});

// Last, so the totals checked by the earlier tests are not affected.
describe('correcting a booked loan', () => {
  it('correcting a loan\'s principal adjusts the portfolio, the cash paid out and the deducted fee; the ledger still agrees', async () => {
    const loan = await payUpfrontApproveDisburse(await newLoan('Corrie', '1000'));
    expect((await cashier.post(`/loans/${loan.id}/repayments`, { amount: '100', method: 'CASH' })).status).toBe(201);
    // Booked as GH₵1,000 but the customer was really given a GH₵800 loan.
    const pv = (await admin.post(`/loans/${loan.id}/correct/preview`, { principal: '800' })).body.data;
    expect(pv).toMatchObject({ preview: true, changed: ['principal'], paidOutChange: -19_600 });
    expect(pv.after.principal).toBe(80_000);
    const r = await admin.post(`/loans/${loan.id}/correct`, { principal: '800', reason: 'Approved and paid out as GHS 800; keyed as 1,000' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const corr = (await journalsFor('LOAN_CORRECTION'))[0];
    const lines = (await accountant.get(`/accounting/journals/${corr.id}`)).body.data.lines.map((x) => [x.account.code, x.debit, x.credit]);
    expect(lines).toEqual(expect.arrayContaining([['1200', 0, 20_000], [cashGl.code, 19_600, 0], ['4030', 400, 0]]));
    const after = (await officer.get(`/loans/${loan.id}`)).body.data;
    expect(after).toMatchObject({ principal: 80_000, netDisbursement: 78_400 });
    expect((await officer.get(`/loans/${loan.id}/ledger`)).body.data.at(-1).balanceAfter).toBe(after.totalOutstanding);
    const c = await control();
    expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });
});

describe('the yearly SikaDesk plan in the books', () => {
  it('is a prepayment: paid to Prepaid software subscription, a twelfth to the expense with each covered month; the Paystack charge to Bank charges', async () => {
    const svc = await import('../src/modules/vendor/vendor.service.js');
    const { GlAccount, Journal, JournalLine, VendorInvoice } = await import('../src/models/index.js');
    const env = (await import('../src/config/env.js')).default;
    const { Op } = await import('sequelize');
    const period = new Date().toISOString().slice(0, 7);
    const yearPeriod = `Y${period.replace('-', '')}`;
    const clean = async () => {
      await VendorInvoice.update({ coveredById: null }, { where: { coveredById: { [Op.ne]: null } } });
      await dropBills({ period: [period, yearPeriod] });
    };
    const lines = async (j) => (await JournalLine.findAll({ where: { journalId: j.id }, include: [{ model: GlAccount, as: 'account' }] })).map((l) => ({ key: l.account.systemKey, debit: Number(l.debit), credit: Number(l.credit) }));
    await clean();
    Object.assign(env, { PAYSTACK_SECRET_KEY: 'sk_test_0123456789abcdef', PAYSTACK_CHARGE_PCT: 1.95, PAYSTACK_EMAIL: 'accounts@company.com' });
    const ps = await fakePaystack();
    try {
      const y = (await admin.post('/vendor/year')).body.data;
      expect(y.amount).toBeGreaterThan(0);
      // Before paying: the dashboard and the invoice show Paystack's charge on top, so the vendor receives the whole bill.
      expect((await manager.get('/vendor/due')).body.data.vendor.chargePct).toBe(1.95);
      const { vendorInvoicePdf } = await import('../src/modules/vendor/invoice-pdf.js');
      const drawn = [];
      const doc = new Proxy({}, { get(_, k) {
        if (k === 'page') return { width: 595, height: 842, margins: { left: 40, right: 40, top: 40, bottom: 40 } };
        if (k === 'x' || k === 'y') return 100;
        if (k === 'heightOfString' || k === 'widthOfString') return () => 10;
        return (...args) => { if (k === 'text') drawn.push(String(args[0])); return doc; };
      }, set: () => true });
      vendorInvoicePdf(doc, await svc.invoiceDetail(y.id), {});
      const toPay = Math.ceil(y.amount / (1 - 0.0195));
      expect(drawn).toEqual(expect.arrayContaining(['Total to pay through Paystack', 'Paystack charge (1.95%)']));
      expect(drawn.some((t) => t.includes(`Paystack's charge of`))).toBe(true);
      expect(drawn.join(' ')).toContain((toPay / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 }));
      const started = (await admin.post(`/vendor/bills/${y.id}/paystack`)).body.data;
      ps.pay(started.reference);
      expect((await admin.post('/vendor/payments/check', { reference: started.reference })).body.data.bill.status).toBe('PAID');
      const paid = await Journal.findOne({ where: { sourceType: 'VENDOR', sourceId: String(y.id) } });
      // The plan paid ahead, Paystack's charge an expense; the wallet pays both.
      expect(await lines(paid)).toEqual(expect.arrayContaining([{ key: 'PREPAID_SOFTWARE', debit: y.amount, credit: 0 }, { key: 'BANK_CHARGES', debit: started.charge, credit: 0 }, expect.objectContaining({ key: 'MOMO', credit: y.amount + started.charge })]));
      expect(started.charge).toBeGreaterThan(0);

      const month = await svc.raiseInvoice(period);
      const share = await Journal.findOne({ where: { sourceType: 'VENDOR_PREPAID', sourceId: String(month.id) } });
      const each = Math.round(y.amount / 12);
      expect(await lines(share)).toEqual(expect.arrayContaining([{ key: 'SOFTWARE_SUBSCRIPTION', debit: each, credit: 0 }, { key: 'PREPAID_SOFTWARE', debit: 0, credit: each }]));

      // The Software vendor report: the yearly plan paid ahead, what is left of it, and the months it covers.
      const rep = (await admin.get('/reports/software-vendor?format=json')).body.data;
      expect(rep.rows.find((r) => r.invoiceNo === y.invoiceNo)).toMatchObject({ total: y.amount, charge: started.charge, status: 'Paid', receiptNo: `Paystack ${started.reference}` });
      expect(rep.summary.find((x) => x.label.startsWith('Prepaid')).value).toBe(y.amount - each);
      expect(rep.summary.find((x) => x.label === 'Paystack charges in the period').value).toBeGreaterThanOrEqual(started.charge);
      expect(rep.summary.find((x) => x.label === 'Yearly plan covers').value).not.toMatch(/waiting/);
      expect((await admin.get('/reports/software-vendor?format=pdf')).status).toBe(200);
      expect((await admin.get('/reports/software-vendor?format=xlsx')).status).toBe(200);
      expect((await manager.get('/reports/software-vendor?format=json')).status).toBe(403);
      // In the cash flow statement the yearly plan is an expense paid, not "other".
      const cf = (await accountant.get('/reports/cash-flow?format=json')).body.data;
      expect(cf.rows.some((r) => r.name === 'Other operating cash')).toBe(false);

      const c = await control();
      expect(c.ok, JSON.stringify(c.checks)).toBe(true);
    } finally {
      for (const k of ['PAYSTACK_SECRET_KEY', 'PAYSTACK_CHARGE_PCT', 'PAYSTACK_EMAIL']) delete env[k];
      ps.off();
      await clean();
    }
  });
});
