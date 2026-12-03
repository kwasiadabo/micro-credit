/** Recalculating running flat loans made before instalments were split evenly. */
import { beforeAll, expect, it } from 'vitest';
import { as, login } from './helpers.js';
import { LoanSchedule } from '../src/models/index.js';
import { recalcFlatLoans } from '../src/modules/loans/recalc.service.js';

const PASS = 'Recalc-pass-2026!';
let admin, officer, manager, cashier, branchId, productId;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { name: 'Recalc Branch' })).body.data.id;
  const mk = async (email, role) => {
    expect((await admin.post('/users', { mustChangePassword: false, name: email, email, role, branchId, password: PASS })).status).toBe(201);
    return as(await login(email, PASS));
  };
  officer = await mk('rc.officer@test.local', 'LOAN_OFFICER');
  manager = await mk('rc.manager@test.local', 'BRANCH_MANAGER');
  cashier = await mk('rc.cashier@test.local', 'CASHIER');
  productId = (await admin.post('/products', { name: 'Recalc Flat', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 24, frequencies: ['MONTHLY'], ratePct: '26', rateBasis: 'PER_LOAN' })).body.data.id;
});

it('gives an old uneven flat loan equal instalments without changing what is owed', async () => {
  const c = (await officer.post('/customers', { branchId, firstName: 'Old', lastName: 'Split', phone: '0244998877' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId, principal: '2000', instalments: 12, frequency: 'MONTHLY' })).body.data;
  await manager.post(`/loans/${loan.id}/approve`);
  await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' });
  // Put the schedule back the way the old split made it: 166.66 + 43.33 = 209.99, last 166.74 + 43.37 = 210.11.
  const rows = await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']] });
  for (const r of rows) await r.update(r.instalmentNo < 12 ? { principalDue: 16_666, interestDue: 4_333 } : { principalDue: 16_674, interestDue: 4_337 });
  expect((await cashier.post(`/loans/${loan.id}/repayments`, { amount: '209.99', method: 'CASH' })).status).toBe(201);
  const before = (await officer.get(`/loans/${loan.id}`)).body.data;

  const dry = await recalcFlatLoans({ apply: false, log: () => {} });
  expect(dry.changed.find((x) => x.loanNo === loan.loanNo)).toMatchObject({ before: '209.99 … 210.11', after: '210.00' });
  expect((await LoanSchedule.findOne({ where: { loanId: loan.id, instalmentNo: 1 } })).principalDue).toBe(16_666); // dry run saved nothing

  await recalcFlatLoans({ apply: true, log: () => {} });
  const sched = (await officer.get(`/loans/${loan.id}/schedule`)).body.data;
  expect(new Set(sched.map((r) => r.principalDue + r.interestDue + r.chargesDue))).toEqual(new Set([21_000]));
  expect(sched.reduce((a, r) => a + r.principalDue, 0)).toBe(200_000);
  expect(sched.reduce((a, r) => a + r.interestDue, 0)).toBe(52_000);
  // The 209.99 paid is re-applied: instalment 1 is short one pesewa, nothing else moved.
  expect(sched[0].principalPaid + sched[0].interestPaid).toBe(20_999);
  const after = (await officer.get(`/loans/${loan.id}`)).body.data;
  expect(after.totalOutstanding).toBe(before.totalOutstanding);
  expect(after.totalPaid).toBe(before.totalPaid);

  // Running it again changes nothing.
  const again = await recalcFlatLoans({ apply: true, log: () => {} });
  expect(again.changed.find((x) => x.loanNo === loan.loanNo)).toBeUndefined();
});

it('the End of day page checks and recalculates (administrators only)', async () => {
  const c = (await officer.post('/customers', { branchId, firstName: 'Button', lastName: 'Split', phone: '0244998876' })).body.data;
  const loan = (await officer.post('/loans', { customerId: c.id, productId, principal: '2000', instalments: 12, frequency: 'MONTHLY' })).body.data;
  await manager.post(`/loans/${loan.id}/approve`);
  await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' });
  const rows = await LoanSchedule.findAll({ where: { loanId: loan.id } });
  for (const r of rows) await r.update(r.instalmentNo < 12 ? { principalDue: 16_666, interestDue: 4_333 } : { principalDue: 16_674, interestDue: 4_337 });

  expect((await manager.get('/eod/recalc-flat')).status).toBe(403);
  const check = (await admin.get('/eod/recalc-flat')).body.data;
  expect(check.changed.map((x) => x.loanNo)).toContain(loan.loanNo);
  const done = await admin.post('/eod/recalc-flat');
  expect(done.status).toBe(200);
  expect(done.body.data.changed.map((x) => x.loanNo)).toContain(loan.loanNo);
  expect((await admin.get('/eod/recalc-flat')).body.data.changed).toHaveLength(0);
  const audit = (await admin.get('/audit?action=loans.recalc_flat_instalments')).body.data;
  expect(audit.length).toBeGreaterThan(0);
});
