/**
 * Transaction monitoring: the rules raise alerts once each; compliance clears them or escalates them to a
 * suspicious transaction report.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_COMPLIANCE_SETTINGS } from '@mc/shared';
import { as, login } from './helpers.js';

const PASS = 'Monitor-pass-2026';
let admin, manager, officer, cashier, auditor;
let branchId, productId, managerId;
let seq = 0;

const register = async (first, extra = {}) => {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Monitor', phone: `023${String(6400000 + (seq += 1) * 7717).padStart(7, '0')}`, ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const activeLoan = async (customerId) => {
  const l = (await officer.post('/loans', { customerId, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' })).body.data;
  expect((await manager.post(`/loans/${l.id}/approve`)).status).toBe(200);
  expect((await cashier.post(`/loans/${l.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  return l;
};
const pay = async (loanId, amount) => {
  const r = await cashier.post(`/loans/${loanId}/repayments`, { amount, method: 'CASH' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'MON', name: 'Monitor Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return [as(await login(email, PASS)), r.body.data.id];
  };
  [manager, managerId] = await mk('Mon Manager', 'mon.manager@test.local', 'BRANCH_MANAGER');
  [officer] = await mk('Mon Officer', 'mon.officer@test.local', 'LOAN_OFFICER');
  [cashier] = await mk('Mon Cashier', 'mon.cashier@test.local', 'CASHIER');
  [auditor] = await mk('Mon Auditor', 'mon.auditor@test.local', 'AUDITOR');
  const p = await admin.post('/products', {
    code: 'MON-W', name: 'Monitor Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
  const s = await admin.put('/compliance/settings', {
    ctrThreshold: '300',
    monitoring: { windowDays: 7, largeRepaymentPct: 30, largeRepaymentFrom: '100', earlyPayoffPct: 25, reversalsPerStaff: 2, sharedPhone: 3, sharedAddress: 3 },
  });
  expect(s.status, JSON.stringify(s.body)).toBe(200);
});

afterAll(async () => {
  const d = DEFAULT_COMPLIANCE_SETTINGS;
  await admin.put('/compliance/settings', { ctrThreshold: String(d.ctrThreshold / 100), monitoring: { ...d.monitoring, largeRepaymentFrom: String(d.monitoring.largeRepaymentFrom / 100) } });
});

describe('transaction monitoring', () => {
  let alerts;
  const mine = (rule, pred = () => true) => alerts.filter((a) => a.rule === rule && pred(a));

  it('raises an alert for each pattern, once', async () => {
    // Structuring: 200 + 150 cash, each under the GH¢300 threshold.
    const s = await register('Split');
    const sl = await activeLoan(s.id);
    await pay(sl.id, '200');
    await pay(sl.id, '150');
    // Large repayment: 400 of a 1,000 loan (30% or more).
    const big = await register('Big');
    const bl = await activeLoan(big.id);
    await pay(bl.id, '400');
    // Early payoff: paid off on the day it was paid out.
    const early = await register('Early');
    const el = await activeLoan(early.id);
    const st = await cashier.post(`/loans/${el.id}/settle`, { method: 'BANK_TRANSFER' });
    expect(st.status, JSON.stringify(st.body)).toBe(201);
    // Frequent reversals by the manager.
    const rv = await register('Reverse');
    const rl = await activeLoan(rv.id);
    for (const amt of ['10', '20']) {
      const rep = await pay(rl.id, amt);
      expect((await manager.post(`/repayments/${rep.id}/reverse`, { reason: 'Posted by mistake' })).status).toBe(200);
    }
    // Three customers on one phone.
    const phone = '0249990001';
    for (const n of ['Ama', 'Akua', 'Abena']) await register(n, { phone, confirmDuplicate: true });

    expect((await manager.post('/compliance/monitoring/run')).status, 'compliance only').toBe(403);
    const run = await admin.post('/compliance/monitoring/run');
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    alerts = (await auditor.get('/compliance/monitoring/alerts?status=OPEN')).body.data;

    expect(mine('STRUCTURING', (a) => a.customerId === s.id)).toHaveLength(1);
    expect(mine('STRUCTURING', (a) => a.customerId === s.id)[0]).toMatchObject({ amount: 35_000, ruleLabel: 'Cash split under the reporting threshold' });
    expect(mine('LARGE_REPAYMENT', (a) => a.loanId === bl.id)).toHaveLength(1);
    expect(mine('EARLY_PAYOFF', (a) => a.loanId === el.id)).toHaveLength(1);
    expect(mine('FREQUENT_REVERSALS', (a) => a.staffId === managerId)).toHaveLength(1);
    expect(mine('SHARED_PHONE', (a) => a.details.includes('0249990001'))).toHaveLength(1);

    const again = await admin.post('/compliance/monitoring/run');
    expect(again.body.data.total, 'not raised twice').toBe(0);
    expect((await manager.get('/compliance/monitoring/alerts')).status).toBe(403);
  });

  it('compliance clears an alert or escalates it to a suspicious transaction report', async () => {
    const [structure] = mine('STRUCTURING', () => true);
    const [phone] = mine('SHARED_PHONE', (a) => a.details.includes('0249990001'));
    expect((await auditor.post(`/compliance/monitoring/alerts/${phone.id}/review`, { decision: 'CLEARED', notes: 'Three sisters, one phone' })).status).toBe(403);
    const c = await admin.post(`/compliance/monitoring/alerts/${phone.id}/review`, { decision: 'CLEARED', notes: 'Three sisters sharing one phone; met them' });
    expect(c.body.data).toMatchObject({ status: 'CLEARED', reviewNotes: 'Three sisters sharing one phone; met them' });
    const e = await admin.post(`/compliance/monitoring/alerts/${structure.id}/review`, { decision: 'ESCALATED', notes: 'No business reason for splitting the cash' });
    expect(e.status, JSON.stringify(e.body)).toBe(200);
    expect(e.body.data).toMatchObject({ status: 'ESCALATED', reportNo: expect.any(String) });
    const reports = (await admin.get('/compliance/suspicious?status=OPEN')).body.data;
    expect(reports.find((r) => r.reportNo === e.body.data.reportNo).grounds).toMatch(/Cash split under the reporting threshold/);
    expect((await admin.post(`/compliance/monitoring/alerts/${structure.id}/review`, { decision: 'CLEARED', notes: 'Second look at this one' })).status).toBe(400);
  });
});
