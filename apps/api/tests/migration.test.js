/** Bringing data over from the previous system: customers, savings balances and loans in progress. */
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { today } from '../src/lib/time.js';
import { Loan, LoanSchedule } from '../src/models/index.js';
import { postJournal, systemAccount } from '../src/modules/accounting/gl.service.js';
import { recalcFlatLoans } from '../src/modules/loans/recalc.service.js';
import { api, as, login } from './helpers.js';

const PASS = 'Import-pass-2026';
let admin, manager;
const T = today();
const upload = (kind, mode, body, name) => api().post(`/api/v1/migration/${kind}?mode=${mode}`).set('Authorization', admin.token).attach('file', Buffer.from(body), name);
const csv = (rows) => rows.map((r) => r.join(',')).join('\n');

/** The ledger agrees with the loan and savings records (once the books are open). */
const expectBooksAgree = async () => {
  const c = (await admin.get('/accounting/status')).body.data.control;
  if (c.open) expect(c.ok, JSON.stringify(c.checks)).toBe(true);
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  const b = (await admin.post('/branches', { code: 'MIG', name: 'Migrated Branch' })).body.data.id;
  const r = await admin.post('/users', { mustChangePassword: false, name: 'Mira Manager', email: 'm.manager@test.local', role: 'BRANCH_MANAGER', branchId: b, password: PASS });
  expect(r.status).toBe(201);
  manager = as(await login('m.manager@test.local', PASS));
  await admin.post('/users', { mustChangePassword: false, name: 'Moses Officer', email: 'm.officer@test.local', role: 'LOAN_OFFICER', branchId: b, password: PASS });
  const p = await admin.post('/products', { code: 'MIG-W', name: 'Migrated Weekly', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 2, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN', requireGuarantor: false, defaultDpdThreshold: 30 });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
});

describe('templates and access', () => {
  it('only an administrator imports; templates come as Excel with the expected headings', async () => {
    expect((await manager.get('/migration/status')).status).toBe(403);
    const status = (await admin.get('/migration/status')).body.data;
    expect(Object.keys(status.templates)).toEqual(['customers', 'savings', 'loans', 'payments']);
    const x = await api().get('/api/v1/migration/templates/loans').set('Authorization', admin.token).buffer(true).parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body);
    expect(wb.worksheets[0].getRow(1).values.slice(1, 4)).toEqual(['Old loan number *', 'Old customer ID *', 'Product code *']);
    expect(wb.worksheets[1].name).toBe('How to fill');
  });
});

