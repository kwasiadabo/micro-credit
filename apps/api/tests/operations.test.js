/**
 * Operations: amount-based approvals, waivers, early settlement, restructure, top-up, recoveries, arrears
 * follow-up and promises, SMS, MTN MoMo (mock), the offline field sync, staff performance and commission.
 * Loans in arrears are created with the data import (old disbursement dates).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { today } from '../src/lib/time.js';
import { checkPromises } from '../src/modules/followup/followup.service.js';
import { dailyReminders, dispatch } from '../src/modules/sms/sms.service.js';
import { commissionFor } from '../src/modules/performance/performance.service.js';
import { payrollDaily, payrollStatus } from '../src/modules/finance/payroll.service.js';
import { PayrollRun, SmsMessage } from '../src/models/index.js';
import { api, as, login } from './helpers.js';

const PASS = 'Ops-pass-2026!';
const T = today();
let admin, admin2, manager, officer, cashier;
let branchId, productId, officerUserId;
let n = 0;
const ref = () => `OP${Date.now().toString(36)}${n++}`;

async function customer(first, phone) {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Ops', gender: 'FEMALE', phone: phone ?? `027${String(Math.floor(1000000 + Math.random() * 8999999))}`, occupation: 'Trader' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
}
/** A new loan straight from application to disbursement. */
async function activeLoan(principal = '1000', instalments = 8, cust) {
  const c = cust ?? (await customer('Afua'));
  const a = await officer.post('/loans', { customerId: c.id, productId, principal, instalments, frequency: 'WEEKLY' });
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  expect((await manager.post(`/loans/${a.body.data.id}/approve`)).status).toBe(200);
  const d = await cashier.post(`/loans/${a.body.data.id}/disburse`, { method: 'CASH' });
  expect(d.status, JSON.stringify(d.body)).toBe(200);
  return d.body.data;
}
/** A loan in arrears, brought in with the importer (disbursed `daysAgo`, `paid` repaid). */
async function loanInArrears(daysAgo = 56, paid = '100', penalty = '0') {
  const ext = ref();
  const cr = await api().post('/api/v1/migration/customers?mode=import').set('Authorization', admin.token).attach('file', Buffer.from(`Old customer ID,First name,Last name,Phone,Branch code,Loan officer email\n${ext},Esi,Arrears${ext},0277${String(Math.floor(100000 + Math.random() * 899999))},OPS,o.officer@test.local\n`), 'c.csv');
  expect(cr.body.data?.committed, JSON.stringify(cr.body)).toBe(true);
  const loanRef = ref();
  const r = await api().post('/api/v1/migration/loans?mode=import').set('Authorization', admin.token).attach('file', Buffer.from(`Old loan number,Old customer ID,Product code,Amount disbursed,Disbursement date,Repayment frequency,Number of instalments,Amount repaid so far,Penalties owed\n${loanRef},${ext},OPS-W,1000,${addDays(T, -daysAgo)},WEEKLY,12,${paid},${penalty}\n`), 'l.csv');
  expect(r.body.data?.committed, JSON.stringify(r.body)).toBe(true);
  return (await admin.get(`/loans?q=Arrears${ext}`)).body.data[0];
}

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'OPS', name: 'Operations Branch' })).body.data.id;
  const mk = async (name, email, role, b = branchId) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, ...(b && { branchId: b }), password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return [as(await login(email, PASS)), r.body.data.id];
  };
  [admin2] = await mk('Second Admin', 'o.admin2@test.local', 'ADMIN', null);
  [manager] = await mk('Ophelia Manager', 'o.manager@test.local', 'BRANCH_MANAGER');
  [officer, officerUserId] = await mk('Osei Officer', 'o.officer@test.local', 'LOAN_OFFICER');
  [cashier] = await mk('Owusu Cashier', 'o.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'OPS-W', name: 'Ops Weekly', minPrincipal: '100', maxPrincipal: '100000', minInstalments: 2, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN',
    requireGuarantor: false, defaultDpdThreshold: 30, penaltyMode: 'FIXED_ONCE', penaltyAmount: '20', penaltyGraceDays: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
});

describe('approval limits', () => {
  it('a branch manager approves up to the limit; committee loans need two approvers', async () => {
    expect((await manager.put('/ops/settings', { approvals: { committeeFrom: '40000' } })).status).toBe(403);
    expect((await admin.put('/ops/settings', { approvals: { committeeFrom: '40000' } })).body.data.approvals).toMatchObject({ committeeFrom: 4_000_000, limits: { BRANCH_MANAGER: 1_000_000 } });
    const c = await customer('Big');
    const big = (await officer.post('/loans', { customerId: c.id, productId, principal: '12000', instalments: 10, frequency: 'WEEKLY' })).body.data;
    const r = await manager.post(`/loans/${big.id}/approve`);
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/above GH₵10,000\.00 need approval by head office/);
    expect((await admin.post(`/loans/${big.id}/approve`)).body.data.status).toBe('APPROVED');

    const c2 = await customer('Huge');
    const huge = (await officer.post('/loans', { customerId: c2.id, productId, principal: '45000', instalments: 20, frequency: 'WEEKLY' })).body.data;
    const first = await admin.post(`/loans/${huge.id}/approve`, { notes: 'Strong business' });
    expect(first.body.data).toMatchObject({ status: 'PENDING', approvals: [expect.objectContaining({ name: 'System Administrator' })] });
    expect((await admin.post(`/loans/${huge.id}/approve`)).body.error.code).toBe('ALREADY_APPROVED');
    const second = await admin2.post(`/loans/${huge.id}/approve`);
    expect(second.body.data.status).toBe('APPROVED');
    expect(second.body.data.approvals).toHaveLength(2);
  });

  it('the managing director has no limit by default and can be the second committee approver', async () => {
    expect((await admin.get('/ops/settings')).body.data.approvals.limits).toMatchObject({ MANAGING_DIRECTOR: null });
    const r = await admin.post('/users', { mustChangePassword: false, name: 'Mansa Director', email: 'o.md@test.local', role: 'MANAGING_DIRECTOR', password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const md = as(await login('o.md@test.local', PASS));
    const c = await customer('Committee');
    const loan = (await officer.post('/loans', { customerId: c.id, productId, principal: '60000', instalments: 20, frequency: 'WEEKLY' })).body.data;
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(403); // above the branch manager's limit
    expect((await admin.post(`/loans/${loan.id}/approve`)).body.data.status).toBe('PENDING');
    const second = await md.post(`/loans/${loan.id}/approve`);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body.data).toMatchObject({ status: 'APPROVED', approvals: [expect.anything(), expect.objectContaining({ role: 'MANAGING_DIRECTOR' })] });
  });
});

