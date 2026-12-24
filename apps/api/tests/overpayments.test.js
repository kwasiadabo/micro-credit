/**
 * Overpayments: money beyond what was owed is held for the customer (never refused at the counter when the
 * cashier says so, never lost from MoMo), then refunded or moved to savings by someone else.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';

const PASS = 'Overpaid-pass-2026';
let admin, manager, officer, cashier;
let branchId, productId;
let seq = 0;

const activeLoan = async (first) => {
  const c = await officer.post('/customers', { branchId, firstName: first, lastName: 'Overpaid', phone: `020${String(6400000 + (seq += 1) * 7717).padStart(7, '0')}` });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const l = await officer.post('/loans', { customerId: c.body.data.id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' });
  expect(l.status, JSON.stringify(l.body)).toBe(201);
  expect((await manager.post(`/loans/${l.body.data.id}/approve`)).status).toBe(200);
  expect((await cashier.post(`/loans/${l.body.data.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  return { customer: c.body.data, loan: (await admin.get(`/loans/${l.body.data.id}`)).body.data };
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'OVP', name: 'Overpaid Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Ovp Manager', 'ovp.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Ovp Officer', 'ovp.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Ovp Cashier', 'ovp.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'OVP-W', name: 'Overpaid Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
});

describe('overpayments', () => {
  it('extra paid at the counter is held for the customer when the cashier says so', async () => {
    const { loan } = await activeLoan('Kofi');
    const over = loan.totalOutstanding + 5_000;
    expect((await cashier.post(`/loans/${loan.id}/repayments`, { amount: over / 100, method: 'CASH' })).status).toBe(400);
    const r = await cashier.post(`/loans/${loan.id}/repayments`, { amount: over / 100, method: 'CASH', holdExcess: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ amount: loan.totalOutstanding, overpayment: { amount: 5_000 } });
    expect((await admin.get(`/loans/${loan.id}`)).body.data.status).toBe('CLOSED');
    const list = (await manager.get('/overpayments?status=HELD')).body.data;
    expect(list.rows.find((o) => o.loanId === loan.id)).toMatchObject({ amount: 5_000, method: 'CASH', source: 'COUNTER', status: 'HELD' });
  });

  it('is refunded by someone other than who recorded it, and the books balance', async () => {
    const held = (await manager.get('/overpayments?status=HELD')).body.data.rows.find((o) => o.source === 'COUNTER');
    const r = await manager.post(`/overpayments/${held.id}/refund`, { method: 'CASH', reference: 'Paid back at the counter' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ status: 'REFUNDED', settleMethod: 'CASH' });
    expect((await manager.post(`/overpayments/${held.id}/refund`, { method: 'CASH' })).status).toBe(409);
    expect((await cashier.post(`/overpayments/${held.id}/refund`, { method: 'CASH' })).status, 'cashiers don\'t refund').toBe(403);
  });

  it('can be recorded later and moved to the customer\'s savings', async () => {
    const { customer } = await activeLoan('Ama');
    const o = await officer.post('/overpayments', { customerId: customer.id, amount: '30', method: 'BANK_TRANSFER', reference: 'GCB 7781', notes: 'Paid twice by transfer' });
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect((await officer.post(`/overpayments/${o.body.data.id}/to-savings`)).status, 'officers can\'t settle').toBe(403);
    const none = await manager.post(`/overpayments/${o.body.data.id}/to-savings`);
    expect(none.status).toBe(400);
    expect(none.body.error.message).toMatch(/no active collateral account/);
    const acc = await manager.post('/accounts', { customerId: customer.id, type: 'SAVINGS' });
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    const r = await manager.post(`/overpayments/${o.body.data.id}/to-savings`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.status).toBe('TO_SAVINGS');
    const { Account } = await import('../src/models/index.js');
    expect((await Account.findByPk(acc.body.data.id)).balance).toBe(3_000);
  });

  it('reversing a payment entered in error also reverses the extra held with it', async () => {
    const { loan } = await activeLoan('Esi');
    const r = await cashier.post(`/loans/${loan.id}/repayments`, { amount: (loan.totalOutstanding + 2_500) / 100, method: 'CASH', holdExcess: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const opId = r.body.data.overpayment.id;
    // The loan's payments show the extra held with each one.
    const listed = (await manager.get(`/loans/${loan.id}/repayments`)).body.data.find((p) => p.id === r.body.data.id);
    expect(listed.overpayment).toMatchObject({ id: opId, amount: 2_500, status: 'HELD' });

    const rev = await manager.post(`/repayments/${r.body.data.id}/reverse`, { reason: 'Keyed in by mistake, nothing received' });
    expect(rev.status, JSON.stringify(rev.body)).toBe(200);
    expect((await admin.get(`/loans/${loan.id}`)).body.data.status).toBe('ACTIVE');
    const o = (await manager.get('/overpayments')).body.data.rows.find((x) => x.id === opId);
    expect(o).toMatchObject({ status: 'REVERSED', settleNotes: 'Keyed in by mistake, nothing received' });
    expect((await manager.post(`/overpayments/${opId}/refund`, { method: 'CASH' })).status, 'nothing left to refund').toBe(409);

    const audit = (await admin.get(`/audit?entityType=Overpayment&entityId=${opId}`)).body.data;
    expect((audit.rows ?? audit).some((e) => e.action === 'overpayment.reverse')).toBe(true);    // The customer is told the receipt no longer counts.
    const { SmsMessage } = await import('../src/models/index.js');
    const text = await SmsMessage.findOne({ where: { loanId: loan.id, event: 'REVERSAL' } });
    expect(text?.body).toContain(r.body.data.receiptNo);
    expect(text.body).toMatch(/cancelled as an error/);
  });

  it('a payment whose extra was already refunded is not reversed on its own', async () => {
    const { loan } = await activeLoan('Yaw');
    const r = await cashier.post(`/loans/${loan.id}/repayments`, { amount: (loan.totalOutstanding + 1_000) / 100, method: 'CASH', holdExcess: true });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await manager.post(`/overpayments/${r.body.data.overpayment.id}/refund`, { method: 'CASH' })).status).toBe(200);
    const rev = await manager.post(`/repayments/${r.body.data.id}/reverse`, { reason: 'Wrong loan, should have been Ama' });
    expect(rev.status).toBe(409);
    expect(rev.body.error.code).toBe('OVERPAYMENT_SETTLED');
    const asked = await cashier.post(`/repayments/${r.body.data.id}/reverse`, { reason: 'Wrong loan, should have been Ama' });
    expect(asked.status, 'not even asked for').toBe(409);
    expect(asked.body.error.code).toBe('OVERPAYMENT_SETTLED');
    expect((await admin.get(`/loans/${loan.id}`)).body.data.status, 'nothing changed').toBe('CLOSED');
  });

  it('staff who take payments ask for a reversal with a reason, even with Second approver off; a manager decides', async () => {
    const { loan } = await activeLoan('Kwame');
    const r = await cashier.post(`/loans/${loan.id}/repayments`, { amount: '100', method: 'CASH' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await cashier.post(`/repayments/${r.body.data.id}/reverse`, { reason: 'x' })).status, 'a reason is needed').toBe(422);
    const asked = await cashier.post(`/repayments/${r.body.data.id}/reverse`, { reason: 'Typed 100 instead of 10' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    const q = asked.body.data.requested;
    expect(q).toMatchObject({ kind: 'REPAYMENT_REVERSAL', status: 'PENDING', reason: 'Typed 100 instead of 10' });
    const { Repayment } = await import('../src/models/index.js');
    expect((await Repayment.findByPk(r.body.data.id)).reversed, 'nothing changes yet').toBe(false);
    // Neither the cashier nor another payment taker can approve it; they can see it, and the cashier can withdraw it.
    expect((await cashier.post(`/approval-requests/${q.id}/approve`)).status).toBe(403);
    expect((await officer.post(`/approval-requests/${q.id}/approve`)).status).toBe(403);
    expect((await cashier.get(`/approval-requests?loanId=${loan.id}`)).body.data[0]).toMatchObject({ id: q.id, canDecide: false, canCancel: true });
    expect((await manager.get(`/approval-requests?loanId=${loan.id}`)).body.data[0]).toMatchObject({ id: q.id, canDecide: true });
    const ok = await manager.post(`/approval-requests/${q.id}/approve`, { notes: 'Till slip shows GH¢10' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await Repayment.findByPk(r.body.data.id)).get({ plain: true })).toMatchObject({ reversed: true, reversalReason: 'Typed 100 instead of 10' });
    // A manager still reverses at once while Second approver is off.
    const r2 = await cashier.post(`/loans/${loan.id}/repayments`, { amount: '10', method: 'CASH' });
    expect((await manager.post(`/repayments/${r2.body.data.id}/reverse`, { reason: 'Customer changed their mind' })).status).toBe(200);
  });
});