describe('customers', () => {
  const head = ['Old customer ID', 'First name', 'Last name', 'Phone', 'Branch code', 'Loan officer email', 'KYC verified', 'Date of birth'];
  it('a file with any error saves nothing and lists the problems by row', async () => {
    const r = await upload('customers', 'import', csv([head, ['OLD-1', 'Akosua', 'Boateng', '0244000001', 'MIG', 'm.officer@test.local', 'yes', '12/04/1985'], ['OLD-2', 'Kofi', 'Asare', '0244000002', 'NOPE', '', '', ''], ['OLD-1', 'Dup', 'Licate', '0244000003', 'MIG', '', '', '']]), 'customers.csv');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ committed: false, errors: 2, ok: 1 });
    expect(r.body.data.rows.find((x) => x.row === 3).errors[0]).toMatch(/Unknown branch code "NOPE"/);
    expect(r.body.data.rows.find((x) => x.row === 4).errors[0]).toMatch(/appears twice/);
    expect((await admin.get('/customers?q=Boateng')).body.data).toHaveLength(0);
  });

  it('a clean file is imported; importing it again is refused', async () => {
    const file = csv([head, ['OLD-1', 'Akosua', 'Boateng', '0244000001', 'MIG', 'm.officer@test.local', 'yes', '12/04/1985'], ['OLD-2', 'Kofi', 'Asare', '0244000002', 'mig', '', '', ''], ['OLD-3', 'Esi', 'Owusu', '0244000003', 'MIG', '', '', '']]);
    const check = await upload('customers', 'check', file, 'customers.csv');
    expect(check.body.data).toMatchObject({ committed: false, errors: 0, ok: 3 });
    expect((await admin.get('/customers?q=Boateng')).body.data).toHaveLength(0); // checking saves nothing
    const r = await upload('customers', 'import', file, 'customers.csv');
    expect(r.body.data).toMatchObject({ committed: true, ok: 3 });
    const c = (await admin.get('/customers?q=Boateng')).body.data[0];
    expect(c).toMatchObject({ kycStatus: 'VERIFIED', dateOfBirth: '1985-04-12', officer: { name: 'Moses Officer' } });
    expect((await upload('customers', 'import', file, 'customers.csv')).body.data.rows[0].errors[0]).toMatch(/already been imported/);
  });

  it('a Ghana Card number already registered, or twice in the file, is refused', async () => {
    const h = [...head, 'ID number'];
    const first = csv([h, ['OLD-10', 'Yaa', 'Card', '0244000010', 'MIG', '', '', '', 'GHA-700000010-1']]);
    expect((await upload('customers', 'import', first, 'customers.csv')).body.data).toMatchObject({ committed: true, ok: 1 });
    const r = await upload('customers', 'check', csv([h, ['OLD-11', 'Yaw', 'Card', '0244000011', 'MIG', '', '', '', 'gha-700000010-1'], ['OLD-12', 'Abla', 'Card', '0244000012', 'MIG', '', '', '', 'GHA-700000012-1'], ['OLD-13', 'Abla', 'Twice', '0244000013', 'MIG', '', '', '', 'GHA-700000012-1']]), 'customers.csv');
    expect(r.body.data).toMatchObject({ errors: 2, ok: 1 });
    expect(r.body.data.rows.find((x) => x.row === 2).errors[0]).toMatch(/GHA-700000010-1 is already registered to Yaa Card/);
    expect(r.body.data.rows.find((x) => x.row === 4).errors[0]).toMatch(/appears twice in the file/);
  });
});

describe('savings balances (from Excel)', () => {
  it('opens savings accounts with the balance brought forward', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Savings');
    ws.addRow(['Old customer ID *', 'Savings balance *']);
    ws.addRow(['OLD-1', 500]);
    ws.addRow(['OLD-2', '1,250.50']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const r = await upload('savings', 'import', buf, 'savings.xlsx');
    expect(r.body.data, JSON.stringify(r.body)).toMatchObject({ committed: true, ok: 2 });
    expect(r.body.data.totals[0]).toMatchObject({ branch: 'Migrated Branch', rows: 2, amount: 175_050 });
    const c = (await admin.get('/customers?q=Boateng')).body.data[0];
    const acc = (await admin.get(`/accounts?type=SAVINGS&customerId=${c.id}`)).body.data[0];
    expect(acc.balance).toBe(50_000);
    expect((await upload('savings', 'import', buf, 'savings.xlsx')).body.data.errors).toBe(2); // already has a balance
  });
});