describe('waivers, early settlement, restructure, top-up and recoveries', () => {
  it('a penalty waiver is asked for by staff and approved by someone else', async () => {
    const loan = await loanInArrears(56, '100', '30'); // penalties owed in the old system come across
    const before = (await admin.get(`/loans/${loan.id}`)).body.data;
    expect(before.penaltyOutstanding).toBeGreaterThan(0);
    const w = await officer.post(`/loans/${loan.id}/waivers`, { kind: 'PENALTY', amount: '20', reason: 'Customer was in hospital' });
    expect(w.status, JSON.stringify(w.body)).toBe(201);
    expect((await officer.post(`/loans/waivers/${w.body.data.id}/approve`)).status).toBe(403);
    expect((await manager.get('/loans/waivers')).body.data.some((x) => x.id === w.body.data.id)).toBe(true);
    expect((await manager.post(`/loans/waivers/${w.body.data.id}/approve`)).body.data.status).toBe('APPROVED');
    const after = (await admin.get(`/loans/${loan.id}`)).body.data;
    expect(after.penaltyOutstanding).toBe(before.penaltyOutstanding - 2_000);
    expect(after.waivers[0]).toMatchObject({ kind: 'PENALTY', status: 'APPROVED' });
  });

  it('early settlement rebates interest not yet due and closes the loan', async () => {
    const loan = await activeLoan('1000', 8);
    const q = (await cashier.get(`/loans/${loan.id}/settlement-quote`)).body.data;
    expect(q).toMatchObject({ principal: 100_000, rebatePct: 100, futureInterest: 20_000, rebate: 20_000, total: 100_000 });
    const s = await cashier.post(`/loans/${loan.id}/settle`, { method: 'CASH' });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const l = (await cashier.get(`/loans/${loan.id}`)).body.data;
    expect(l).toMatchObject({ status: 'CLOSED', totalPaid: 100_000 });
    expect(l.waivers[0]).toMatchObject({ kind: 'EARLY_SETTLEMENT', amount: 20_000 });
  });

  it('restructuring moves the principal owed to a new loan and carries the arrears', async () => {
    const loan = await loanInArrears(70, '200');
    const old = (await admin.get(`/loans/${loan.id}`)).body.data;
    expect((await officer.post(`/loans/${loan.id}/restructure`, { instalments: 10, frequency: 'WEEKLY', reason: 'Business hit by fire' })).status).toBe(403);
    const r = await manager.post(`/loans/${loan.id}/restructure`, { instalments: 10, frequency: 'WEEKLY', ratePct: '10', reason: 'Business hit by fire' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const nl = r.body.data;
    expect(nl).toMatchObject({ status: 'ACTIVE', principal: old.principalOutstanding, restructuredFrom: { id: loan.id }, disbursementMethod: 'RESTRUCTURE', daysPastDue: 0 });
    expect(nl.terms.restructure.carried).toBeGreaterThan(0);
    expect(nl.totalRepayable).toBe(nl.principal + nl.totalInterest + nl.totalCharges);
    const o = (await admin.get(`/loans/${loan.id}`)).body.data;
    expect(o).toMatchObject({ status: 'RESTRUCTURED', totalOutstanding: 0, restructuredInto: { id: nl.id } });
  });

  it('a top-up settles the old loan out of the new one', async () => {
    const c = await customer('Topup');
    const old = await activeLoan('1000', 8, c);
    const app = await officer.post('/loans', { customerId: c.id, productId, principal: '3000', instalments: 12, frequency: 'WEEKLY', topUpOfLoanId: old.id });
    expect(app.status, JSON.stringify(app.body)).toBe(201);
    expect((await officer.post('/loans', { customerId: c.id, productId, principal: '3000', instalments: 12, frequency: 'WEEKLY', topUpOfLoanId: old.id })).body.error.code).toBe('TOPUP_PENDING');
    expect((await manager.post(`/loans/${app.body.data.id}/approve`)).status).toBe(200);
    const d = await cashier.post(`/loans/${app.body.data.id}/disburse`, { method: 'CASH' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    const o = (await cashier.get(`/loans/${old.id}`)).body.data;
    expect(o.status).toBe('CLOSED');
    expect(o.toppedUpBy).toMatchObject({ id: app.body.data.id });
    const reps = (await cashier.get(`/loans/${old.id}/repayments`)).body.data;
    expect(reps[0]).toMatchObject({ method: 'TOP_UP', amount: 100_000 });
    expect((await manager.post(`/repayments/${reps[0].id}/reverse`, { reason: 'Testing the guard' })).body.error.code).toBe('TOP_UP_SETTLEMENT');
    const c2 = (await admin.get('/accounting/status')).body.data.control;
    if (c2.open) expect(c2.ok, JSON.stringify(c2.checks)).toBe(true);
  });

  it('money recovered after a write-off is recorded and can be reversed', async () => {
    const loan = await activeLoan('500', 4);
    expect((await manager.post(`/loans/${loan.id}/write-off`, { reason: 'Customer relocated abroad' })).status).toBe(200);
    expect((await cashier.post(`/loans/${loan.id}/recoveries`, { amount: '999', method: 'CASH' })).status).toBe(400);
    const r = await cashier.post(`/loans/${loan.id}/recoveries`, { amount: '50', method: 'CASH' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await cashier.get(`/loans/${loan.id}`)).body.data.recoveredAmount).toBe(5_000);
    expect((await manager.post(`/repayments/${r.body.data.id}/reverse`, { reason: 'Counterfeit notes' })).status).toBe(200);
    expect((await cashier.get(`/loans/${loan.id}`)).body.data.recoveredAmount).toBe(0);
  });
});

describe('arrears follow-up', () => {
  let loan;
  it('actions and promises are logged; the queue shows the next step', async () => {
    loan = await loanInArrears(42, '0');
    expect((await officer.post(`/ops/loans/${loan.id}/actions`, { type: 'PROMISE' })).status).toBe(400);
    expect((await officer.post(`/ops/loans/${loan.id}/actions`, { type: 'CALL', outcome: 'NO_ANSWER', nextActionDate: T })).status).toBe(201);
    const p = await officer.post(`/ops/loans/${loan.id}/actions`, { type: 'PROMISE', note: 'Will pay after market day', promiseDate: T, promiseAmount: '150' });
    expect(p.body.data).toMatchObject({ outcome: 'PROMISED', promiseStatus: 'OPEN' });
    const q = (await manager.get('/ops/followup')).body.data;
    const row = q.find((x) => x.id === loan.id);
    expect(row).toMatchObject({ actions: 2, promise: expect.objectContaining({ promiseStatus: 'OPEN' }) });
    expect((await officer.put(`/ops/loans/${loan.id}/recovery-officer`, { userId: officerUserId })).status).toBe(403);
    expect((await manager.put(`/ops/loans/${loan.id}/recovery-officer`, { userId: officerUserId })).status).toBe(200);
    expect((await officer.get('/ops/followup?mine=true')).body.data.map((x) => x.id)).toContain(loan.id);
  });

  it('promises are marked kept or broken once their date has passed', async () => {
    await cashier.post(`/loans/${loan.id}/repayments`, { amount: '150', method: 'CASH' });
    const other = await loanInArrears(42, '0');
    await officer.post(`/ops/loans/${other.id}/actions`, { type: 'PROMISE', promiseDate: T, promiseAmount: '100' });
    await checkPromises(addDays(T, 1));
    const a = (await officer.get(`/ops/loans/${loan.id}/actions`)).body.data.find((x) => x.type === 'PROMISE');
    const b = (await officer.get(`/ops/loans/${other.id}/actions`)).body.data.find((x) => x.type === 'PROMISE');
    expect(a.promiseStatus).toBe('KEPT');
    expect(b.promiseStatus).toBe('BROKEN');
  });
});

describe('SMS', () => {
  it('receipts are queued with the payment and sent; reminders once a day; opted-out customers are skipped', async () => {
    const c = await customer('Sms', '0244556677');
    const loan = await activeLoan('800', 4, c);
    await cashier.post(`/loans/${loan.id}/repayments`, { amount: '100', method: 'CASH' });
    await dispatch();
    const msgs = (await manager.get(`/ops/sms?customerId=${c.id}`)).body.data;
    expect(msgs.map((m) => m.event).sort()).toEqual(['DISBURSEMENT', 'REPAYMENT']);
    const receipt = msgs.find((m) => m.event === 'REPAYMENT');
    expect(receipt).toMatchObject({ status: 'SENT', phone: '233244556677' });
    expect(receipt.body).toMatch(/received GHS 100\.00 for loan LN\d{7}/);

    const r1 = await dailyReminders(T);
    const r2 = await dailyReminders(T);
    expect(r2.queued).toBe(0); // one reminder per loan, event and day
    expect(r1.queued).toBeGreaterThanOrEqual(0);

    const quiet = await customer('Quiet');
    await admin.put(`/customers/${quiet.id}`, { notes: 'x' });
    await SmsMessage.sequelize.query('UPDATE Customers SET smsOptOut = 1 WHERE id = :id', { replacements: { id: quiet.id } });
    const m = await manager.post('/ops/sms', { customerId: quiet.id, message: 'Hello from the branch' });
    expect(m.status).toBe(400); // refused outright: staff see why at once
    expect(m.body.error.message).toMatch(/asked not to get text messages/);
  });
});

describe('MTN MoMo (mock)', () => {
  it('a collection is posted once when MTN reports it successful; a failed one posts nothing', async () => {
    const loan = await activeLoan('600', 4);
    const tx = await cashier.post('/ops/momo/collect', { loanId: loan.id, amount: '50', phone: '0241112223' });
    expect(tx.status, JSON.stringify(tx.body)).toBe(201);
    expect(tx.body.data).toMatchObject({ status: 'PENDING', phone: '233241112223' });
    const ok1 = await cashier.post(`/ops/momo/${tx.body.data.referenceId}/check`);
    expect(ok1.body.data.status).toBe('SUCCESSFUL');
    await api().post(`/api/v1/momo/callback?referenceId=${tx.body.data.referenceId}`).send({ status: 'SUCCESSFUL' });
    const reps = (await cashier.get(`/loans/${loan.id}/repayments`)).body.data;
    expect(reps.filter((r) => r.method === 'MOBILE_MONEY')).toHaveLength(1);
    const bad = await cashier.post('/ops/momo/collect', { loanId: loan.id, amount: '50', phone: '0241112220' });
    expect((await cashier.post(`/ops/momo/${bad.body.data.referenceId}/check`)).body.data).toMatchObject({ status: 'FAILED' });
  });

  it('a payout disburses the loan only when the transfer succeeds', async () => {
    const c = await customer('Wallet');
    const a = (await officer.post('/loans', { customerId: c.id, productId, principal: '700', instalments: 4, frequency: 'WEEKLY' })).body.data;
    await manager.post(`/loans/${a.id}/approve`);
    const tx = await cashier.post('/ops/momo/payout', { loanId: a.id, phone: '0245556667' });
    expect(tx.status, JSON.stringify(tx.body)).toBe(201);
    expect((await cashier.get(`/loans/${a.id}`)).body.data.status).toBe('APPROVED');
    await cashier.post(`/ops/momo/${tx.body.data.referenceId}/check`);
    expect((await cashier.get(`/loans/${a.id}`)).body.data).toMatchObject({ status: 'ACTIVE', disbursementMethod: 'MOBILE_MONEY' });
  });
});

describe('repayments on any day', () => {
  it('the repayment form, the field app and MoMo requests take a payment before the first due date, and any day after it', async () => {
    const fresh = await activeLoan('500', 4);
    const { LoanSchedule } = await import('../src/models/index.js');
    const first = await LoanSchedule.findOne({ where: { loanId: fresh.id, instalmentNo: 1 } });
    expect(first.dueDate > T).toBe(true); // nothing due yet
    const early = await cashier.post(`/loans/${fresh.id}/repayments`, { amount: '20', method: 'CASH' });
    expect(early.status, JSON.stringify(early.body)).toBe(201);
    await first.reload();
    expect(first.principalPaid + first.interestPaid + first.chargesPaid).toBe(2000); // paid ahead on instalment 1
    // The field app too.
    const field = (await cashier.post('/ops/field/sync', { items: [{ clientRef: `field-${Date.now()}-early`, type: 'PAYMENT', loanId: fresh.id, amount: '25', method: 'CASH', capturedAt: new Date().toISOString() }] })).body.data.results[0];
    expect(field, JSON.stringify(field)).toMatchObject({ ok: true });
    // MTN MoMo: the customer is asked to pay.
    const momo = await cashier.post('/ops/momo/collect', { loanId: fresh.id, amount: '20', phone: '0241112229' });
    expect(momo.status, JSON.stringify(momo.body)).toBe(201);
    const late = await loanInArrears(21, '0');
    expect((await cashier.post(`/loans/${late.id}/repayments`, { amount: '20', method: 'CASH' })).status).toBe(201);
    // First instalment due 3 days ago and paid, the second not due for 4 days: still taken.
    const ahead = await loanInArrears(10, '200');
    expect(ahead.arrearsAmount).toBe(0);
    expect(ahead.nextDueDate > T).toBe(true);
    const r = await cashier.post(`/loans/${ahead.id}/repayments`, { amount: '20', method: 'CASH' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    // The old setting is gone: saving it changes nothing.
    const { DEFAULT_OPS_SETTINGS } = await import('@mc/shared');
    expect(DEFAULT_OPS_SETTINGS.repayments).toBeUndefined();
  });
});

describe('field app sync', () => {
  it('is off until someone with Operations settings switches it on; phones can still send what they recorded', async () => {
    const loan = await loanInArrears(21, '0');
    const { DEFAULT_OPS_SETTINGS } = await import('@mc/shared');
    expect(DEFAULT_OPS_SETTINGS.fieldApp).toEqual({ enabled: false });
    await admin.put('/ops/settings', { fieldApp: { enabled: false } }); // other test files may have switched it on
    const off = await admin.get('/ops/field/bundle');
    expect(off.status).toBe(403);
    expect(off.body.error.message).toMatch(/Field app is switched off/);
    const kept = await admin.post('/ops/field/sync', { items: [{ clientRef: `field-off-${Date.now()}`, type: 'ACTION', loanId: loan.id, action: { type: 'CALL', outcome: 'NO_ANSWER' } }] });
    expect(kept.body.data.results[0]).toMatchObject({ ok: true });
    expect((await officer.put('/ops/settings', { fieldApp: { enabled: true } })).status).toBe(403);
    const on = await admin.put('/ops/settings', { fieldApp: { enabled: true } });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body.data.fieldApp).toEqual({ enabled: true });
    expect((await admin.get('/ops/field/bundle')).status).toBe(200);
  });

  it('payments recorded offline are posted once, however often they are synced', async () => {
    const loan = await loanInArrears(21, '0');
    const bundle = (await admin.get('/ops/field/bundle')).body.data;
    expect(bundle.rows.some((r) => r.loanId === loan.id)).toBe(true);
    const items = [
      { clientRef: `field-${Date.now()}-a`, type: 'PAYMENT', loanId: loan.id, amount: '40', method: 'CASH', capturedAt: new Date().toISOString() },
      { clientRef: `field-${Date.now()}-b`, type: 'ACTION', loanId: loan.id, action: { type: 'VISIT', outcome: 'REACHED', note: 'Met at the shop', latitude: 5.55, longitude: -0.2 } },
    ];
    const first = (await admin.post('/ops/field/sync', { items })).body.data.results;
    expect(first.every((r) => r.ok)).toBe(true);
    const again = (await admin.post('/ops/field/sync', { items })).body.data.results;
    expect(again[0].receiptNo).toBe(first[0].receiptNo);
    const reps = (await admin.get(`/loans/${loan.id}/repayments`)).body.data;
    expect(reps).toHaveLength(1);
    const acts = (await admin.get(`/ops/loans/${loan.id}/actions`)).body.data;
    expect(acts.filter((a) => a.type === 'VISIT')).toHaveLength(1);
    // Saved on the phone for a loan no longer in the system (e.g. the data was cleared): marked so the phone stops sending it.
    const gone = (await admin.post('/ops/field/sync', { items: [{ clientRef: `field-${Date.now()}-gone`, type: 'PAYMENT', loanId: 99_999_999, amount: '40', method: 'CASH', capturedAt: new Date().toISOString() }] })).body.data.results[0];
    expect(gone).toMatchObject({ ok: false, code: 'LOAN_GONE' });
  });

  it('the same payment saved twice on the phone, or sent twice at once, is posted once unless confirmed', async () => {
    const loan = await loanInArrears(21, '0');
    const pay = (ref, extra = {}) => ({ clientRef: `field-${Date.now()}-${ref}`, type: 'PAYMENT', loanId: loan.id, amount: '25', method: 'CASH', capturedAt: new Date().toISOString(), ...extra });
    // Two sends of the same item at the same moment.
    const one = pay('x');
    const [r1, r2] = await Promise.all([admin.post('/ops/field/sync', { items: [one] }), admin.post('/ops/field/sync', { items: [one] })]);
    expect(r1.body.data.results[0].receiptNo).toBe(r2.body.data.results[0].receiptNo);
    // Saved again with a new reference: refused as a likely duplicate.
    const twice = (await admin.post('/ops/field/sync', { items: [pay('y')] })).body.data.results[0];
    expect(twice).toMatchObject({ ok: false, code: 'POSSIBLE_DUPLICATE' });
    expect((await admin.get(`/loans/${loan.id}/repayments`)).body.data).toHaveLength(1);
    // The officer confirms it is a separate payment.
    const confirmed = (await admin.post('/ops/field/sync', { items: [pay('z', { confirmDuplicate: true })] })).body.data.results[0];
    expect(confirmed.ok).toBe(true);
    expect((await admin.get(`/loans/${loan.id}/repayments`)).body.data).toHaveLength(2);
  });
});

describe('staff performance and commission', () => {
  it('performance per officer; commission is approved by a second person and feeds payroll', async () => {
    const perf = (await manager.get('/ops/performance')).body.data.rows;
    const me = perf.find((p) => p.officerId === officerUserId);
    expect(me.collected).toBeGreaterThan(0);
    expect(me.disbursedCount).toBeGreaterThan(0);
    expect((await officer.get('/ops/performance')).status).toBe(403);
    const period = T.slice(0, 7);
    const run = await admin.post('/ops/commission', { period });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    const line = run.body.data.lines.find((l) => l.officerId === officerUserId);
    expect(line.income).toBe(me.income);
    expect(line.amount).toBe(Math.round(Math.round((me.income * 5) / 100) * line.factor));
    expect((await admin.post(`/ops/commission/${run.body.data.id}/approve`)).status).toBe(403);
    expect((await admin2.post(`/ops/commission/${run.body.data.id}/approve`)).body.data.status).toBe('APPROVED');
    expect((await commissionFor(period)).get(officerUserId)).toBe(line.amount || undefined);
  });
});

describe('reviewing reminders before they are sent', () => {
  it('holds reminders; staff send some and take customers off others', async () => {
    const a = await activeLoan('500', 4);
    const b = await activeLoan('500', 4);
    const due = (await officer.get(`/loans/${a.id}/schedule`)).body.data[0].dueDate;
    const r = await dailyReminders(addDays(due, -1));
    expect(r.queued).toBeGreaterThanOrEqual(2);
    const held = (await manager.get('/ops/sms?status=REVIEW&pageSize=100')).body.data.filter((m) => [a.id, b.id].includes(m.loanId));
    expect(held).toHaveLength(2);
    expect((await dispatch()).sent).toBe(0); // the minute job leaves them alone
    const [keep, drop] = held;
    expect((await officer.post('/ops/sms/remove', { ids: [drop.id] })).status).toBe(403);
    expect((await manager.post('/ops/sms/remove', { ids: [drop.id] })).body.data.removed).toBe(1);
    expect((await manager.post('/ops/sms/release', { ids: [keep.id, drop.id] })).body.data.released).toBe(1); // a removed one can't be sent
    for (let i = 0; i < 50 && (await dispatch()).busy; i += 1) await new Promise((r) => setTimeout(r, 100)); // wait for any send already under way
    const after = (await manager.get('/ops/sms?pageSize=200')).body.data;
    expect(after.find((m) => m.id === keep.id).status).toBe('SENT');
    expect(after.find((m) => m.id === drop.id)).toMatchObject({ status: 'CANCELLED', error: 'Removed by Ophelia Manager' });
  });
});

describe('monthly payroll schedule', () => {
  it('prepares the month on its day, texts payroll staff, reminds on pay day and before PAYE/SSNIT are due', async () => {
    const phone = `0244${String(Math.floor(100000 + Math.random() * 899999))}`;
    const u = await admin.post('/users', { mustChangePassword: false, name: 'Payroll Texted', email: `o.payroll${Date.now()}@test.local`, role: 'ADMIN', phone, password: PASS });
    expect(u.status, JSON.stringify(u.body)).toBe(201);
    const emp = await admin.post('/employees', { staffNo: `S${ref()}`.slice(0, 20), firstName: 'Sched', lastName: 'Uled', branchId, basicSalary: '2000' });
    expect(emp.status).toBe(201);
    const texts = async () => (await SmsMessage.findAll({ where: { event: 'PAYROLL', phone: `233${phone.slice(1)}` } })).map((m) => m.body);

    // Before the prepare day nothing happens; on it the payroll is prepared once.
    expect(await payrollDaily('2020-01-24')).toMatchObject({ prepared: false });
    expect(await PayrollRun.findOne({ where: { period: '2020-01' } })).toBeNull();
    await payrollDaily('2020-01-25');
    await payrollDaily('2020-01-26');
    const runs = await PayrollRun.findAll({ where: { period: '2020-01' } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: 'DRAFT', createdBy: null });
    expect((await texts()).filter((b) => b.includes('has been prepared'))).toHaveLength(1);
    expect((await payrollStatus('2020-01-26')).actions.map((a) => a.kind)).toEqual(['APPROVE']);

    // Pay day passed while still waiting: one reminder; any payroll person may approve a scheduled run.
    await payrollDaily('2020-01-28');
    await payrollDaily('2020-01-29');
    expect((await texts()).filter((b) => b.includes('still waiting for approval'))).toHaveLength(1);
    expect((await payrollStatus('2020-01-29')).actions[0]).toMatchObject({ kind: 'APPROVE', late: true });
    const ok = await admin.post(`/finance/payroll/${runs[0].id}/approve`);
    expect(ok.status, JSON.stringify(ok.body)).not.toBe(403); // no "someone else must approve" block (books may not be open in this suite)
    if (ok.status !== 200) await runs[0].update({ status: 'APPROVED' });

    // Next month: reminder to pay over PAYE and SSNIT on the 10th.
    await payrollDaily('2020-02-10');
    expect((await texts()).filter((b) => b.includes('PAYE') && b.includes('January 2020'))).toHaveLength(1);
    expect((await payrollStatus('2020-02-12')).actions.map((a) => a.kind)).toContain('STATUTORY');

    // Switched off: nothing is prepared.
    expect((await admin.put('/finance/settings', { payroll: { autoPrepare: false } })).status).toBe(200);
    await payrollDaily('2020-03-27');
    expect(await PayrollRun.findOne({ where: { period: '2020-03' } })).toBeNull();
    expect((await admin.put('/finance/settings', { payroll: { autoPrepare: true } })).status).toBe(200);
    // Leave no active employee behind: other suites run this month's payroll and count employees.
    await (await import('../src/models/index.js')).Employee.update({ active: false }, { where: { id: emp.body.data.id } });
  });
});

describe('broadcast text messages', () => {
  it('one message to the branch\'s customers and staff: filtered, personalised, once per number, opted-out left out', async () => {
    const tag = Date.now().toString(36).slice(-5);
    const staffPhone = `0245${String(Math.floor(100000 + Math.random() * 899999))}`;
    expect((await admin.post('/users', { mustChangePassword: false, name: `Bea Staff${tag}`, email: `o.bea${tag}@test.local`, role: 'CASHIER', branchId, phone: staffPhone, password: PASS })).status).toBe(201);
    const keen = await customer(`Keen${tag}`);
    const quiet = await customer(`Quiet${tag}`);
    await (await import('../src/models/index.js')).Customer.update({ smsOptOut: true }, { where: { id: quiet.id } });
    const arrears = await loanInArrears(40, '100');
    const audience = { customers: { loans: 'ALL' }, staff: { roles: [] } };

    expect((await officer.post('/ops/sms/broadcasts/preview', { message: 'Hi', audience })).status).toBe(403);
    const pv = await manager.post('/ops/sms/broadcasts/preview', { message: 'Dear {name}, our office is closed on Friday. {company}', audience });
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.data).toMatchObject({ parts: 1, unicode: false });
    expect(pv.body.data.staff).toBeGreaterThanOrEqual(1);
    expect(pv.body.data.optedOut).toBeGreaterThanOrEqual(1);
    expect(pv.body.data.total).toBe(pv.body.data.customers + pv.body.data.staff);
    expect(pv.body.data.smsUnits).toBe(pv.body.data.total);

    // Loan position: arrears only, or customers without a running loan.
    const inArrears = (await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { customers: { loans: 'IN_ARREARS' } } })).body.data;
    const noLoan = (await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { customers: { loans: 'NO_LOAN' } } })).body.data;
    expect(inArrears.customers).toBeGreaterThanOrEqual(1);
    expect(inArrears.customers + noLoan.customers).toBeLessThanOrEqual(pv.body.data.customers);
    expect((await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: {} })).status).toBe(400);

    // The number changed since the confirmation: refused.
    const stale = await manager.post('/ops/sms/broadcasts', { message: 'Dear {name}, our office is closed on Friday.', audience, expectedTotal: pv.body.data.total + 1 });
    expect(stale.status).toBe(400);
    expect(stale.body.error.message).toMatch(/list has changed/);
    const sent = await manager.post('/ops/sms/broadcasts', { message: 'Dear {name}, our office is closed on Friday.', audience, expectedTotal: pv.body.data.total });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const bId = sent.body.data.id;
    const msgs = await SmsMessage.findAll({ where: { broadcastId: bId } });
    expect(msgs).toHaveLength(pv.body.data.total);
    expect(msgs.find((m) => m.customerId === keen.id).body).toBe(`Dear Keen${tag}, our office is closed on Friday.`);
    expect(msgs.find((m) => m.customerId === quiet.id)).toBeUndefined();
    expect(msgs.find((m) => m.customerId === arrears.customer?.id || m.customerId === arrears.customerId)).toBeTruthy();
    const staffMsg = msgs.find((m) => m.phone === `233${staffPhone.slice(1)}`);
    expect(staffMsg).toMatchObject({ event: 'BROADCAST', body: 'Dear Bea, our office is closed on Friday.' });
    expect(staffMsg.userId).toBeTruthy();
    expect(new Set(msgs.map((m) => m.phone)).size).toBe(msgs.length); // once per number

    const list = (await manager.get('/ops/sms/broadcasts')).body.data;
    expect(list[0]).toMatchObject({ id: bId, recipients: pv.body.data.total, creator: { name: 'Ophelia Manager' } });
    const outbox = (await manager.get(`/ops/sms?broadcastId=${bId}`)).body;
    expect(outbox.meta.total).toBeGreaterThanOrEqual(pv.body.data.customers);
    const audit = (await admin.get(`/audit?entityType=Broadcast&entityId=${bId}`)).body.data;
    expect(audit[0].action).toBe('sms.broadcast');
    // The audit log says what the broadcast said, how many it went to and who; the entry in full lists every text.
    expect(audit[0].summary).toMatch(/sent a broadcast text to .* people: “Dear \{name\}, our office is closed on Friday\.”/);
    expect(audit[0].messageCount).toBe(pv.body.data.total);
    expect(audit[0].customerCount).toBe(msgs.filter((m) => m.customerId).length);
    const one = (await admin.get(`/audit/${audit[0].id}`)).body.data;
    expect(one.messages).toHaveLength(pv.body.data.total);
    expect(one.messages.find((m) => m.customerId === keen.id)).toMatchObject({ kind: 'Broadcast', message: `Dear Keen${tag}, our office is closed on Friday.`, status: expect.stringMatching(/^(Waiting to send|Sent)$/) });
    expect(one.messages.find((m) => m.customerId === keen.id).to).toMatch(new RegExp(`^Keen${tag} .*\\(`));
    expect(one.customers.map((c) => c.id)).toContain(keen.id);
    // Everything done to Keen includes the broadcast.
    expect((await admin.get(`/audit?customerId=${keen.id}&category=messages`)).body.data.map((e) => e.id)).toContain(audit[0].id);
  });

  it('one customer, by typing their number in any common way: named, only within reach, opt-out respected', async () => {
    const tag = Date.now().toString(36).slice(-5);
    const digits = String(Math.floor(1000000 + Math.random() * 8999999));
    const ama = await customer(`Ama${tag}`, `024 ${digits.slice(0, 3)} ${digits.slice(3)}`);
    const typed = `+233 24${digits}`;
    const pv = await manager.post('/ops/sms/broadcasts/preview', { message: 'Dear {name}, please call the office.', audience: { phone: typed } });
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.data).toMatchObject({ total: 1, customers: 1, staff: 0, match: { customerId: ama.id, name: `Ama${tag} Ops` } });

    for (const bad of ['12345', '']) {
      const r = await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { phone: bad } });
      expect(r.status).toBe(400);
    }
    const unknown = await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { phone: '0209999999' } });
    expect(unknown.body.error.message).toMatch(/No customer you can reach/);

    const sent = await manager.post('/ops/sms/broadcasts', { message: 'Dear {name}, please call the office.', audience: { phone: `0${'24'}${digits}` }, expectedTotal: 1 });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const msgs = await SmsMessage.findAll({ where: { broadcastId: sent.body.data.id } });
    expect(msgs.map((m) => ({ customerId: m.customerId, phone: m.phone, body: m.body }))).toEqual([{ customerId: ama.id, phone: `23324${digits}`, body: `Dear Ama${tag}, please call the office.` }]);
    const list = (await manager.get('/ops/sms/broadcasts')).body.data;
    expect(list[0].audience).toMatchObject({ phone: `23324${digits}`, customerId: ama.id });

    // Opted out: shown, but nothing is sent.
    await (await import('../src/models/index.js')).Customer.update({ smsOptOut: true }, { where: { id: ama.id } });
    const quiet = (await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { phone: typed } })).body.data;
    expect(quiet).toMatchObject({ total: 0, optedOut: 1, match: { optedOut: true } });
    const refused = await manager.post('/ops/sms/broadcasts', { message: 'Dear {name}, hello.', audience: { phone: typed } });
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toMatch(/asked not to get text messages/);

    // A customer of another branch is out of a branch manager's reach, not an administrator's.
    const other = (await admin.post('/branches', { code: `BY${Date.now().toString(36).slice(-4).toUpperCase()}`, name: 'Faraway' })).body.data.id;
    const far = await admin.post('/customers', { branchId: other, firstName: `Far${tag}`, lastName: 'Ops', gender: 'MALE', phone: `0277${digits.slice(1)}`, occupation: 'Farmer' });
    expect(far.status, JSON.stringify(far.body)).toBe(201);
    expect((await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { phone: `0277${digits.slice(1)}` } })).status).toBe(400);
    expect((await admin.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { phone: `0277${digits.slice(1)}` } })).body.data.match.customerId).toBe(far.body.data.id);
  });

  it('a branch manager reaches only their own branch; an administrator can choose any', async () => {
    const other = (await admin.post('/branches', { code: `BX${Date.now().toString(36).slice(-4).toUpperCase()}`, name: 'Elsewhere' })).body.data.id;
    const mine = (await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { customers: { branchId: other } } })).body.data;
    const all = (await manager.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { customers: {} } })).body.data;
    expect(mine.customers).toBe(all.customers); // the branch choice is ignored outside their reach
    const adm = (await admin.post('/ops/sms/broadcasts/preview', { message: 'x', audience: { customers: { branchId: other } } })).body.data;
    expect(adm.customers).toBe(0);
  });
});

