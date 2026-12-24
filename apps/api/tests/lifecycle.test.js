import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, displayDate, firstPaymentDate, isBusinessDay } from '@mc/shared';
import ExcelJS from 'exceljs';
import { today } from '../src/lib/time.js';
import { Loan, sequelize } from '../src/models/index.js';
import { api, as, login } from './helpers.js';

const ADMIN = { email: 'admin@microcredit.local', password: 'Admin@12345' };
const PASS = 'Passw0rd!123';
let admin, manager, officer, officer2, cashier, auditor;
let branchId, productId, customerId, guarantorId, loanId, lastRepaymentId, bankAccountId;

const T = today();
const disbDate = addMonths(T, -5); // far enough back for every instalment but the last to be overdue

beforeAll(async () => {
  admin = as(await login(ADMIN.email, ADMIN.password));
  const b = await admin.post('/branches', { code: 'KSI', name: 'Kumasi Branch', phone: '0322000000' });
  expect(b.status).toBe(201);
  branchId = b.body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Ama Manager', 'manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Kofi Officer', 'officer@test.local', 'LOAN_OFFICER');
  officer2 = await mk('Yaw Officer', 'officer2@test.local', 'LOAN_OFFICER');
  cashier = await mk('Esi Cashier', 'cashier@test.local', 'CASHIER');
  const a = await admin.post('/users', { mustChangePassword: false, name: 'Audrey Auditor', email: 'auditor@test.local', role: 'AUDITOR', password: PASS });
  expect(a.status).toBe(201);
  auditor = as(await login('auditor@test.local', PASS));
});

