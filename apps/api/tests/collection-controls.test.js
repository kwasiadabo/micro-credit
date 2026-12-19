/**
 * Making loan officers account for what they collect: days not accounted for (warning and evening text), the
 * optional block on collecting, the receipt-check line in customer texts, and the shortage register.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { today } from '../src/lib/time.js';
import { as, login } from './helpers.js';
import { Employee, Journal, JournalLine, GlAccount, PayrollRun, Repayment, SmsMessage } from '../src/models/index.js';
import { bookSettings } from '../src/modules/accounting/gl.service.js';
import { eveningAccountsAlert, resetEveningAlert } from '../src/modules/collections/accounts.service.js';
import { queueSms } from '../src/modules/sms/sms.service.js';

const PASS = 'Controls-pass-2026!';
const T = today();
const PERIOD = T.slice(0, 7);
let admin, manager, accountant, officer, cashier;
let officerId, managerId, branchId, loan, customer;

const pay = async (amount, who = officer) => {
  const r = await who.post(`/loans/${loan.id}/repayments`, { amount, method: 'CASH', paymentDate: T });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
/** Undo a payment (the proper way, so the loan and the ledger stay right). */
const reverse = async (repaymentId) => {
  const r = await manager.post(`/repayments/${repaymentId}/reverse`, { reason: 'Test payment, not real' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
};
/** Move a payment to an earlier day (as if it had been taken then). */
const moveTo = (repayment, date) => Repayment.update({ paymentDate: date }, { where: { id: repayment.id } });
const take = (date, declared, extra = {}) => manager.get(`/collections/accounts/${officerId}?date=${date}`).then(async (d) => {
  const recordedSeen = d.body.data.receipts.reduce((a, r) => a + r.amount, 0);
  return manager.put(`/collections/accounts/${officerId}`, { date, declared: { CASH: declared }, recordedSeen, ...extra });
});
const setOps = async (patch) => {
  const s = await bookSettings();
  await s.update({ opsSettings: { ...(s.opsSettings ?? {}), ...patch } });
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  const b = await admin.post('/branches', { code: 'CC1', name: 'CC1 Branch', phone: '0302000111' });
  expect(b.status, JSON.stringify(b.body)).toBe(201);
  branchId = b.body.data.id;
  const mk = async (name, email, role, extra = {}) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, password: PASS, ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return [as(await login(email, PASS)), r.body.data.id];
  };
  [manager, managerId] = await mk('Cobby Manager', 'cc.manager@test.local', 'BRANCH_MANAGER', { branchId, phone: '0244555101' });
  [accountant] = await mk('Comfort Accountant', 'cc.accountant@test.local', 'ACCOUNTANT');
  [officer, officerId] = await mk('Coffie Officer', 'cc.officer@test.local', 'LOAN_OFFICER', { branchId });
  [cashier] = await mk('Cudjoe Cashier', 'cc.cashier@test.local', 'CASHIER', { branchId });
  const p = await admin.post('/products', {
    code: 'CC-W', name: 'Controls Weekly', minPrincipal: '100', maxPrincipal: '100000', minInstalments: 2, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN',
    requireGuarantor: false, defaultDpdThreshold: 30, penaltyMode: 'FIXED_ONCE', penaltyAmount: '20', penaltyGraceDays: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  const c = await officer.post('/customers', { branchId, firstName: 'Esi', lastName: 'Control', gender: 'FEMALE', phone: '0244100301', occupation: 'Trader' });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  customer = c.body.data;
  const a = await officer.post('/loans', { customerId: customer.id, productId: p.body.data.id, principal: '2000', instalments: 8, frequency: 'WEEKLY' });
  expect((await manager.post(`/loans/${a.body.data.id}/approve`)).status).toBe(200);
  const d = await cashier.post(`/loans/${a.body.data.id}/disburse`, { method: 'CASH' });
  expect(d.status, JSON.stringify(d.body)).toBe(200);
  loan = d.body.data;
});

afterAll(async () => {
  await setOps({ collections: { eveningAlert: true, eveningAt: '18:00', blockAfterDays: null, blockSince: null } });
});

describe('receipt check in customer texts', () => {
  it("the payout notice tells the customer to call the branch if a payment brings no receipt", async () => {
    const sms = await SmsMessage.findOne({ where: { loanId: loan.id, event: 'DISBURSEMENT' } });
    expect(sms.body).toMatch(/Always get a text receipt when you pay\. No receipt\? Call 0302000111\.$/);
    const receipt = await pay('10', cashier);
    expect((await SmsMessage.findOne({ where: { loanId: loan.id, event: 'REPAYMENT' }, order: [['id', 'DESC']] })).body).not.toMatch(/No receipt/);
    await reverse(receipt.id);
  });

  it('{phone} in a template is the branch phone (it was always empty)', async () => {
    const m = await queueSms({ customer: { ...customer, smsOptOut: false }, loan, event: 'ARREARS', values: { loanNo: loan.loanNo, days: 3, arrears: '10.00' } });
    expect(m.body).toMatch(/or call 0302000111\./);
    expect(m.body).not.toMatch(/No receipt/); // the line is not on arrears notices
  });
});

describe('days not accounted for', () => {
  let old;

  it('lists an officer day with no account, for managers and for the officer', async () => {
    old = await pay('40');
    await moveTo(old, addDays(T, -4));
    const r = await manager.get('/collections/accounts/missing');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.rows).toEqual([expect.objectContaining({ officerId, officer: 'Coffie Officer', date: addDays(T, -4), receipts: 1, recorded: 4_000 })]);
    expect(r.body.data).toMatchObject({ officers: 1, total: 4_000, oldest: addDays(T, -4), block: null });
    expect((await officer.get('/collections/accounts/missing')).status).toBe(403);
    const mine = (await officer.get('/collections/accounts/mine')).body.data;
    expect(mine).toMatchObject({ blockedBy: null, open: [expect.objectContaining({ date: addDays(T, -4), recorded: 4_000 })] });
  });

  it('the evening text names the officers yet to account, to the branch manager only', async () => {
    const today_ = await pay('25');
    resetEveningAlert();
    expect(await eveningAccountsAlert(new Date(`${T}T09:00:00Z`))).toBeNull(); // not yet time
    resetEveningAlert();
    const sent = await eveningAccountsAlert(new Date(`${T}T18:05:00Z`));
    expect(sent.texts).toBeGreaterThan(0);
    const texts = await SmsMessage.findAll({ where: { event: 'ACCOUNTS', dedupeKey: `accounts-evening:${T}:${branchId}:${managerId}` } });
    expect(texts).toHaveLength(1);
    expect(texts[0].body).toMatch(/^Daily accounts, CC1 Branch: Not yet accounted today: Coffie Officer GH¢25\.00\. Earlier days still open: 1 \(Coffie Officer\)\./);
    expect(texts[0].phone).toBe('233244555101');
    // Once a day.
    expect(await eveningAccountsAlert(new Date(`${T}T18:06:00Z`))).toBeNull();
    resetEveningAlert();
    await eveningAccountsAlert(new Date(`${T}T18:07:00Z`));
    expect(await SmsMessage.count({ where: { dedupeKey: `accounts-evening:${T}:${branchId}:${managerId}` } })).toBe(1);
    await reverse(today_.id);
  });

  it('can stop an officer collecting until the old day is accounted for; offline payments still sync', async () => {
    const on = await admin.put('/ops/settings', { collections: { blockAfterDays: 1 } });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body.data.collections).toMatchObject({ blockAfterDays: 1, blockSince: T });
    // Days before the block was switched on don't count…
    expect((await officer.get('/collections/accounts/mine')).body.data.blockedBy).toBeNull();
    await reverse((await pay('5')).id);
    // …so count from earlier (as if switched on a week ago).
    const s = await bookSettings();
    await s.update({ opsSettings: { ...s.opsSettings, collections: { ...s.opsSettings.collections, blockSince: addDays(T, -7) } } });
    expect((await officer.get('/collections/accounts/mine')).body.data.blockedBy).toBe(addDays(T, -4));
    const refused = await officer.post(`/loans/${loan.id}/repayments`, { amount: '5', method: 'CASH', paymentDate: T });
    expect(refused.status).toBe(403);
    expect(refused.body.error).toMatchObject({ code: 'ACCOUNT_OVERDUE' });
    expect(refused.body.error.message).toMatch(/have not been accounted for/);
    expect((await admin.put('/ops/settings', { fieldApp: { enabled: true } })).status).toBe(200);
    expect((await officer.get('/ops/field/bundle')).body.error.code).toBe('ACCOUNT_OVERDUE');
    const clientRef = `cc-offline-${Date.now()}`;
    const synced = await officer.post('/ops/field/sync', { items: [{ clientRef, type: 'PAYMENT', loanId: loan.id, amount: '5', method: 'CASH' }] });
    expect(synced.body.data.results[0]).toMatchObject({ ok: true });
    await reverse((await Repayment.findOne({ where: { clientRef } })).id);
    // The office is not blocked.
    const office = await cashier.post(`/loans/${loan.id}/repayments`, { amount: '5', method: 'CASH', paymentDate: T });
    expect(office.status).toBe(201);
    await reverse(office.body.data.id);
    expect((await manager.get('/collections/accounts/missing')).body.data.block).toEqual({ afterDays: 1, since: addDays(T, -7) });

    // The manager takes the old day's account: the officer may collect again.
    expect((await take(addDays(T, -4), '40')).status).toBe(200);
    expect((await officer.get('/collections/accounts/mine')).body.data).toMatchObject({ blockedBy: null, open: [] });
    expect((await manager.get('/collections/accounts/missing')).body.data.rows.filter((r) => r.officerId === officerId)).toEqual([]);
    const off = await admin.put('/ops/settings', { collections: { blockAfterDays: null } });
    expect(off.body.data.collections).toMatchObject({ blockAfterDays: null, blockSince: null });
  });
});

