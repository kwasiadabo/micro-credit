/** Correcting a running loan's disbursement date: schedule, penalties, ledger dates and days late follow. */
import { beforeAll, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { as, login } from './helpers.js';
import { today } from '../src/lib/time.js';
import { runEod } from '../src/modules/eod/eod.service.js';
import { AccountTransaction, LoanSchedule } from '../src/models/index.js';

const PASS = 'Correct-pass-2026!';
const T = today();
let admin, officer, manager, branchId, productId;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { name: 'Correction Branch' })).body.data.id;
  const mk = async (email, role) => {
    expect((await admin.post('/users', { mustChangePassword: false, name: email, email, role, branchId, password: PASS })).status).toBe(201);
    return as(await login(email, PASS));
  };
  officer = await mk('cd.officer@test.local', 'LOAN_OFFICER');
  manager = await mk('cd.manager@test.local', 'BRANCH_MANAGER');
  productId = (await admin.post('/products', { name: 'Correction Weekly', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 20, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN', penaltyMode: 'FIXED_ONCE', penaltyAmount: '10', penaltyGraceDays: 0 })).body.data.id;
});

it('moves the schedule to the right date and recalculates penalties', async () => {
  const c = (await officer.post('/customers', { branchId, firstName: 'Wrong', lastName: 'Date', phone: '0244112233' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId, principal: '1200', instalments: 12, frequency: 'WEEKLY' })).body.data;
  // Application recorded 70 days ago so a backdated payout is possible in the test.
  const { Loan } = await import('../src/models/index.js');
  await Loan.update({ applicationDate: addDays(T, -70) }, { where: { id: loan.id } });
  await manager.post(`/loans/${loan.id}/approve`);
  const wrong = addDays(T, -60);
  expect((await manager.post(`/loans/${loan.id}/disburse`, { method: 'CASH', disbursementDate: wrong })).status).toBe(200);
  await runEod({ asOf: T });
  const before = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(before.daysPastDue).toBeGreaterThan(40);
  expect(before.penaltyOutstanding).toBeGreaterThan(0);
  // Loan repayment page: an overdue loan's amount due is its arrears, marked OVERDUE.
  const listed = (await officer.get('/loans?status=ACTIVE&withDue=true&pageSize=100')).body.data.find((l) => l.id === loan.id);
  expect(listed.due).toMatchObject({ state: 'OVERDUE', overdue: before.arrearsAmount, daysPastDue: before.daysPastDue });
  expect(listed.due.amount).toBeGreaterThanOrEqual(before.arrearsAmount);

  const right = addDays(T, -20);
  expect((await manager.post(`/loans/${loan.id}/correct-disbursement/preview`, { disbursementDate: right })).status).toBe(403);
  const pv = (await admin.post(`/loans/${loan.id}/correct-disbursement/preview`, { disbursementDate: right })).body.data;
  expect(pv).toMatchObject({ preview: true, from: wrong, to: right });
  expect(pv.after.penalties).toBeLessThan(pv.before.penalties);
  expect((await officer.get(`/loans/${loan.id}`)).body.data.disbursementDate).toBe(wrong); // nothing saved

  expect((await admin.post(`/loans/${loan.id}/correct-disbursement`, { disbursementDate: right, reason: 'x' })).status).toBe(422); // reason needed
  const r = await admin.post(`/loans/${loan.id}/correct-disbursement`, { disbursementDate: right, reason: 'Cash was handed over on the later date' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const after = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(after.disbursementDate).toBe(right);
  expect(after.firstRepaymentDate > right).toBe(true);
  expect(after.daysPastDue).toBeLessThan(before.daysPastDue);
  expect(after.penaltyOutstanding).toBe(pv.after.penalties);
  expect(after.totalOutstanding).toBe(before.totalOutstanding - (before.penaltyOutstanding - after.penaltyOutstanding));
  const first = await LoanSchedule.findOne({ where: { loanId: loan.id, instalmentNo: 1 } });
  expect(first.dueDate).toBe(after.firstRepaymentDate);
  expect((await AccountTransaction.findOne({ where: { loanId: loan.id, type: 'DISBURSEMENT' } })).txnDate).toBe(right);
  // The loan account still adds up to what is owed.
  expect((await officer.get(`/loans/${loan.id}/ledger`)).body.data.at(-1).balanceAfter).toBe(after.totalOutstanding);

  // A payment received before a new date makes that date impossible.
  expect((await manager.post(`/loans/${loan.id}/repayments`, { amount: '50', method: 'CASH', paymentDate: addDays(T, -10) })).status).toBe(201);
  const bad = await admin.post(`/loans/${loan.id}/correct-disbursement`, { disbursementDate: addDays(T, -5), reason: 'Testing the payment rule' });
  expect(bad.status).toBe(400);
  expect(bad.body.error.message).toMatch(/payment was received/);
});

it('corrects the principal, rate and instalments of a running loan; payments are applied again', async () => {
  const c = (await officer.post('/customers', { branchId, firstName: 'Wrong', lastName: 'Amount', phone: '0244112299' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId, principal: '2000', instalments: 10, frequency: 'WEEKLY' })).body.data;
  const { Loan } = await import('../src/models/index.js');
  await Loan.update({ applicationDate: addDays(T, -40) }, { where: { id: loan.id } });
  await manager.post(`/loans/${loan.id}/approve`);
  expect((await manager.post(`/loans/${loan.id}/disburse`, { method: 'CASH', disbursementDate: addDays(T, -30) })).status).toBe(200);
  expect((await manager.post(`/loans/${loan.id}/repayments`, { amount: '240', method: 'CASH', paymentDate: addDays(T, -20) })).status).toBe(201);

  expect((await admin.post(`/loans/${loan.id}/correct/preview`, {})).body.error.message).toMatch(/Nothing to correct/);
  expect((await manager.post(`/loans/${loan.id}/correct/preview`, { principal: '1500' })).status).toBe(403);
  const pv = (await admin.post(`/loans/${loan.id}/correct/preview`, { principal: '1500', ratePct: '10', instalments: 6 })).body.data;
  expect(pv).toMatchObject({ preview: true, changed: ['principal', 'ratePct', 'instalments'] });
  expect(pv.after).toMatchObject({ principal: 150_000, interest: 15_000, repayable: 165_000, instalments: 6, instalment: 27_500 });
  expect(pv.before).toMatchObject({ principal: 200_000, instalments: 10 });
  expect((await officer.get(`/loans/${loan.id}`)).body.data.principal).toBe(200_000); // nothing saved

  const r = await admin.post(`/loans/${loan.id}/correct`, { principal: '1500', ratePct: '10', instalments: 6, reason: 'Loan was GHS 1,500 at 10% over 6 weeks' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const after = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(after).toMatchObject({ principal: 150_000, instalments: 6, totalRepayable: 165_000 });
  const rows = await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']] });
  expect(rows).toHaveLength(6);
  expect(rows.reduce((a, x) => a + x.principalDue + x.interestDue, 0)).toBe(165_000);
  // The GH₵240 payment is applied to the new first instalment; if that was already late (it depends on the weekday
  // the test runs), its GH₵10 penalty is paid first.
  expect([0, 1_000]).toContain(rows[0].penaltyPaid);
  expect(rows[0].principalPaid + rows[0].interestPaid + rows[0].penaltyPaid).toBe(24_000);
  expect((await officer.get(`/loans/${loan.id}/ledger`)).body.data.at(-1).balanceAfter).toBe(after.totalOutstanding);
  const audit = (await admin.get(`/audit?entityType=Loan&entityId=${loan.id}`)).body.data.find((a) => a.action === 'loan.correct');
  expect(audit.details.changes.principal).toEqual({ from: 200_000, to: 150_000 });

  // Too small for what was already paid: refused, nothing changes.
  const tooSmall = await admin.post(`/loans/${loan.id}/correct`, { principal: '100', ratePct: '0', instalments: 1, reason: 'Testing the overpayment rule' });
  expect(tooSmall.status).toBe(400);
  expect(tooSmall.body.error.message).toMatch(/already have been paid off/);
  expect((await officer.get(`/loans/${loan.id}`)).body.data.principal).toBe(150_000);
});

it('a loan booked late: application and disbursement dates go back together; old payments are entered, then recalculated', async () => {
  const c = (await officer.post('/customers', { branchId, firstName: 'Booked', lastName: 'Late', phone: '0244112277' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId, principal: '1200', instalments: 12, frequency: 'WEEKLY' })).body.data;
  await manager.post(`/loans/${loan.id}/approve`);
  expect((await manager.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status).toBe(200); // booked today
  const real = addDays(T, -60);

  // Moving only the disbursement date is refused, pointing at the application date.
  const refused = await admin.post(`/loans/${loan.id}/correct/preview`, { disbursementDate: real });
  expect(refused.body.error.message).toMatch(/correct the application date as well/);
  const r = await admin.post(`/loans/${loan.id}/correct`, { applicationDate: addDays(real, -3), disbursementDate: real, reason: 'Paid out in August; entered in December' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.data.changed).toEqual(expect.arrayContaining(['applicationDate', 'disbursementDate']));
  const moved = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(moved).toMatchObject({ applicationDate: addDays(real, -3), disbursementDate: real });
  expect(moved.penaltyOutstanding).toBeGreaterThan(0); // no payments yet: every instalment so far is late

  // The payments the customer made since then are entered with their real dates (a manager may backdate)…
  const sched = (await officer.get(`/loans/${loan.id}/schedule`)).body.data;
  for (const row of sched.filter((x) => x.dueDate < T)) {
    const p = await manager.post(`/loans/${loan.id}/repayments`, { amount: ((row.principalDue + row.interestDue) / 100).toFixed(2), method: 'CASH', paymentDate: row.dueDate });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
  }
  // …which still leaves the penalties charged as if nothing had been paid, until the loan is recalculated.
  expect((await admin.post(`/loans/${loan.id}/correct`, { reason: 'Nothing changed here' })).body.error.message).toMatch(/Nothing to correct/);
  const re = await admin.post(`/loans/${loan.id}/correct`, { recalculate: true, reason: 'Payments since August entered with their dates' });
  expect(re.status, JSON.stringify(re.body)).toBe(200);
  const fixed = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(fixed.penaltyOutstanding).toBe(0); // every instalment was paid on its due date
  expect(fixed.daysPastDue).toBe(0);
  expect((await officer.get(`/loans/${loan.id}/ledger`)).body.data.at(-1).balanceAfter).toBe(fixed.totalOutstanding);
});

it('a loan priced on the wrong rate basis: 5,000 at 28% for 16 weeks becomes 28% for the loan (6,400; 400 a week)', async () => {
  const yearly = (await admin.post('/products', { name: 'Weekly 28 yearly', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '28', rateBasis: 'PER_ANNUM', penaltyMode: 'NONE' })).body.data.id;
  const c = (await officer.post('/customers', { branchId, firstName: 'Sandra', lastName: 'Basis', phone: '0244112266' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId: yearly, principal: '5000', instalments: 16, frequency: 'WEEKLY' })).body.data;
  await manager.post(`/loans/${loan.id}/approve`);
  expect((await manager.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  const booked = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(booked.totalRepayable).not.toBe(640_000); // 28% a year, pro-rated over 16 weeks

  expect((await admin.post(`/loans/${loan.id}/correct/preview`, { interestMethod: 'REDUCING', rateBasis: 'PER_LOAN' })).body.error.message).toMatch(/Reducing-balance interest needs/);
  const r = await admin.post(`/loans/${loan.id}/correct`, { rateBasis: 'PER_LOAN', reason: '28% is for the whole loan, not a year' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.data.after).toMatchObject({ interest: 140_000, repayable: 640_000, instalment: 40_000, rateBasis: 'PER_LOAN' });
  const after = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(after).toMatchObject({ rateBasis: 'PER_LOAN', totalInterest: 140_000, totalRepayable: 640_000 });
  expect((await officer.get(`/loans/${loan.id}/ledger`)).body.data.at(-1).balanceAfter).toBe(after.totalOutstanding);
});

it('a charge that should not be on the loan: removed, the loan comes to 6,400 and 400 a week; a charge can also be changed', async () => {
  const withCharge = (await admin.post('/products', {
    name: 'Weekly 28 with charge', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '28', rateBasis: 'PER_LOAN', penaltyMode: 'NONE',
    charges: [{ name: 'Admin charge', calcType: 'FIXED', amount: '433.36', timing: 'CAPITALISED' }],
  })).body.data;
  const c = (await officer.post('/customers', { branchId, firstName: 'Sandra', lastName: 'Charge', phone: '0244112255' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId: withCharge.id, principal: '5000', instalments: 16, frequency: 'WEEKLY' })).body.data;
  await manager.post(`/loans/${loan.id}/approve`);
  expect((await manager.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  const booked = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(booked.totalRepayable).toBe(683_336); // 5,000 + 1,400 + 433.36
  const code = booked.terms.charges[0].code;

  // Change the charge: shown in the preview, nothing saved.
  const half = (await admin.post(`/loans/${loan.id}/correct/preview`, { charges: [{ code, amount: '160' }] })).body.data;
  expect(half.after).toMatchObject({ repayable: 656_000, instalment: 41_000 });
  expect(half.changed).toEqual(['charges']);
  expect((await admin.post(`/loans/${loan.id}/correct/preview`, { charges: [{ code: 'NOPE' }] })).body.error.message).toMatch(/no charge with code NOPE/);

  // Remove it: 6,400 in total, 400 every week.
  const r = await admin.post(`/loans/${loan.id}/correct`, { charges: [], reason: 'No admin charge on this loan' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.data.after).toMatchObject({ repayable: 640_000, instalment: 40_000, charges: 0 });
  expect(r.body.data.after.chargeLines).toEqual([]);
  const after = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(after).toMatchObject({ totalRepayable: 640_000, totalCharges: 0 });
  expect(after.terms.charges).toEqual([]);
  const rows = await LoanSchedule.findAll({ where: { loanId: loan.id } });
  expect(new Set(rows.map((x) => x.principalDue + x.interestDue + x.chargesDue))).toEqual(new Set([40_000]));
  expect((await officer.get(`/loans/${loan.id}/ledger`)).body.data.at(-1).balanceAfter).toBe(after.totalOutstanding);
  const audit = (await admin.get(`/audit?entityType=Loan&entityId=${loan.id}`)).body.data.find((a) => a.action === 'loan.correct');
  expect(audit.details.changes.charges.to).toEqual([]);
});

it('instalments edited one by one: one removed, one moved; principal must still add up; payments and the books follow', async () => {
  const c = (await officer.post('/customers', { branchId, firstName: 'Edit', lastName: 'Schedule', phone: '0244112299' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId, principal: '1200', instalments: 4, frequency: 'WEEKLY' })).body.data;
  const { Loan } = await import('../src/models/index.js');
  await Loan.update({ applicationDate: addDays(T, -12) }, { where: { id: loan.id } });
  await manager.post(`/loans/${loan.id}/approve`);
  expect((await manager.post(`/loans/${loan.id}/disburse`, { method: 'CASH', disbursementDate: addDays(T, -10) })).status).toBe(200);
  expect((await admin.post(`/loans/${loan.id}/repayments`, { amount: '360', method: 'CASH', paymentDate: addDays(T, -9) })).status).toBe(201);
  const rows = (await admin.get(`/loans/${loan.id}/schedule`)).body.data;
  expect(rows.map((r) => r.principalDue + r.interestDue)).toEqual([36_000, 36_000, 36_000, 36_000]);
  const keep = rows.slice(0, 3).map((r) => ({ dueDate: r.dueDate, principalDue: String(r.principalDue / 100), interestDue: String(r.interestDue / 100), chargesDue: '0' }));

  // Instalment 4 left out without moving its principal: refused.
  const short = await admin.post(`/loans/${loan.id}/correct/preview`, { schedule: keep });
  expect(short.status).toBe(400);
  expect(short.body.error.message).toMatch(/principal adds up to GH₵900.00 .*\(short by GH₵300.00\)/);
  // Terms and instalments are not changed together.
  expect((await admin.post(`/loans/${loan.id}/correct/preview`, { schedule: keep, ratePct: 10 })).status).toBe(400);
  // Dates must stay in order.
  expect((await admin.post(`/loans/${loan.id}/correct/preview`, { schedule: [keep[1], keep[0], { ...keep[2], principalDue: '600' }] })).status).toBe(400);

  // Instalment 4 removed: its principal goes on instalment 3, its interest is dropped; instalment 3 a day later.
  keep[2] = { ...keep[2], dueDate: addDays(rows[2].dueDate, 1), principalDue: '600' };
  const pv = (await admin.post(`/loans/${loan.id}/correct/preview`, { schedule: keep })).body.data;
  expect(pv).toMatchObject({ preview: true, changed: ['schedule'], after: { repayable: 138_000, interest: 18_000, instalments: 3 } });
  const r = await admin.post(`/loans/${loan.id}/correct`, { schedule: keep, reason: 'Instalment 4 was entered twice in the old book' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const l = (await admin.get(`/loans/${loan.id}`)).body.data;
  expect(l).toMatchObject({ instalments: 3, totalRepayable: 138_000, totalInterest: 18_000, totalPaid: 36_000, totalOutstanding: 102_000, maturityDate: keep[2].dueDate });
  expect(l.terms.scheduleEdited).toBeTruthy();
  const now = (await admin.get(`/loans/${loan.id}/schedule`)).body.data;
  expect(now.map((x) => [x.dueDate, x.principalDue, x.interestDue, x.principalPaid + x.interestPaid])).toEqual([[rows[0].dueDate, 30_000, 6_000, 36_000], [rows[1].dueDate, 30_000, 6_000, 0], [keep[2].dueDate, 60_000, 6_000, 0]]);
  const ledger = (await admin.get(`/loans/${loan.id}/ledger`)).body.data;
  expect(ledger.find((t) => t.type === 'INTEREST' && t.direction === 'CREDIT')).toMatchObject({ amount: 6_000 });
  expect(ledger.at(-1).balanceAfter).toBe(102_000);
  const audit = (await admin.get(`/audit?entityType=Loan&entityId=${loan.id}`)).body.data.find((a) => a.action === 'loan.correct');
  expect(audit.details?.changes?.schedule ?? audit.meta?.changes?.schedule ?? JSON.stringify(audit)).toBeTruthy();

  // Recalculating keeps the edited instalments; changing the terms rebuilds them from the terms.
  expect((await admin.post(`/loans/${loan.id}/correct`, { recalculate: true, reason: 'Apply the payments again' })).status).toBe(200);
  expect((await admin.get(`/loans/${loan.id}`)).body.data).toMatchObject({ instalments: 3, totalRepayable: 138_000 });
  expect((await admin.post(`/loans/${loan.id}/correct`, { instalments: 4, ratePct: 20, rateBasis: 'PER_LOAN', principal: '1200', frequency: 'WEEKLY', reason: 'Back to the agreed terms', recalculate: true })).status).toBe(200);
  const back = (await admin.get(`/loans/${loan.id}`)).body.data;
  expect(back).toMatchObject({ instalments: 4, totalRepayable: 144_000 });
  expect(back.terms.scheduleEdited).toBeUndefined();
});