describe('credit product', () => {
  it('admin creates a flat-rate monthly product with charges and penalty', async () => {
    const r = await admin.post('/products', {
      code: 'TEST-M',
      name: 'Test Monthly',
      minPrincipal: '100',
      maxPrincipal: '10000',
      minInstalments: 1,
      maxInstalments: 12,
      frequencies: ['MONTHLY', 'WEEKLY'],
      ratePct: '10',
      rateBasis: 'PER_MONTH',
      penaltyMode: 'FIXED_ONCE',
      penaltyAmount: '20',
      penaltyGraceDays: 3,
      defaultDpdThreshold: 30,
      requireGuarantor: true,
      charges: [{ code: 'PROC', name: 'Processing fee', calcType: 'PERCENT', ratePct: '2', timing: 'UPFRONT_DEDUCTED' }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.charges).toHaveLength(1);
    productId = r.body.data.id;
  });

  it('officers cannot manage products', async () => {
    const r = await officer.put(`/products/${productId}`, { name: 'Hacked' });
    expect(r.status).toBe(403);
  });
});

describe('customer', () => {
  it('officer registers a customer with a guarantor and savings account', async () => {
    const r = await officer.post('/customers', {
      branchId,
      firstName: 'Akosua',
      lastName: 'Mensah',
      gender: 'FEMALE',
      phone: '0244123456',
      idNumber: 'GHA-123456789-0',
      occupation: 'Trader',
      monthlyIncome: '2500.00',
      openSavings: true,
      guarantors: [{ name: 'Kwame Mensah', phone: '0201234567', relationship: 'Brother' }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    customerId = r.body.data.id;
    expect(r.body.data.customerNo).toMatch(/^CUS\d{6}$/);
    const detail = await officer.get(`/customers/${customerId}`);
    guarantorId = detail.body.data.guarantors[0].id;
    expect(detail.body.data.accounts[0].type).toBe('SAVINGS');
    expect(detail.body.data.officer.name).toBe('Kofi Officer');
  });

  it('another officer cannot see the customer', async () => {
    expect((await officer2.get(`/customers/${customerId}`)).status).toBe(403);
  });
});

describe('loan lifecycle', () => {
  it('previews the schedule without saving', async () => {
    const r = await officer.post('/loans/preview-schedule', { productId, principal: '1000', instalments: 3, frequency: 'MONTHLY', disbursementDate: disbDate });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.totals.interest).toBe(300_00);
    expect(r.body.data.rows.map((x) => x.totalDue)).toEqual([433_33, 433_33, 433_34]);
    expect(r.body.data.netDisbursement).toBe(980_00);
    expect(r.body.data.rows.every((x) => x.dueDate > disbDate)).toBe(true);
  });

  it('rejects terms outside the product limits and missing guarantor', async () => {
    const base = { customerId, productId, instalments: 3, frequency: 'MONTHLY', guarantorId };
    expect((await officer.post('/loans', { ...base, principal: '50' })).status).toBe(400);
    expect((await officer.post('/loans', { ...base, principal: '1000', frequency: 'DAILY' })).status).toBe(400);
    expect((await officer.post('/loans', { ...base, principal: '1000', guarantorId: undefined })).status).toBe(400);
  });

  it('whoever submits an application cannot approve or reject it, even a manager', async () => {
    const r = await manager.post('/loans', { customerId, productId, principal: '1000', instalments: 3, frequency: 'MONTHLY', guarantorId });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const own = r.body.data.id;
    for (const action of ['approve', 'reject']) {
      const res = await manager.post(`/loans/${own}/${action}`, { notes: 'Self check' });
      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/someone other than the person who captured it/);
    }
    expect((await manager.get(`/loans/${own}`)).body.data.status).toBe('PENDING');
    const rej = await admin.post(`/loans/${own}/reject`, { notes: 'Test application' });
    expect(rej.status, JSON.stringify(rej.body)).toBe(200);
  });

  it('officer applies; maker-checker approval by manager', async () => {
    const r = await officer.post('/loans', { customerId, productId, principal: '1000', instalments: 3, frequency: 'MONTHLY', guarantorId, purpose: 'Stock' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    loanId = r.body.data.id;
    expect(r.body.data.status).toBe('PENDING');
    expect((await officer.get(`/loans/${loanId}/statement`)).status).toBe(400); // not paid out: no statement yet
    expect((await officer.post(`/loans/${loanId}/approve`)).status).toBe(403); // no permission
    const ok = await manager.post(`/loans/${loanId}/approve`, { notes: 'Good history' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.status).toBe('APPROVED');
  });

  it('admin registers a company bank account; others cannot', async () => {
    const body = { bankName: 'GCB Bank', bankBranch: 'High Street', accountName: 'Micro Credit Ltd — Disbursement', accountNumber: '1011130012345' };
    expect((await manager.post('/bank-accounts', body)).status).toBe(403);
    const r = await admin.post('/bank-accounts', body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    bankAccountId = r.body.data.id;
    expect((await cashier.get('/bank-accounts')).body.data.map((b) => b.id)).toContain(bankAccountId);
  });

  it('cashier disburses by cheque (backdated) — cheque, schedule, account and ledger are created', async () => {
    await Loan.update({ applicationDate: disbDate }, { where: { id: loanId } }); // simulate an older application
    const base = { disbursementDate: disbDate, method: 'CHEQUE' };
    // Backdated by five months, so a branch manager records it (staff are limited to 3 days).
    expect((await cashier.post(`/loans/${loanId}/disburse`, { ...base, bankAccountId, cheque: { number: '000123' } })).status).toBe(403);
    expect((await manager.post(`/loans/${loanId}/disburse`, { ...base, cheque: { number: '000123' } })).status).toBe(400); // no bank account
    expect((await manager.post(`/loans/${loanId}/disburse`, { ...base, bankAccountId })).status).toBe(400); // no cheque number
    const r = await manager.post(`/loans/${loanId}/disburse`, { ...base, bankAccountId, cheque: { number: '000123' } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.status).toBe('ACTIVE');
    expect(r.body.data.cheques[0]).toMatchObject({ chequeNumber: '000123', chequeDate: disbDate, payeeName: 'Akosua Mensah', amount: 980_00 });
    expect(r.body.data.disbursementBankAccount.bankName).toBe('GCB Bank');
    expect(r.body.data.netDisbursement).toBe(980_00);
    expect(r.body.data.totalRepayable).toBe(1300_00);

    const sched = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    expect(sched).toHaveLength(3);
    const cal = (await admin.get('/calendar/holidays')).body.data;
    for (const s of sched) expect(isBusinessDay(s.dueDate, { weekendDays: [0, 6], holidays: cal })).toBe(true);

    const ledger = (await officer.get(`/loans/${loanId}/ledger`)).body.data;
    expect(ledger.map((t) => t.type)).toEqual(['DISBURSEMENT', 'INTEREST', 'FEE', 'FEE_PAYMENT']);
    expect(ledger[0].narration).toContain('cheque 000123');
    expect(ledger.at(-1).balanceAfter).toBe(1300_00);
  });

  it('a cheque number cannot be issued twice from the same account; cheques report lists it', async () => {
    const app = await officer.post('/loans', { customerId, productId, principal: '500', instalments: 2, frequency: 'MONTHLY', guarantorId });
    const id2 = app.body.data.id;
    await manager.post(`/loans/${id2}/approve`);
    const dup = await cashier.post(`/loans/${id2}/disburse`, { method: 'CHEQUE', bankAccountId, cheque: { number: '000123' } });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_CHEQUE');
    const okDisb = await cashier.post(`/loans/${id2}/disburse`, { method: 'CHEQUE', bankAccountId, cheque: { number: '000124', payeeName: 'Akosua Mensah Enterprise' } });
    expect(okDisb.status, JSON.stringify(okDisb.body)).toBe(200);

    const rep = await auditor.get(`/reports/cheques?bankAccountId=${bankAccountId}`);
    expect(rep.status, JSON.stringify(rep.body)).toBe(200);
    expect(rep.body.data.rows.map((x) => x.chequeNumber)).toEqual(['000123', '000124']);
    expect(rep.body.data.rows[1].payee).toBe('Akosua Mensah Enterprise');
    expect(rep.body.data.totals.amount).toBe(980_00 + 490_00);
    expect(rep.body.data.rows.map((x) => x._no)).toEqual([1, 2]);
    expect(rep.body.data.rows.every((x) => x.status === 'Issued')).toBe(true);
    const disb = await auditor.get('/reports/disbursements');
    expect(disb.body.data.rows[0]).toMatchObject({ method: 'CHEQUE', ref: '000123', source: 'GCB Bank — 1011130012345' });
  });

  it('cheques clear, cancel with reason, and are replaced', async () => {
    const list = (await cashier.get('/cheques?status=ISSUED')).body;
    expect(list.data.map((c) => c.chequeNumber).sort()).toEqual(['000123', '000124']);
    expect(list.meta.totals.ISSUED.count).toBe(2);
    const [c123, c124] = ['000123', '000124'].map((n) => list.data.find((c) => c.chequeNumber === n));

    expect((await cashier.post('/cheques/clear', { ids: [c123.id], clearedDate: '2000-01-01' })).status).toBe(400); // before cheque date
    expect((await cashier.post(`/cheques/${c123.id}/cancel`, { reason: 'Lost' })).status).toBe(403); // cashiers cannot cancel
    const cl = await cashier.post('/cheques/clear', { ids: [c123.id] });
    expect(cl.status, JSON.stringify(cl.body)).toBe(200);
    expect(cl.body.data[0]).toMatchObject({ status: 'CLEARED', clearedDate: today() });
    expect((await manager.post(`/cheques/${c123.id}/cancel`, { reason: 'Too late' })).status).toBe(409); // cleared cheques stay cleared

    // Cancel 000124 without a replacement, then reissue from the loan.
    const cn = await manager.post(`/cheques/${c124.id}/cancel`, { reason: 'Payee name misspelt' });
    expect(cn.status, JSON.stringify(cn.body)).toBe(200);
    expect(cn.body.data.cancelled.status).toBe('CANCELLED');
    const re = await cashier.post(`/loans/${c124.loan.id}/cheques`, { number: '000124' });
    expect(re.status).toBe(409); // a cancelled cheque number is never reused
    const re2 = await cashier.post(`/loans/${c124.loan.id}/cheques`, { number: '000125', payeeName: 'Akosua Mensah' });
    expect(re2.status, JSON.stringify(re2.body)).toBe(200);
    expect(re2.body.data.cheques.map((c) => [c.chequeNumber, c.status])).toEqual([['000124', 'CANCELLED'], ['000125', 'ISSUED']]);
    expect(re2.body.data.cheques[1].amount).toBe(490_00);
    expect((await cashier.post(`/loans/${c124.loan.id}/cheques`, { number: '000126' })).status).toBe(409); // live cheque exists

    // Cancel-and-replace in one step.
    const c125 = re2.body.data.cheques[1];
    const swap = await manager.post(`/cheques/${c125.id}/cancel`, { reason: 'Stale', replacement: { number: '000127' } });
    expect(swap.status, JSON.stringify(swap.body)).toBe(200);
    expect(swap.body.data.replacement).toMatchObject({ chequeNumber: '000127', status: 'ISSUED', replacesChequeId: c125.id });

    const rep = (await auditor.get(`/reports/cheques?bankAccountId=${bankAccountId}`)).body.data;
    expect(rep.rows.map((x) => [x.chequeNumber, x.status])).toEqual([['000123', 'Cleared'], ['000124', 'Cancelled'], ['000125', 'Cancelled'], ['000127', 'Issued']]);
    expect(rep.totals.amount).toBe(980_00 + 490_00); // cancelled cheques excluded
    expect(rep.rows[3].note).toBe('Replaces 000125');
    const uncleared = (await auditor.get(`/reports/cheques?chequeStatus=ISSUED&bankAccountId=${bankAccountId}`)).body.data; // other test files may leave cheques on their own accounts
    expect(uncleared.rows.map((x) => x.chequeNumber)).toEqual(['000127']);
  });

  it('posts a repayment allocated to the first instalment', async () => {
    const sched = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    const r = await manager.post(`/loans/${loanId}/repayments`, { amount: '433.33', method: 'MOBILE_MONEY', paymentDate: sched[0].dueDate, reference: 'MOMO-1' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.receiptNo).toMatch(/^RC\d{8}$/);
    expect(r.body.data.interestPaid).toBe(100_00);
    expect(r.body.data.principalPaid).toBe(333_33);
    const after = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    expect(after[0].status).toBe('PAID');
    // Kept in the receipt register: found by receipt number, customer or loan, in the officer's own portfolio only.
    const reg = await officer.get(`/receipts?q=${r.body.data.receiptNo}`);
    expect(reg.body.data).toEqual([expect.objectContaining({ kind: 'REPAYMENT', amount: 433_33, method: 'MOBILE_MONEY', loanId, pdf: `/repayments/${r.body.data.id}/receipt` })]);
    expect(reg.body.meta.totalAmount).toBe(433_33);
    // The collections report gives the time it was recorded; dated earlier than entered, it also says the day.
    const report = (await manager.get(`/reports/collections?from=${sched[0].dueDate}&to=${sched[0].dueDate}`)).body.data;
    const line = report.rows.find((x) => x.receiptNo === r.body.data.receiptNo);
    expect(line.time).toMatch(/^\d\d:\d\d( \(.+\))?$/);
    expect((await officer.get(`/receipts?q=${r.body.data.receiptNo}&kind=UPFRONT`)).body.data).toHaveLength(0);
    // Printed on A5 (half an A4 sheet), not A4.
    const pdf = await api().get(`/api/v1/repayments/${r.body.data.id}/receipt`).set('Authorization', officer.token).buffer(true).parse((res, cb) => { const b = []; res.on('data', (c) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); });
    expect(pdf.body.toString('latin1')).toMatch(/\/MediaBox \[0 0 419\.5\d* 595\.2\d*\]/);
    if (process.env.RECEIPT_SAMPLES) (await import('node:fs')).writeFileSync(`${process.env.RECEIPT_SAMPLES}/repayment.pdf`, pdf.body);
  });

  it('collection sheet rebuilds what was due on a day, what was collected and what is left', async () => {
    const sched = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    // Day 1: instalment 1 was due and paid that day in full.
    const d1 = (await officer.get(`/collections?date=${sched[0].dueDate}`)).body.data;
    const r1 = d1.rows.find((r) => r.loanId === loanId);
    expect(r1).toMatchObject({ dueToday: 433_33, arrears: 0, toCollect: 433_33, collected: 433_33, remaining: 0, instalmentNo: 1, officer: 'Kofi Officer' });
    expect(d1.totals.collectionRate).toBe(100);
    // Day 2: instalment 2 due, nothing paid.
    const d2 = (await officer.get(`/collections?date=${sched[1].dueDate}`)).body.data;
    expect(d2.rows.find((r) => r.loanId === loanId)).toMatchObject({ dueToday: 433_33, arrears: 0, collected: 0, remaining: 433_33 });
    // A later day with nothing due: instalments 2 (and 3 if past) are arrears brought forward.
    const d3 = (await officer.get(`/collections?date=${addDays(sched[1].dueDate, 1)}`)).body.data;
    expect(d3.rows.find((r) => r.loanId === loanId)).toMatchObject({ dueToday: 0, arrears: 433_33, daysPastDue: 1 });
    // Officers only see their own portfolio; future dates are refused.
    expect((await officer2.get(`/collections?date=${sched[0].dueDate}`)).body.data.rows).toHaveLength(0);
    expect((await officer.get('/collections?date=2999-01-01')).status).toBe(400);
    const sheet = await officer.get(`/reports/collection-sheet?date=${sched[0].dueDate}`);
    expect(sheet.status).toBe(200);
    expect(sheet.body.data.rows[0]).toMatchObject({ _no: 1, loanNo: expect.any(String), toCollect: 433_33 });
  });

  it('loan portfolio and collection performance are reported separately per officer', async () => {
    const port = (await manager.get('/reports/officer-portfolio')).body.data;
    const kofi = port.rows.find((r) => r.group === 'Kofi Officer');
    expect(kofi).toMatchObject({ active: 2, customers: 1, disbursedCount: 2, disbursed: 1500_00 });
    expect(kofi.portfolio).toBe(1000_00 - 333_33 + 500_00);

    const coll = (await manager.get(`/reports/officer-collections?from=${disbDate}`)).body.data;
    const k = coll.rows.find((r) => r.group === 'Kofi Officer');
    const sched = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    const dueSoFar = sched.filter((x) => x.dueDate <= today());
    expect(k.instalments).toBe(dueSoFar.length);
    expect(k.collectedOnDue).toBe(433_33);
    expect(k.cash).toBe(433_33);
    expect(k.onTimeRate).toBe(Math.round((1 / dueSoFar.length) * 10000) / 100);
    expect(coll.summary.find((x) => x.label === 'Period').value).toBe(`${displayDate(disbDate)} to ${displayDate(today())}`);
    // A loan officer sees only their own row.
    expect((await officer2.get('/reports/officer-portfolio')).body.data.rows).toHaveLength(0);
  });

  it('rejects overpayment and future-dated payments', async () => {
    expect((await cashier.post(`/loans/${loanId}/repayments`, { amount: '5000', method: 'CASH' })).status).toBe(400);
    expect((await cashier.post(`/loans/${loanId}/repayments`, { amount: '10', method: 'CASH', paymentDate: '2999-01-01' })).status).toBe(400);
  });

  it('end of day accrues penalties, sets DPD and flags the defaulter; re-running is idempotent', async () => {
    const r = await admin.post('/eod/run', {});
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.status).toBe('COMPLETED');
    const loan = (await officer.get(`/loans/${loanId}`)).body.data;
    const sched = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    const overdue = sched.filter((s) => s.dueDate < T && s.status !== 'PAID');
    expect(overdue.length).toBeGreaterThanOrEqual(1);
    const penalised = overdue.filter((s) => daysBetween(s.dueDate, T) > 3);
    expect(loan.penaltyOutstanding).toBe(penalised.length * 20_00);
    expect(loan.daysPastDue).toBe(daysBetween(overdue[0].dueDate, T));
    expect(loan.isDefaulted).toBe(loan.daysPastDue >= 30);

    await admin.post('/eod/run', {});
    const again = (await officer.get(`/loans/${loanId}`)).body.data;
    expect(again.penaltyOutstanding).toBe(loan.penaltyOutstanding);

    const ledger = (await officer.get(`/loans/${loanId}/ledger`)).body.data;
    expect(ledger.at(-1).balanceAfter).toBe(again.totalOutstanding);
  });

  it('defaulters report lists the loan', async () => {
    const r = await manager.get('/reports/defaulters?minDpd=1');
    expect(r.status).toBe(200);
    expect(r.body.data.rows.map((x) => x.loanNo)).toContain((await officer.get(`/loans/${loanId}`)).body.data.loanNo);
    expect(r.body.data.rows[0].guarantor).toContain('Kwame Mensah');
    expect(r.body.data.rows.find((x) => x.loanId === loanId)).toBeTruthy(); // so a screen (the dashboard) can open the loan
  });

  it('arrears list shows missed instalments with a principal/interest/charges/penalty breakdown', async () => {
    const loan = (await officer.get(`/loans/${loanId}`)).body.data;
    const sched = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    const missed = sched.filter((x) => x.dueDate < today() && x.status !== 'PAID');
    const list = (await manager.get('/arrears')).body.data;
    const row = list.rows.find((r) => r.loanId === loanId);
    expect(row).toMatchObject({ missed: missed.length, oldestDue: missed[0].dueDate, daysPastDue: loan.daysPastDue, arrears: loan.arrearsAmount, outstanding: loan.totalOutstanding });
    expect(row.arrearsPrincipal + row.arrearsInterest + row.arrearsCharges + row.arrearsPenalty).toBe(row.arrears);
    expect(row.arrearsPenalty).toBe(loan.penaltyOutstanding);
    expect(row.lastPaidAmount).toBe(433_33);
    expect(row.guarantor).toContain('Kwame Mensah');
    expect(list.buckets.find((b) => b.key === row.bucket).loans).toBeGreaterThanOrEqual(1);
    // Bucket and DPD filters; the other officer sees nothing.
    const other = row.bucket === 'PAR_1_30' ? 'PAR_90_PLUS' : 'PAR_1_30';
    expect((await manager.get(`/arrears?bucket=${other}`)).body.data.rows.some((r) => r.loanId === loanId)).toBe(false);
    expect((await manager.get(`/arrears?minDpd=${row.daysPastDue + 1}`)).body.data.rows.some((r) => r.loanId === loanId)).toBe(false);
    expect((await officer2.get('/arrears')).body.data.rows).toHaveLength(0);
    // The menu badge: the same number of loans as the list, within each user's reach.
    expect((await manager.get('/arrears/count')).body.data.count).toBe(list.rows.length);
    expect((await officer2.get('/arrears/count')).body.data.count).toBe(0);
    const rep = (await auditor.get(`/reports/arrears?bucket=${row.bucket}`)).body.data;
    expect(rep.rows.map((r) => r.loanNo)).toContain(loan.loanNo);
  });

  it('paying the full balance closes the loan; reversing re-opens it exactly', async () => {
    const before = (await officer.get(`/loans/${loanId}`)).body.data;
    const pay = await cashier.post(`/loans/${loanId}/repayments`, { amount: (before.totalOutstanding / 100).toFixed(2), method: 'CASH' });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    lastRepaymentId = pay.body.data.id;
    const closed = (await officer.get(`/loans/${loanId}`)).body.data;
    expect(closed.status).toBe('CLOSED');
    expect(closed.totalOutstanding).toBe(0);
    expect(closed.isDefaulted).toBe(false);

    // A cashier only asks (a manager decides); withdrawn here so the manager reverses it directly.
    const asked = await cashier.post(`/repayments/${lastRepaymentId}/reverse`, { reason: 'Bounced' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    expect((await cashier.post(`/approval-requests/${asked.body.data.requested.id}/cancel`, {})).status).toBe(200);
    const rev = await manager.post(`/repayments/${lastRepaymentId}/reverse`, { reason: 'Cheque bounced' });
    expect(rev.status, JSON.stringify(rev.body)).toBe(200);
    expect(rev.body.data.reversed).toBe(true);
    const reopened = (await officer.get(`/loans/${loanId}`)).body.data;
    expect(reopened.status).toBe('ACTIVE');
    expect(reopened.totalOutstanding).toBe(before.totalOutstanding);
    expect(reopened.daysPastDue).toBe(before.daysPastDue);
    const sched = (await officer.get(`/loans/${loanId}/schedule`)).body.data;
    expect(sched[0].status).toBe('PAID'); // the earlier repayment is re-applied
    const ledger = (await officer.get(`/loans/${loanId}/ledger`)).body.data;
    expect(ledger.at(-1).type).toBe('REVERSAL');
    expect(ledger.at(-1).balanceAfter).toBe(before.totalOutstanding);
    expect((await manager.post(`/repayments/${lastRepaymentId}/reverse`, { reason: 'Again please' })).status).toBe(409);
  });

  it('repays from savings and writes off', async () => {
    const cust = (await officer.get(`/customers/${customerId}`)).body.data;
    const sav = cust.accounts.find((a) => a.type === 'SAVINGS');
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '100' })).status).toBe(201);
    expect((await cashier.post(`/loans/${loanId}/repayments`, { amount: '150', method: 'SAVINGS' })).status).toBe(400); // insufficient
    expect((await cashier.post(`/loans/${loanId}/repayments`, { amount: '100', method: 'SAVINGS' })).status).toBe(201);
    const stmt = (await officer.get(`/accounts/${sav.id}/statement`)).body.data;
    expect(stmt.closingBalance).toBe(0);

    const w = await manager.post(`/loans/${loanId}/write-off`, { reason: 'Customer relocated, uncollectable' });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    expect(w.body.data.status).toBe('WRITTEN_OFF');
    const ledger = (await officer.get(`/loans/${loanId}/ledger`)).body.data;
    expect(ledger.at(-1).balanceAfter).toBe(0);
  });
});

describe('reports and dashboard', () => {
  it('every report runs as JSON, PDF and Excel', async () => {
    const list = (await auditor.get('/reports')).body.data;
    expect(list.length).toBeGreaterThanOrEqual(13);
    const glAccountId = (await auditor.get('/accounting/accounts')).body.data[0].id;
    for (const r of list.filter((x) => !x.filters.includes('payrollRunId') && !x.filters.includes('investorId'))) { // payroll schedules: see accounting.test.js; investor statements: investments.test.js
      const qs = r.filters.includes('loanId') ? `?loanId=${loanId}` : r.filters.includes('customerId') ? `?customerId=${(await admin.get(`/loans/${loanId}`)).body.data.customerId}` : r.filters.includes('glAccountId') ? `?glAccountId=${glAccountId}` : '';
      const json = await auditor.get(`/reports/${r.key}${qs}`);
      expect(json.status, `${r.key}: ${JSON.stringify(json.body)}`).toBe(200);
      expect(Array.isArray(json.body.data.rows)).toBe(true);
    }
    const pdf = await auditor.get(`/reports/par?format=pdf`);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    const xlsx = await auditor.get(`/reports/disbursements?format=xlsx`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    // Dates are real Excel dates with the house-style number format, not text.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body);
    const ws = wb.worksheets[0];
    const header = ws.getRows(1, ws.rowCount).find((r) => r.values.includes('Date'));
    const col = header.values.indexOf('Date');
    const cell = ws.getRow(header.number + 1).getCell(col);
    expect(cell.value).toBeInstanceOf(Date);
    expect(cell.value.toISOString().slice(0, 10)).toBe(disbDate);
    expect(cell.numFmt).toBe('d mmm"." yy');
    const sched = await officer.get(`/loans/${loanId}/schedule?format=pdf`);
    expect(sched.headers['content-type']).toContain('application/pdf');
    const statement = await officer.get(`/loans/${loanId}/statement`);
    expect(statement.status).toBe(200);
    expect(statement.headers['content-type']).toContain('application/pdf');
    expect(statement.headers['content-disposition']).toMatch(/statement-/);
    // The loan account statement follows the date each entry was keyed in, with the value date beside it.
    const ledger = (await officer.get(`/reports/loan-statement?loanId=${loanId}`)).body.data;
    expect(ledger.columns.map((c) => c.label).slice(1, 3)).toEqual(['Entered', 'Value date']);
    expect(ledger.rows.every((x) => x.date && x.valueDate)).toBe(true);
  });

  it('dashboard and audit log', async () => {
    const d = await manager.get('/dashboard');
    expect(d.status).toBe(200);
    expect(d.body.data.trend.length).toBeGreaterThanOrEqual(6);
    expect((await auditor.get('/audit')).body.data.length).toBeGreaterThan(5);
    expect((await officer.get('/audit')).status).toBe(403);
  });

  it('dashboard on an earlier day: the book as it stood then', async () => {
    const now = (await manager.get('/dashboard')).body.data;
    expect((await manager.get(`/dashboard?date=${today()}`)).body.data).toMatchObject({ past: false, portfolio: now.portfolio, activeLoans: now.activeLoans });
    expect((await manager.get(`/dashboard?date=${addDays(today(), 1)}`)).status).toBe(422);
    const before = (await manager.get('/dashboard?date=2000-01-01')).body.data;
    expect(before).toMatchObject({ past: true, portfolio: 0, activeLoans: 0, customers: 0, defaultersList: [] });
    const ov = await manager.get('/dashboard/overview?period=month&date=2000-01-31');
    expect(ov.status, JSON.stringify(ov.body)).toBe(200);
    expect(ov.body.data).toMatchObject({ from: '2000-01-01', to: '2000-01-31', past: true });

    // A loan with a payment: the day before it, the principal owed is what its instalments still show plus the principal paid since.
    const { bookAsOf } = await import('../src/modules/loans/book-asof.service.js');
    const [pay] = await sequelize.query(
      `SELECT TOP 1 r.loanId, r.paymentDate FROM Repayments r JOIN Loans l ON l.id = r.loanId
       WHERE r.reversed = 0 AND r.isRecovery = 0 AND r.principalPaid > 0 AND r.paymentDate > l.disbursementDate AND (l.writtenOffDate IS NULL OR l.writtenOffDate >= r.paymentDate) AND (l.closedDate IS NULL OR l.closedDate >= r.paymentDate) ORDER BY r.id DESC`,
      { type: sequelize.QueryTypes.SELECT },
    );
    expect(pay).toBeTruthy();
    const day = addDays(pay.paymentDate, -1);
    const [{ owed }] = await sequelize.query('SELECT SUM(principalDue - principalPaid) AS owed FROM LoanSchedules WHERE loanId = :id', { replacements: { id: pay.loanId }, type: sequelize.QueryTypes.SELECT });
    const [{ later }] = await sequelize.query('SELECT COALESCE(SUM(principalPaid), 0) AS later FROM Repayments WHERE loanId = :id AND reversed = 0 AND isRecovery = 0 AND paymentDate > :day', { replacements: { id: pay.loanId, day }, type: sequelize.QueryTypes.SELECT });
    const [then] = await bookAsOf(day, { id: pay.loanId });
    expect(Number(later)).toBeGreaterThan(0);
    expect(then.pos.outstanding.principal).toBe(Number(owed) + Number(later));
  });
});

describe('grace period before repayment', () => {
  it('product grace in months sets the first payment automatically, interest-free', async () => {
    const r = await admin.post('/products', {
      code: 'GRACE-M', name: 'Grace Monthly', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 12,
      frequencies: ['MONTHLY'], ratePct: '10', rateBasis: 'PER_MONTH', graceDays: 1, graceUnit: 'MONTHS',
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ graceDays: 1, graceUnit: 'MONTHS' });
    const tooLong = await admin.post('/products', {
      code: 'GRACE-X', name: 'Too long', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 12,
      frequencies: ['MONTHLY'], ratePct: '10', rateBasis: 'PER_MONTH', graceDays: 13, graceUnit: 'MONTHS',
    });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.message).toMatch(/at most 12 months/);
    const pid = r.body.data.id;

    // Application preview (from today) and the loan's own disbursement preview agree with the engine.
    const app = await officer.post('/loans', { customerId, productId: pid, principal: '1000', instalments: 3, frequency: 'MONTHLY' });
    expect(app.status, JSON.stringify(app.body)).toBe(201);
    const lid = app.body.data.id;
    expect(app.body.data).toMatchObject({ graceDays: 1, graceUnit: 'MONTHS', totalInterest: 300_00 }); // no interest for grace
    await manager.post(`/loans/${lid}/approve`);
    const cal = { weekendDays: [0, 6], holidays: (await admin.get('/calendar/holidays')).body.data };
    const expected = firstPaymentDate(today(), { graceLength: 1, graceUnit: 'MONTHS', frequency: 'MONTHLY', calendar: cal });
    const pv = (await cashier.get(`/loans/${lid}/preview-schedule?disbursementDate=${today()}`)).body.data;
    expect(pv.graceEndDate).toBe(addMonths(today(), 1));
    expect(pv.firstDueDate).toBe(expected);
    expect((await officer2.get(`/loans/${lid}/preview-schedule`)).status).toBe(403);

    const d = await cashier.post(`/loans/${lid}/disburse`, { method: 'CASH' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.data).toMatchObject({ firstRepaymentDate: expected, graceEndDate: addMonths(today(), 1) });

    // Editing the product later doesn't change this loan, and partial edits keep the unit.
    await admin.put(`/products/${pid}`, { name: 'Grace Monthly (renamed)' });
    expect((await admin.get(`/products/${pid}`)).body.data.graceUnit).toBe('MONTHS');
    await admin.put(`/products/${pid}`, { graceDays: 2, graceUnit: 'WEEKS' });
    expect((await officer.get(`/loans/${lid}`)).body.data).toMatchObject({ graceDays: 1, graceUnit: 'MONTHS' });
  });
});

describe('weekly product schedule', () => {
  it('weekly loans fall on business days', async () => {
    const r = await officer.post('/loans/preview-schedule', { productId, principal: '500', instalments: 8, frequency: 'WEEKLY', disbursementDate: '2026-12-18' });
    expect(r.status).toBe(200);
    expect(r.body.data.rows[0].dueDate).toBe('2026-12-28'); // 25 Dec is a holiday, 26-27 weekend/holiday
    expect(r.body.data.rows[1].dueDate).toBe('2027-01-04'); // 1 Jan holiday -> Monday
    expect(r.body.data.rows[2].dueDate).toBe('2027-01-08'); // back on Friday
  });
});

afterAll(async () => sequelize.close());
import { afterAll } from 'vitest';

describe('management overview', () => {
  it('compares like-for-like periods', async () => {
    const { resolvePeriod } = await import('../src/modules/dashboard/overview.service.js');
    expect(resolvePeriod('month', '2026-11-28')).toMatchObject({ from: '2026-11-01', to: '2026-11-28', prevFrom: '2026-10-01', prevTo: '2026-10-28' });
    expect(resolvePeriod('month', '2026-03-31')).toMatchObject({ prevFrom: '2026-02-01', prevTo: '2026-02-28' });
    expect(resolvePeriod('last-month', '2026-11-28')).toMatchObject({ from: '2026-10-01', to: '2026-10-31', prevFrom: '2026-09-01', prevTo: '2026-09-30' });
    expect(resolvePeriod('quarter', '2026-11-28')).toMatchObject({ from: '2026-10-01', prevFrom: '2026-07-01', prevTo: '2026-08-28' });
    expect(resolvePeriod('year', '2026-11-28')).toMatchObject({ from: '2026-01-01', prevFrom: '2025-01-01', prevTo: '2025-11-28' });
  });

  it('gives management loans given, collections, officers, arrears and defaulters — scoped by role', async () => {
    const admin = as(await login('admin@microcredit.local', 'Admin@12345'));
    const r = await admin.get('/dashboard/overview?period=year');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const d = r.body.data;
    expect(d.loansGiven.count).toBeGreaterThanOrEqual(2);
    expect(d.loansGiven.byProduct.reduce((a, x) => a + x.amount, 0)).toBe(d.loansGiven.amount);
    expect(d.collections.series.length).toBeGreaterThan(0);
    expect(d.collections.series.reduce((a, x) => a + x.collected, 0)).toBe(d.collections.cash);
    expect(d.officers.map((o) => o.officer)).toContain('Kofi Officer');
    expect(d.arrears.buckets).toHaveLength(5); // 1–30, 31–60, 61–90, 91–180, over 180
    expect(d.defaulters.count).toBe(d.defaulters.top.length > 0 ? d.defaulters.count : 0);
    const officer = as(await login('officer2@test.local', 'Passw0rd!123'));
    const mine = (await officer.get('/dashboard/overview')).body.data;
    expect(mine.officers).toHaveLength(0);
    expect(mine.loansGiven.count).toBe(0);
  });
});