describe('who gets texts: the customer\'s choice and what the company subscribes to', () => {
  it('staff switch a customer\'s texts off and on, with who, when and why', async () => {
    const c = await customer(`Choice${Date.now().toString(36).slice(-4)}`);
    expect((await cashier.post(`/customers/${c.id}/sms`, { on: false, reason: 'Asked at the branch' })).status).toBe(403);
    expect((await officer.post(`/customers/${c.id}/sms`, { on: false, reason: 'x' })).status).toBe(422);
    expect((await officer.post(`/customers/${c.id}/sms`, { on: true, reason: 'Asked by phone' })).body.error.message).toMatch(/already on/);
    const off = await officer.post(`/customers/${c.id}/sms`, { on: false, reason: 'Asked at the branch' });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    const page = (await manager.get(`/customers/${c.id}`)).body.data;
    expect(page).toMatchObject({ smsOptOut: true, smsChangedBy: 'Osei Officer', smsChangeReason: 'Asked at the branch' });
    expect(page.smsChangedAt).toBeTruthy();
    // No texts while off: staff can't write to them, and system texts are skipped.
    const manual = await manager.post('/ops/sms', { customerId: c.id, message: 'Please call the office.' });
    expect(manual.status).toBe(400);
    expect(manual.body.error.message).toMatch(/asked not to get text messages/);
    const { queueSms } = await import('../src/modules/sms/sms.service.js');
    const fresh = await (await import('../src/models/index.js')).Customer.findByPk(c.id);
    expect((await queueSms({ customer: fresh, event: 'REPAYMENT', values: {} })).toJSON()).toMatchObject({ status: 'SKIPPED', error: 'Customer opted out of SMS' });
    // Back on.
    expect((await officer.post(`/customers/${c.id}/sms`, { on: true, reason: 'Asked by phone' })).status).toBe(200);
    const text = await manager.post('/ops/sms', { customerId: c.id, message: 'Please call the office.' });
    expect(text.status).toBe(201);
    const entries = (await admin.get(`/audit?entityType=Customer&entityId=${c.id}`)).body.data;
    expect(entries.map((a) => a.action)).toEqual(expect.arrayContaining(['customer.sms_off', 'customer.sms_on', 'sms.send']));
    // The text in the audit log: the number it went to, what it said, and the customer.
    const sent = entries.find((a) => a.action === 'sms.send');
    expect(sent.summary).toContain(`on ${text.body.data.phone}: “Please call the office.”`);
    expect(sent.messages[0]).toMatchObject({ phone: text.body.data.phone, message: 'Please call the office.', kind: 'Message' });
    expect(sent.customers).toEqual([expect.objectContaining({ id: c.id, link: `/customers/${c.id}` })]);
    // And in the analysis and the downloads.
    const day = new Date().toISOString().slice(0, 10);
    const summary = (await admin.get(`/audit/summary?customerId=${c.id}`)).body.data;
    expect(summary.entries).toBe(entries.length);
    expect(summary.byActivity.find((a) => a.action === 'sms.send')).toMatchObject({ name: 'Texted customer', entries: 1, people: 1 });
    expect(summary.byPerson.find((x) => x.who === 'Ophelia Manager').byCategory.messages).toBeGreaterThanOrEqual(1);
    const csv = await admin.get(`/audit/export?from=${day}&to=${day}&customerId=${c.id}&format=csv`);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Sent to (numbers)');
    expect(csv.text).toContain(text.body.data.phone);
    const xlsx = await admin.get(`/audit/export?from=${day}&to=${day}&customerId=${c.id}&format=xlsx`).buffer(true).parse((res, cb) => { const b = []; res.on('data', (d) => b.push(d)); res.on('end', () => cb(null, Buffer.concat(b))); });
    expect(xlsx.status).toBe(200);
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['About', 'Entries', 'Text messages', 'Customers affected', 'By person', 'By activity', 'By day']);
    const texts = wb.getWorksheet('Text messages');
    expect(texts.getRow(2).values).toEqual(expect.arrayContaining(['Ophelia Manager', text.body.data.phone, 'Please call the office.']));
    expect(wb.getWorksheet('Customers affected').rowCount - 1).toBe(entries.length);
  });

  it('the company chooses the kinds of text it subscribes to', async () => {
    const { queueSms } = await import('../src/modules/sms/sms.service.js');
    const c = await customer(`Kinds${Date.now().toString(36).slice(-4)}`);
    const row = await (await import('../src/models/index.js')).Customer.findByPk(c.id);
    expect((await manager.put('/ops/settings', { sms: { types: { REPAYMENT: false } } })).status).toBe(403);
    expect((await admin.put('/ops/settings', { sms: { types: { NOPE: false } } })).status).toBe(422);
    const set = await admin.put('/ops/settings', { sms: { types: { REPAYMENT: false, CUSTOM: false, BROADCAST: false } } });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body.data.sms.types).toMatchObject({ REPAYMENT: false, CUSTOM: false, BROADCAST: false, DISBURSEMENT: true, DUE_REMINDER: true });
    try {
      expect((await queueSms({ customer: row, event: 'REPAYMENT', values: {} })).toJSON()).toMatchObject({ status: 'SKIPPED', error: 'Company not subscribed to payment receipts' });
      expect((await queueSms({ customer: row, event: 'DISBURSEMENT', values: {} })).status).toBe('QUEUED');
      expect((await manager.post('/ops/sms', { customerId: c.id, message: 'Hello there' })).body.error.message).toMatch(/does not subscribe to messages written by staff/);
      const audience = { customers: { loans: 'ALL' } };
      expect((await manager.post('/ops/sms/broadcasts/preview', { message: 'Hello all', audience })).status).toBe(200); // still counted
      const b = await manager.post('/ops/sms/broadcasts', { message: 'Hello all', audience });
      expect(b.status).toBe(400);
      expect(b.body.error.message).toMatch(/does not subscribe to broadcasts/);
    } finally {
      await admin.put('/ops/settings', { sms: { types: { REPAYMENT: true, CUSTOM: true, BROADCAST: true } } });
      await SmsMessage.update({ status: 'CANCELLED' }, { where: { customerId: c.id, status: 'QUEUED' } });
    }
  });
});

