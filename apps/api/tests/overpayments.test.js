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
});