describe('loans in progress', () => {
  const head = ['Old loan number', 'Old customer ID', 'Product code', 'Amount disbursed', 'Disbursement date', 'Repayment frequency', 'Number of instalments', 'Amount repaid so far', 'Balance still owed', 'Penalties owed', 'Cash collateral held'];
  const disbursed = addDays(T, -70); // ten weeks ago: about ten instalments due
  let loanId;

  it('impossible balances are refused with a reason', async () => {
    const r = await upload('loans', 'check', csv([head, ['L-9', 'OLD-3', 'MIG-W', '1000', disbursed, 'WEEKLY', '12', '1200', '', '', ''], ['L-8', 'OLD-3', 'MIG-W', '1000', disbursed, 'WEEKLY', '12', '', '5000', '', ''], ['L-7', 'OLD-9', 'XXX', '1000', disbursed, 'FORTNIGHT', '12', '', '', '', '']]), 'loans.csv');
    const errs = Object.fromEntries(r.body.data.rows.map((x) => [x.ref, x.errors.join(' | ')]));
    expect(errs['L-9']).toMatch(/fully repaid/);
    expect(errs['L-8']).toMatch(/more than the loan's total repayable/);
    expect(errs['L-7']).toMatch(/No customer "OLD-9".*Unknown product code "XXX".*Frequency "FORTNIGHT"/);
  });

  it('rebuilds the schedule, applies what was repaid and works out the arrears', async () => {
    const r = await upload('loans', 'import', csv([head, ['L-100', 'OLD-1', 'MIG-W', '1000', disbursed, 'WEEKLY', '12', '300', '', '15', '100'], ['L-101', 'OLD-2', 'MIG-W', '600', disbursed, 'WEEKLY', '12', '', '400', '', '']]), 'loans.csv');
    expect(r.body.data, JSON.stringify(r.body.data.rows)).toMatchObject({ committed: true, ok: 2 });
    const c = (await admin.get('/customers?q=Boateng')).body.data[0];
    const loan = (await admin.get(`/loans?customerId=${c.id}`)).body.data[0];
    loanId = loan.id;
    const l = (await admin.get(`/loans/${loanId}`)).body.data;
    // 1,000 + 20% flat = 1,200 repayable; 300 repaid; 15 penalties owed.
    expect(l).toMatchObject({ status: 'ACTIVE', externalRef: 'L-100', disbursementMethod: 'MIGRATED', totalRepayable: 120_000, totalPaid: 30_000, totalOutstanding: 91_500, penaltyOutstanding: 1_500 });
    expect(l.arrearsAmount).toBeGreaterThan(0);
    expect(l.daysPastDue).toBeGreaterThan(0);
    expect(l.upfront).toMatchObject({ collateralHeld: 10_000 });
    const ledger = (await admin.get(`/loans/${loanId}/ledger`)).body.data;
    expect(ledger.map((t) => [t.type, t.amount])).toEqual([['BALANCE_BROUGHT_FORWARD', 91_500]]);
    const sav = (await admin.get(`/accounts?type=SAVINGS&customerId=${c.id}`)).body.data[0];
    expect(sav).toMatchObject({ balance: 50_000, collateralHeld: 10_000, available: 40_000 });
    const other = (await admin.get(`/loans/${(await admin.get('/loans?q=Asare')).body.data[0].id}`)).body.data;
    expect(other).toMatchObject({ totalRepayable: 72_000, totalOutstanding: 40_000, totalPaid: 32_000 });
  });

  it('later payments and their reversal keep what was repaid in the old system', async () => {
    const pay = await admin.post(`/loans/${loanId}/repayments`, { amount: '100', method: 'CASH' });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    expect((await admin.get(`/loans/${loanId}`)).body.data.totalPaid).toBe(40_000);
    expect((await admin.post(`/repayments/${pay.body.data.id}/reverse`, { reason: 'Posted to the wrong loan' })).status).toBe(200);
    const l = (await admin.get(`/loans/${loanId}`)).body.data;
    expect(l).toMatchObject({ totalPaid: 30_000, totalOutstanding: 91_500 });
    const sched = (await admin.get(`/loans/${loanId}/schedule`)).body.data;
    expect(sched.reduce((a, s) => a + s.principalPaid + s.interestPaid, 0)).toBe(30_000);
  });

  it('the ledger still matches the loan and savings records', async () => {
    const c = (await admin.get('/accounting/status')).body.data.control;
    if (c.open) expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });
});

describe('payment history from the old system', () => {
  const head = ['Old loan number', 'Payment date', 'Amount paid', 'Old receipt number', 'Method'];
  const disbursed = addDays(T, -70);
  let loanId;

  it('lists the payments repaid before the import one by one; they never add to it', async () => {
    loanId = (await admin.get('/loans?q=L-100')).body.data.find((l) => l.externalRef === 'L-100')?.id ?? (await admin.get(`/loans?customerId=${(await admin.get('/customers?q=Boateng')).body.data[0].id}`)).body.data.find((l) => l.externalRef === 'L-100').id;
    const bad = await upload('payments', 'check', csv([head, ['L-100', addDays(disbursed, 7), '200', 'R-1', 'CASH'], ['L-100', addDays(disbursed, 14), '150', 'R-2', 'CASH'], ['L-100', addDays(T, 1), '10', 'R-3', ''], ['L-999', addDays(disbursed, 7), '10', '', '']]), 'payments.csv');
    const errs = bad.body.data.rows.filter((x) => x.errors).map((x) => [x.row, x.errors.join(' | ')]);
    expect(errs.map(([n]) => n)).toEqual([3, 4, 5]);
    expect(errs[0][1]).toMatch(/add up to more than the 300\.00/);
    expect(errs[1][1]).toMatch(/after the loan was imported/);
    expect(errs[2][1]).toMatch(/No imported loan "L-999"/);

    const file = csv([head, ['L-100', addDays(disbursed, 7), '100', 'R-1', 'Cash'], ['L-100', addDays(disbursed, 14), '100', 'R-2', 'momo']]);
    const r = await upload('payments', 'import', file, 'payments.csv');
    expect(r.body.data, JSON.stringify(r.body.data.rows)).toMatchObject({ committed: true, ok: 2 });
    expect((await upload('payments', 'check', file, 'payments.csv')).body.data.rows[0].errors[0]).toMatch(/already been imported/);

    // Balances are untouched.
    const l = (await admin.get(`/loans/${loanId}`)).body.data;
    expect(l).toMatchObject({ totalPaid: 30_000, totalOutstanding: 91_500 });
    const p = (await admin.get(`/loans/${loanId}/prior-payments`)).body.data;
    expect(p).toMatchObject({ migrated: true, amountPaid: 30_000, importedOn: T });
    expect(p.rows.map((x) => [x.paymentDate, x.amount, x.reference, x.method])).toEqual([[addDays(disbursed, 7), 10_000, 'R-1', 'CASH'], [addDays(disbursed, 14), 10_000, 'R-2', 'MOMO']]);
    for (const x of p.rows) expect(x.principalPaid + x.interestPaid + x.chargesPaid).toBe(10_000);
    expect(p.unitemised).toMatchObject({ amount: 10_000, paymentDate: T });
  });

  it('a wrongly recorded old payment is reversed: the customer owes it again and the ledger follows', async () => {
    const p = (await admin.get(`/loans/${loanId}/prior-payments`)).body.data;
    const wrong = p.rows.find((x) => x.reference === 'R-2');
    expect((await admin.post(`/loans/${loanId}/prior-payments/${wrong.id}/reverse`, { reason: 'no' })).status).toBe(422);
    const r = await admin.post(`/loans/${loanId}/prior-payments/${wrong.id}/reverse`, { reason: 'Paid by another customer in the old system' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.rows.find((x) => x.id === wrong.id)).toMatchObject({ reversed: true, reversalReason: 'Paid by another customer in the old system' });
    expect(r.body.data).toMatchObject({ amountPaid: 20_000, unitemised: { amount: 10_000 } });
    const l = (await admin.get(`/loans/${loanId}`)).body.data;
    expect(l).toMatchObject({ totalPaid: 20_000, totalOutstanding: 101_500, penaltyOutstanding: 1_500 });
    expect(l.terms.migration.amountPaid).toBe(20_000);
    const sched = (await admin.get(`/loans/${loanId}/schedule`)).body.data;
    expect(sched.reduce((a, s) => a + s.principalPaid + s.interestPaid + s.chargesPaid, 0)).toBe(20_000);
    const last = (await admin.get(`/loans/${loanId}/ledger`)).body.data.at(-1);
    expect(last).toMatchObject({ type: 'BALANCE_BROUGHT_FORWARD', direction: 'DEBIT', amount: 10_000, balanceAfter: 101_500 });
    expect(last.narration).toMatch(/Previous-system payment of .* reversed: Paid by another customer/);
    expect((await admin.post(`/loans/${loanId}/prior-payments/${wrong.id}/reverse`, { reason: 'Second time round' })).status).toBe(409);
    const audit = (await admin.get(`/audit?entityType=Loan&entityId=${loanId}`)).body.data;
    expect(audit.some((a) => a.action === 'loan.prior_payment_reverse')).toBe(true);
    const c = (await admin.get('/accounting/status')).body.data.control;
    if (c.open) expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });

  it('a correction cannot leave less repaid before the import than the old payments listed', async () => {
    // Keeping the 1,000 owed at import on a 900 loan (1,080 repayable) would leave 80 repaid, under the 100 listed.
    const r = await admin.post(`/loans/${loanId}/correct/preview`, { principal: '900', migrationBasis: 'OWED' });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/old system's payments listed for this loan add up to/);
  });
});

describe('imported rates entered as fractions (0.2 instead of 20)', () => {
  it('lists them and corrects each: amount repaid kept, or balance owed kept; penalties stay as imported', async () => {
    const head = ['Old loan number', 'Old customer ID', 'Product code', 'Amount disbursed', 'Disbursement date', 'Repayment frequency', 'Number of instalments', 'Interest rate %', 'Amount repaid so far', 'Balance still owed', 'Penalties owed'];
    const disbursed = addDays(T, -70);
    const r = await upload('loans', 'import', csv([head, ['L-200', 'OLD-1', 'MIG-W', '1000', disbursed, 'WEEKLY', '12', '0.2', '300', '', '15'], ['L-201', 'OLD-2', 'MIG-W', '600', disbursed, 'WEEKLY', '12', '0.2', '', '400', '']]), 'loans.csv');
    expect(r.body.data, JSON.stringify(r.body.data.rows)).toMatchObject({ committed: true, ok: 2 });

    const list = (await admin.get('/migration/rate-fix')).body.data;
    const a = list.rows.find((x) => x.externalRef === 'L-200');
    const b = list.rows.find((x) => x.externalRef === 'L-201');
    expect(a).toMatchObject({ rate: 0.2, newRate: 20, repayable: 100_200, newRepayable: 120_000 });
    expect(b).toMatchObject({ rate: 0.2, newRate: 20, repayable: 60_120, newRepayable: 72_000, balanceIfOwedKept: b.balance });
    expect(a.balanceIfPaidKept).toBe(a.balance + 19_800);
    expect((await manager.get('/migration/rate-fix')).status).toBe(403);
    const before = { a: (await admin.get(`/loans/${a.id}`)).body.data, b: (await admin.get(`/loans/${b.id}`)).body.data };

    // L-200 was imported with the amount repaid; L-201 with the balance owed.
    const fixA = (await admin.post('/migration/rate-fix', { loanIds: [a.id], basis: 'PAID', reason: 'Achimota upload: rates as fractions' })).body.data;
    const fixB = (await admin.post('/migration/rate-fix', { loanIds: [b.id], basis: 'OWED', reason: 'Achimota upload: rates as fractions' })).body.data;
    expect(fixA).toMatchObject({ fixed: 1, failed: 0 });
    expect(fixB).toMatchObject({ fixed: 1, failed: 0 });
    const A = (await admin.get(`/loans/${a.id}`)).body.data;
    const B = (await admin.get(`/loans/${b.id}`)).body.data;
    expect(A).toMatchObject({ totalRepayable: 120_000, totalOutstanding: before.a.totalOutstanding + 19_800, penaltyOutstanding: before.a.penaltyOutstanding });
    expect(Number(A.ratePct)).toBe(20);
    expect(B).toMatchObject({ totalRepayable: 72_000, totalOutstanding: before.b.totalOutstanding });
    expect(B.terms.migration.amountPaid).toBe(32_000); // 720 - 400 owed at import
    for (const L of [A, B]) expect((await admin.get(`/loans/${L.id}/ledger`)).body.data.at(-1).balanceAfter).toBe(L.totalOutstanding);
    // Fixed loans are no longer listed, and can't be multiplied twice.
    const after = (await admin.get('/migration/rate-fix')).body.data.rows.map((x) => x.id);
    expect(after).not.toContain(a.id);
    expect((await admin.post('/migration/rate-fix', { loanIds: [a.id], basis: 'PAID', reason: 'Trying a second time' })).body.data).toMatchObject({ fixed: 0, failed: 1 });
    // What was repaid before the import splits differently at the right rate: the ledger follows.
    await expectBooksAgree();
  });
});

describe('a rate fixed with the balance kept when the upload gave the amount repaid', () => {
  it('Correct loan sets what was repaid before the import back to the uploaded figure', async () => {
    const head = ['Old loan number', 'Old customer ID', 'Product code', 'Amount disbursed', 'Disbursement date', 'Repayment frequency', 'Number of instalments', 'Interest rate %', 'Amount repaid so far'];
    const r = await upload('loans', 'import', csv([head, ['L-300', 'OLD-1', 'MIG-W', '1000', addDays(T, -70), 'WEEKLY', '12', '0.2', '300']]), 'loans.csv');
    expect(r.body.data, JSON.stringify(r.body.data.rows)).toMatchObject({ committed: true, ok: 1 });
    const id = (await admin.get('/migration/rate-fix')).body.data.rows.find((x) => x.externalRef === 'L-300').id;
    // The wrong choice: balance owed kept, so the 198 of extra interest counts as already repaid.
    expect((await admin.post('/migration/rate-fix', { loanIds: [id], basis: 'OWED', reason: 'Achimota upload: rates as fractions' })).body.data).toMatchObject({ fixed: 1 });
    await expectBooksAgree();
    expect((await admin.get(`/loans/${id}`)).body.data.terms.migration.amountPaid).toBe(49_800);

    expect((await admin.post(`/loans/${id}/correct/preview`, { paidBeforeImport: '300', migrationBasis: 'OWED' })).status).toBe(400);
    const pv = (await admin.post(`/loans/${id}/correct/preview`, { paidBeforeImport: '300' })).body.data;
    expect(pv).toMatchObject({ changed: ['paidBeforeImport'], paidBeforeImport: { before: 49_800, after: 30_000 } });
    const fix = await admin.post(`/loans/${id}/correct`, { paidBeforeImport: '300', reason: 'Upload gave the amount repaid: 300' });
    expect(fix.status, JSON.stringify(fix.body)).toBe(200);
    const l = (await admin.get(`/loans/${id}`)).body.data;
    expect(l).toMatchObject({ totalRepayable: 120_000, totalPaid: 30_000, totalOutstanding: 90_000 });
    expect(l.terms.migration.amountPaid).toBe(30_000);
    expect((await admin.get(`/loans/${id}/ledger`)).body.data.at(-1).balanceAfter).toBe(90_000);
    const sched = (await admin.get(`/loans/${id}/schedule`)).body.data;
    expect(sched.reduce((a, s) => a + s.principalPaid + s.interestPaid, 0)).toBe(30_000);
    await expectBooksAgree();
    // Only for loans brought over from the old system.
    const native = (await admin.get('/loans?status=ACTIVE')).body.data.find((x) => !x.migratedAt);
    if (native) expect((await admin.post(`/loans/${native.id}/correct/preview`, { paidBeforeImport: '10' })).status).toBe(400);
  });

  it('equal instalments on a loan brought over: the ledger follows what was repaid before the import', async () => {
    const l = (await admin.get('/loans?status=ACTIVE')).body.data.find((x) => x.externalRef === 'L-300');
    // As an old uneven split had it: 50 pesewas of the first instalment were interest rather than principal.
    const [first] = await LoanSchedule.findAll({ where: { loanId: l.id }, order: [['instalmentNo', 'ASC']] });
    await first.update({ principalDue: first.principalDue - 50, interestDue: first.interestDue + 50, principalPaid: first.principalPaid - 50, interestPaid: first.interestPaid + 50 });
    await LoanSchedule.increment({ principalDue: 50, interestDue: -50 }, { where: { loanId: l.id, instalmentNo: 12 } });
    await Loan.increment({ principalOutstanding: 50, interestOutstanding: -50 }, { where: { id: l.id } });
    await postJournal({ date: T, branchId: l.branchId, sourceType: 'LOAN_CORRECTION', sourceId: l.id, narration: 'Uneven split', lines: [{ account: await systemAccount('LOAN_PORTFOLIO'), debit: 50 }, { account: await systemAccount('OPENING_BALANCE'), credit: 50 }] });
    await expectBooksAgree();

    const done = await recalcFlatLoans({ apply: true, log: () => {} });
    expect(done.changed.map((x) => x.loanNo)).toContain(l.loanNo);
    const now = await LoanSchedule.findOne({ where: { loanId: l.id, instalmentNo: 1 } });
    expect(now.principalPaid).toBe(first.principalPaid + 50);
    await expectBooksAgree();
  });
});