describe('shortage register', () => {
  const D1 = addDays(T, -2);
  const D2 = addDays(T, -1);
  let shortageId, swapped;

  it('a short account is money the officer owes; corrections follow it', async () => {
    await moveTo(await pay('100'), D1);
    const r = await take(D1, '70', { notes: 'Says GH¢30 is at home' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    let list = (await manager.get(`/collections/shortages?officerId=${officerId}`)).body.data;
    expect(list.rows).toEqual([expect.objectContaining({ date: D1, amount: 3_000, owed: 3_000, status: 'OPEN', recovered: 0 })]);
    shortageId = list.rows[0].id;
    expect(list.officers).toEqual([expect.objectContaining({ officerId, officer: 'Coffie Officer', count: 1, short: 3_000, owed: 3_000, open: 1 })]);
    expect((await take(D1, '80', { notes: 'Found GH¢10 more' })).status).toBe(200);
    list = (await manager.get(`/collections/shortages?officerId=${officerId}`)).body.data;
    expect(list.rows[0]).toMatchObject({ id: shortageId, amount: 2_000, owed: 2_000 });
    expect((await officer.get('/collections/shortages')).status).toBe(403);
  });

  it('paid back in cash: reduces Cash shortages and overages; the account cannot then shrink below it', async () => {
    const r = await manager.post(`/collections/shortages/${shortageId}/recover`, { amount: '5', method: 'CASH', reference: 'Paid at the counter' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ recovered: 500, owed: 1_500, status: 'OPEN', recoveries: [expect.objectContaining({ amount: 500, method: 'CASH' })] });
    const journal = await Journal.findOne({ where: { sourceType: 'SHORTAGE', sourceId: String(shortageId) }, include: [{ model: JournalLine, as: 'lines', include: [{ model: GlAccount, as: 'account' }] }] });
    expect(journal.lines.map((l) => [l.account.code, l.debit, l.credit])).toEqual(expect.arrayContaining([['5110', 0, 500], [expect.stringMatching(/^1010/), 500, 0]]));
    expect(journal.lines).toHaveLength(2);
    expect((await manager.post(`/collections/shortages/${shortageId}/recover`, { amount: '20', method: 'CASH' })).status).toBe(400); // more than owed
    const shrink = await take(D1, '100');
    expect(shrink.body.error).toMatchObject({ code: 'SHORTAGE_SETTLED' });
    expect((await take(D1, '90', { notes: 'Another GH¢10 found' })).status).toBe(200);
    expect((await manager.get(`/collections/shortages/${shortageId}`)).body.data).toMatchObject({ amount: 1_000, owed: 500 });
  });

  it('taken from pay when agreed: the payroll deducts it and clears it on approval', async () => {
    const emp = await Employee.findOne({ where: { userId: officerId } });
    expect(emp).toBeTruthy();
    await emp.update({ basicSalary: 200_000 });
    expect((await manager.put(`/collections/shortages/${shortageId}/from-pay`, { fromPay: true })).body.data.fromPay).toBe(true);
    // This month's payroll already exists (made by an earlier test file): set it aside while this one runs.
    swapped = await PayrollRun.findOne({ where: { period: PERIOD } });
    if (swapped) await swapped.update({ period: '1999-01' });
    const run = await accountant.post('/finance/payroll', { period: PERIOD });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    const runId = run.body.data.id;
    const detail = (await accountant.get(`/finance/payroll/${runId}`)).body.data;
    const slip = detail.payslips.find((s) => s.employeeId === emp.id);
    expect(slip.deductions).toEqual([expect.objectContaining({ name: 'Collection shortage', amount: 500, kind: 'SHORTAGE' })]);
    expect(slip.otherDeductions).toBe(500);
    expect((await manager.get(`/collections/shortages/${shortageId}`)).body.data.status).toBe('IN_PAYROLL');
    expect((await manager.post(`/collections/shortages/${shortageId}/recover`, { amount: '1', method: 'CASH' })).status).toBe(409);
    expect((await take(D1, '95', { notes: 'x' })).body.error.code).toBe('SHORTAGE_IN_PAYROLL');

    // Discarded: open again. Prepared again and approved: cleared.
    expect((await accountant.delete(`/finance/payroll/${runId}`)).status).toBe(200);
    expect((await manager.get(`/collections/shortages/${shortageId}`)).body.data.status).toBe('OPEN');
    const again = (await accountant.post('/finance/payroll', { period: PERIOD })).body.data;
    const ok = await admin.post(`/finance/payroll/${again.id}/approve`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const s = (await manager.get(`/collections/shortages/${shortageId}`)).body.data;
    expect(s).toMatchObject({ status: 'CLEARED', recovered: 1_000, owed: 0, payrollRunId: null });
    expect(s.recoveries.map((x) => x.method)).toEqual(['CASH', 'PAYROLL']);
    const lines = await JournalLine.findAll({ where: { journalId: ok.body.data.journalId }, include: [{ model: GlAccount, as: 'account' }] });
    expect(lines.filter((l) => l.account.code === '5110').reduce((a, l) => a + l.credit, 0)).toBe(500);
    // Put this month's payroll back as it was.
    await PayrollRun.update({ period: '1999-02' }, { where: { id: again.id } });
    if (swapped) await swapped.update({ period: PERIOD });
    swapped = null;
    await emp.update({ basicSalary: 0 });
  });

  it('written off with a reason; the per-officer report adds it all up', async () => {
    await moveTo(await pay('60'), D2);
    expect((await take(D2, '50', { notes: 'Robbed on the way back' })).status).toBe(200);
    const list = (await manager.get(`/collections/shortages?officerId=${officerId}&status=OWED`)).body.data;
    expect(list.rows).toHaveLength(1);
    const id = list.rows[0].id;
    expect((await manager.post(`/collections/shortages/${id}/waive`, {})).status).toBe(422);
    const w = await manager.post(`/collections/shortages/${id}/waive`, { reason: 'Police report filed' });
    expect(w.body.data).toMatchObject({ status: 'WAIVED', waived: 1_000, owed: 0 });
    const all = (await manager.get(`/collections/shortages?officerId=${officerId}`)).body.data;
    expect(all.officers[0]).toMatchObject({ count: 2, short: 2_000, recovered: 1_000, waived: 1_000, owed: 0, open: 0 });
    expect((await manager.get('/collections/shortages?status=OWED')).body.data.rows.filter((r) => r.officerId === officerId)).toEqual([]);
  });

  afterAll(async () => {
    if (swapped) await swapped.update({ period: PERIOD });
  });
});

describe('cash-only shortages and the overage register', () => {
  const D3 = addDays(T, -5);
  const D4 = addDays(T, -6);
  const D5 = addDays(T, -7);
  const takeMethods = (date, declared, notes) => manager.get(`/collections/accounts/${officerId}?date=${date}`).then((d) => manager.put(`/collections/accounts/${officerId}`, { date, declared, recordedSeen: d.body.data.receipts.reduce((a, r) => a + r.amount, 0), notes }));
  const ofDay = async (path, date) => (await manager.get(`/collections/${path}?officerId=${officerId}&pageSize=100`)).body.data.rows.find((r) => r.date === date);

  it('cash short but made up in mobile money: a shortage and an overage, both gone once fixed', async () => {
    await moveTo(await pay('100'), D3);
    const r = await takeMethods(D3, { CASH: '70', MOBILE_MONEY: '30' }, 'GH¢30 was paid by MoMo but keyed as cash');
    expect(r.body.data.account).toMatchObject({ status: 'METHOD', difference: 0 });
    expect(await ofDay('shortages', D3)).toMatchObject({ amount: 3_000, status: 'OPEN' });
    expect(await ofDay('overages', D3)).toMatchObject({ amount: 3_000, unresolved: 3_000, status: 'OPEN' });
    expect((await takeMethods(D3, { CASH: '100' })).status).toBe(200);
    expect(await ofDay('shortages', D3)).toBeUndefined(); // cancelled
    expect(await ofDay('overages', D3)).toMatchObject({ amount: 0, status: 'CLEARED' });
  });

  it('accounted for: the missing payment is posted and the account taken again', async () => {
    await moveTo(await pay('40'), D5);
    expect((await takeMethods(D5, { CASH: '60' }, 'GH¢20 more than recorded')).status).toBe(200);
    const o = await ofDay('overages', D5);
    expect(o).toMatchObject({ amount: 2_000, status: 'OPEN' });
    await moveTo(await pay('20'), D5); // the payment that was never entered
    expect((await takeMethods(D5, { CASH: '60' })).body.data.account.status).toBe('AGREED');
    expect((await manager.get(`/collections/overages/${o.id}`)).body.data).toMatchObject({ amount: 0, unresolved: 0, status: 'CLEARED' });
  });

  it('refunded (booked against Cash shortages and overages) and kept as income with a second approver', async () => {
    await moveTo(await pay('50'), D4);
    expect((await takeMethods(D4, { CASH: '80' }, 'GH¢30 over, nobody knows whose')).status).toBe(200);
    const o = await ofDay('overages', D4);
    expect(o).toMatchObject({ amount: 3_000, unresolved: 3_000 });
    const ref = await manager.post(`/collections/overages/${o.id}/refund`, { amount: '10', method: 'MOBILE_MONEY', reference: 'Back to Esi Control, paid twice' });
    expect(ref.status, JSON.stringify(ref.body)).toBe(200);
    expect(ref.body.data).toMatchObject({ refunded: 1_000, unresolved: 2_000, status: 'OPEN' });
    const journal = await Journal.findOne({ where: { sourceType: 'OVERAGE', sourceId: String(o.id) }, include: [{ model: JournalLine, as: 'lines', include: [{ model: GlAccount, as: 'account' }] }] });
    expect(journal.lines.find((l) => l.account.code === '5110')).toMatchObject({ debit: 1_000, credit: 0 });
    expect(journal.lines.find((l) => l.account.code !== '5110')).toMatchObject({ debit: 0, credit: 1_000 });
    expect((await manager.post(`/collections/overages/${o.id}/refund`, { amount: '25', method: 'CASH' })).status).toBe(400);
    expect((await takeMethods(D4, { CASH: '55' }, 'x')).body.error.code).toBe('OVERAGE_SETTLED');

    expect((await manager.post(`/collections/overages/${o.id}/keep`, { reason: 'No customer came forward in a month' })).body.data.status).toBe('KEEP_PENDING');
    expect((await takeMethods(D4, { CASH: '85' }, 'x')).body.error.code).toBe('OVERAGE_KEEP_PENDING');
    expect((await manager.post(`/collections/overages/${o.id}/keep/decide`, { approve: true })).status).toBe(403);
    expect((await accountant.post(`/collections/overages/${o.id}/keep/decide`, { approve: false, notes: 'Wait another week' })).body.data.status).toBe('OPEN');
    await manager.post(`/collections/overages/${o.id}/keep`, { reason: 'No customer came forward in five weeks' });
    const kept = await accountant.post(`/collections/overages/${o.id}/keep/decide`, { approve: true });
    expect(kept.body.data).toMatchObject({ status: 'KEPT', kept: 2_000, unresolved: 0 });
    expect(kept.body.data.history.map((h) => h.type)).toEqual(['REFUND', 'KEEP_REQUEST', 'REJECT', 'KEEP_REQUEST', 'KEEP']);
    expect((await officer.get('/collections/overages')).status).toBe(403);

    const list = (await manager.get(`/collections/overages?officerId=${officerId}`)).body.data;
    expect(list.officers[0]).toMatchObject({ officerId, count: 3, over: 3_000, refunded: 1_000, kept: 2_000, unresolved: 0, open: 0 });
    expect((await manager.get(`/collections/overages?officerId=${officerId}&status=UNRESOLVED`)).body.data.rows).toEqual([]);
  });
});