describe('SMS sender ID', () => {
  it('is set in Operations settings, checked the way networks need it, and used for every text', async () => {
    const env = (await import('../src/config/env.js')).default;
    const { sendNalo } = await import('../src/modules/sms/sms.service.js');
    for (const bad of ['AB', 'TwelveLetter', '-FTG', 'FTG_Consult', 'FTG!']) {
      const r = await admin.put('/ops/settings', { sms: { senderId: bad } });
      expect(r.status, bad).toBe(422);
    }
    expect((await manager.put('/ops/settings', { sms: { senderId: 'FTGConsult' } })).status).toBe(403);
    for (const good of ['FTG-Consult', 'F.T.G', 'A&B Loans']) expect((await admin.put('/ops/settings', { sms: { senderId: good } })).status, good).toBe(200);
    const ok = await admin.put('/ops/settings', { sms: { senderId: ' FTGConsult ' } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.sms.senderId).toBe('FTGConsult');
    expect((await admin.get('/ops/settings')).body.data).toMatchObject({ sms: { senderId: 'FTGConsult' }, smsDefaultSender: env.SMS_SENDER_ID });

    const sentWith = async () => {
      const saved = env.NALO_AUTH_KEY;
      env.NALO_AUTH_KEY = 'k';
      const realFetch = globalThis.fetch;
      let body;
      globalThis.fetch = async (u) => { body = Object.fromEntries(new URL(String(u)).searchParams); return new Response('1701|0241234567|j'); };
      try { await sendNalo('233241234567', 'Hi'); } finally { globalThis.fetch = realFetch; env.NALO_AUTH_KEY = saved; }
      return body.source;
    };
    expect(await sentWith()).toBe('FTGConsult');
    // Emptied: back to the server's default, at once.
    expect((await admin.put('/ops/settings', { sms: { senderId: '' } })).body.data.sms.senderId).toBeNull();
    expect(await sentWith()).toBe(env.SMS_SENDER_ID);
  });
});

describe('SMS delivery reports', () => {
  it('Nalo is given a secret callback address; its reports mark messages delivered or not, in any common shape', async () => {
    const crypto = await import('node:crypto');
    const env = (await import('../src/config/env.js')).default;
    const { deliveryUrl, readStatus } = await import('../src/modules/sms/delivery.js');
    const { sendNalo } = await import('../src/modules/sms/sms.service.js');
    const token = crypto.createHmac('sha256', env.JWT_SECRET).update('sms-delivery-reports').digest('hex').slice(0, 32);

    // No https address (a laptop): no callback is asked for.
    expect(deliveryUrl()).toBeNull();
    const saved = { url: env.SMS_DELIVERY_URL, key: env.NALO_AUTH_KEY };
    env.SMS_DELIVERY_URL = 'https://loans.example.com/';
    env.NALO_AUTH_KEY = 'k';
    const realFetch = globalThis.fetch;
    let sentBody;
    globalThis.fetch = async (url) => { sentBody = Object.fromEntries(new URL(String(url)).searchParams); return new Response('1701|0241234567|api.test.1'); };
    try {
      expect(await sendNalo('233241234567', 'Hello')).toEqual({ providerRef: 'api.test.1' });
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(env, { SMS_DELIVERY_URL: saved.url, NALO_AUTH_KEY: saved.key });
    }
    expect(sentBody).toMatchObject({ key: 'k', destination: '0241234567', dlr: '1', callback_url: `https://loans.example.com/api/v1/sms/delivery/${token}` });

    const tag = Date.now().toString(36);
    const mk = (ref) => SmsMessage.create({ phone: '233241234567', event: 'CUSTOM', body: 'x', status: 'SENT', provider: 'nalo', providerRef: ref, sentAt: new Date() });
    const [a, b, c] = await Promise.all([mk(`api.${tag}.a`), mk(`api.${tag}.b`), mk(`api.${tag}.c`)]);
    const hook = (path) => api().post(`/api/v1/sms/delivery/${path}`);

    expect((await hook('0'.repeat(32)).send({ job_id: a.providerRef, status: 'DELIVRD' })).status).toBe(404);
    expect((await hook('nope').send({})).status).toBe(404);

    // JSON body
    const r1 = await hook(token).send({ job_id: a.providerRef, status: 'DELIVRD' });
    expect(r1.body).toEqual({ ok: true, updated: 1 });
    // a query string (GET), with a reason
    expect((await api().get(`/api/v1/sms/delivery/${token}?message_id=${b.providerRef}&status=UNDELIV&reason=Sender%20ID%20not%20registered`)).body.updated).toBe(1);
    // a form post, then a list
    expect((await hook(token).type('form').send({ msgid: c.providerRef, dlr_status: 'ACCEPTD' })).body.updated).toBe(1);
    expect((await hook(token).send([{ jobId: c.providerRef, Status: 'REJECTD', description: 'Blocked by network' }, { job_id: 'nobody', status: 'DELIVRD' }])).body.updated).toBe(1);
    // a late "accepted" does not undo "delivered"
    await hook(token).send({ job_id: a.providerRef, status: 'ACCEPTD' });

    await Promise.all([a, b, c].map((m) => m.reload()));
    expect(a).toMatchObject({ delivery: 'DELIVERED', deliveryNote: 'DELIVRD' });
    expect(a.deliveredAt).toBeTruthy();
    expect(b).toMatchObject({ delivery: 'NOT_DELIVERED', deliveryNote: 'UNDELIV: Sender ID not registered' });
    expect(c).toMatchObject({ delivery: 'NOT_DELIVERED', deliveryNote: 'REJECTD: Blocked by network' });
    expect(['DELIVERED', 'delivered', 'Success'].map(readStatus)).toEqual(['DELIVERED', 'DELIVERED', 'DELIVERED']);
    expect(['EXPIRED', 'FAILED', 'ACCEPTED', 'whatever'].map(readStatus)).toEqual(['NOT_DELIVERED', 'NOT_DELIVERED', 'PENDING', null]);

    // Nalo's real report: its own "mid", not our job id; matched by number to the latest open message.
    const num = `2335${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const older = await SmsMessage.create({ phone: num, event: 'CUSTOM', body: 'x', status: 'SENT', provider: 'nalo', providerRef: `api.3.${tag}.old`, sentAt: new Date(Date.now() - 60_000), delivery: 'DELIVERED' });
    const latest = await SmsMessage.create({ phone: num, event: 'TEST', body: 'x', status: 'SENT', provider: 'nalo', providerRef: `api.3.${tag}.new`, sentAt: new Date() });
    const nalo = { mid: `api.0310778.20261216.1797438841.4710863.${tag}`, msisdn: num, source: 'FTG-Consult', network: 'VODAFONE', status: 'DELIVRD', status_code: '000', delivery_date: '2026-12-16T16:34:06Z' };
    expect((await hook(token).send(nalo)).body.updated).toBe(1);
    expect(await latest.reload()).toMatchObject({ delivery: 'DELIVERED', deliveryNote: 'DELIVRD' });
    expect((await older.reload()).deliveredAt).toBeNull();
    // A number with nothing open is not matched.
    expect((await hook(token).send({ ...nalo, msisdn: '233209999998' })).body.updated).toBe(0);

    // The outbox can be filtered by it.
    const notDelivered = (await admin.get('/ops/sms?delivery=NOT_DELIVERED&pageSize=100')).body.data.map((m) => m.id);
    expect(notDelivered).toEqual(expect.arrayContaining([b.id, c.id]));
    expect(notDelivered).not.toContain(a.id);
    expect((await admin.get('/ops/sms?delivery=DELIVERED&pageSize=100')).body.data.map((m) => m.id)).toContain(a.id);
  });
});

describe('holiday greetings (08:00 job)', () => {
  it('greets customers on a holiday once, with its own message or the default; skips holidays set to send nothing', async () => {
    const { holidayGreetings, holidayOn, nextHolidayGreeting } = await import('../src/modules/sms/holiday.service.js');
    const tag = Date.now().toString(36).slice(-4);
    const greeted = await customer(`Holi${tag}`);
    // A one-off holiday with its own message, an "every year" one using the default, and one set to send nothing.
    expect((await admin.post('/calendar/holidays', { date: '2031-03-14', name: `Founders ${tag}`, greeting: 'Dear {name}, happy {holiday} from all of us at {company}!' })).status).toBe(201);
    expect((await admin.post('/calendar/holidays', { date: '2020-11-11', name: `Harvest ${tag}`, recurring: true })).status).toBe(201);
    expect((await admin.post('/calendar/holidays', { date: '2031-06-02', name: `Quiet ${tag}`, greet: false })).status).toBe(201);

    expect((await holidayGreetings('2031-03-13')).reason).toBe('Not a holiday');
    const r = await holidayGreetings('2031-03-14');
    expect(r).toMatchObject({ sent: true, holiday: `Founders ${tag}` });
    expect(r.customers).toBeGreaterThanOrEqual(1);
    const b = await (await import('../src/models/index.js')).Broadcast.findOne({ where: { holidayDate: '2031-03-14' } });
    expect(b).toMatchObject({ createdBy: null, recipients: r.total });
    const mine = await SmsMessage.findOne({ where: { broadcastId: b.id, customerId: greeted.id } });
    expect(mine.body).toMatch(new RegExp(`^Dear Holi${tag}, happy Founders ${tag} from all of us at .+!$`));
    expect((await holidayGreetings('2031-03-14')).reason).toMatch(/already been greeted/); // the job ran again: nothing more

    // Every year: matched on day and month, default wording.
    expect((await holidayOn('2033-11-11')).name).toBe(`Harvest ${tag}`);
    const y = await holidayGreetings('2033-11-11');
    expect(y.sent).toBe(true);
    const yb = await (await import('../src/models/index.js')).Broadcast.findOne({ where: { holidayDate: '2033-11-11' } });
    expect((await SmsMessage.findOne({ where: { broadcastId: yb.id, customerId: greeted.id } })).body).toMatch(new RegExp(`^Happy Harvest ${tag}, Holi${tag}! Thank you for being with us\\.`));
    expect((await holidayGreetings('2031-06-02')).reason).toBe(`No greeting set for Quiet ${tag}`);

    // Switched off: nothing is sent.
    expect((await admin.put('/ops/settings', { sms: { holidayGreetings: { enabled: false } } })).status).toBe(200);
    expect((await holidayGreetings('2034-11-11')).reason).toMatch(/switched off/);
    expect((await admin.put('/ops/settings', { sms: { holidayGreetings: { enabled: true } } })).status).toBe(200);

    // The settings page shows what goes out next; managers cannot run it.
    const next = await nextHolidayGreeting('2031-03-10');
    expect(next).toMatchObject({ date: '2031-03-14', custom: true, sent: { broadcastId: b.id } });
    expect((await admin.get('/ops/sms/holiday-greetings/next')).status).toBe(200);
    expect((await manager.post('/ops/sms/holiday-greetings')).status).toBe(403);
    const audit = (await admin.get(`/audit?entityType=Broadcast&entityId=${b.id}`)).body.data[0];
    expect(audit).toMatchObject({ action: 'sms.broadcast', userId: null, ip: 'scheduler' });
  });
});

describe('monthly text allowance (set by Variable-X)', () => {
  const setTexts = async ({ smsAllowance }) => { (await import('../src/config/env.js')).default.SMS_ALLOWANCE = smsAllowance ?? undefined; };
  /** Send whatever is queued, waiting for a run already under way. */
  const settle = async () => {
    for (let i = 0; i < 100; i += 1) {
      const r = await dispatch();
      if (!r.busy && !r.sent && !r.failed) return;
      if (r.busy) await new Promise((ok) => setTimeout(ok, 50));
    }
  };
  const textTo = async (c, message) => {
    const r = await manager.post('/ops/sms', { customerId: c.id, message });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await settle();
    return SmsMessage.findByPk(r.body.data.id);
  };
  afterAll(() => setTexts({ smsAllowance: null }));

  it('counts each text (a long one as two); past the allowance texts keep going and are counted for next month\'s bill', async () => {
    await settle();
    const c = await customer(`Tex${Date.now().toString(36).slice(-5)}`);
    const before = (await manager.get('/ops/sms/texts')).body.data;
    expect(before).toMatchObject({ limited: true }); // the band's texts
    expect(before.allowance).toBeGreaterThanOrEqual(1_200);
    expect((await officer.get('/ops/sms/texts')).status).toBe(403);

    await setTexts({ smsAllowance: before.used + 1 });
    expect((await manager.get('/ops/sms/texts')).body.data).toMatchObject({ limited: true, includedLeft: 1, extra: 0, low: true });

    expect(await textTo(c, 'One included text')).toMatchObject({ status: 'SENT', parts: 1 });
    expect((await manager.get('/ops/sms/texts')).body.data).toMatchObject({ includedLeft: 0, extra: 0, over: false });

    expect(await textTo(c, `A long message. ${'x'.repeat(170)}`)).toMatchObject({ status: 'SENT', parts: 2 });
    expect((await manager.get('/ops/sms/texts')).body.data).toMatchObject({ includedLeft: 0, extra: 2, rate: 5, extraCost: 10, over: true });
    // A broadcast still goes out.
    expect((await manager.post('/ops/sms/broadcasts', { message: 'Dear {name}, hello.', audience: { phone: c.phone } })).status).toBe(201);
  });
});
