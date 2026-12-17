/**
 * Credit controls: single-borrower limit, the officer's recommendation, configurable scorecard, approval ceilings
 * by product and branch, approver can't pay out, and large restructures by head office.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';

const PASS = 'Controls-pass-2026';
let admin, manager, officer, cashier;
let branchId, productId;
let seq = 0;
const STANDARD_CARD = { weights: { history: 40, affordability: 25, bureau: 15, identity: 10, savings: 10 }, grades: { A: 80, B: 65, C: 50 }, minGrade: null };

const register = async (first) => {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Control', phone: `027${String(6300000 + (seq += 1) * 7919).padStart(7, '0')}` });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const apply = (customerId, extra = {}) => officer.post('/loans', { customerId, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY', ...extra });
const applied = async (customerId, extra) => {
  const r = await apply(customerId, extra);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'CTL', name: 'Controls Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Ctl Manager', 'ctl.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Ctl Officer', 'ctl.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Ctl Cashier', 'ctl.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'CTL-W', name: 'Controls Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
});

afterAll(async () => {
  await admin.put('/compliance/settings', { maxExposure: null, recommendationBeforeApproval: false, scorecard: STANDARD_CARD });
  await admin.put('/ops/settings', { approvals: { productLimits: {}, branchLimits: {}, approverCannotDisburse: false, restructureHeadOfficeFrom: null } });
});

describe('credit controls', () => {
  it('one customer may not owe more than the single-borrower limit, at application or approval', async () => {
    const c = await register('Kofi');
    await admin.put('/compliance/settings', { maxExposure: '1500' });
    await applied(c.id);
    const over = await apply(c.id);
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('EXPOSURE_LIMIT');
    await admin.put('/compliance/settings', { maxExposure: '2500' });
    const second = await applied(c.id);
    await admin.put('/compliance/settings', { maxExposure: '1500' });
    const r = await manager.post(`/loans/${second.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('EXPOSURE_LIMIT');
    await admin.put('/compliance/settings', { maxExposure: null });
    expect((await manager.post(`/loans/${second.id}/approve`)).status).toBe(200);
  });

  it('the officer recommends; a loan not recommended is approved only with a reason', async () => {
    await admin.put('/compliance/settings', { recommendationBeforeApproval: true });
    const loan = await applied((await register('Abena')).id);
    const none = await manager.post(`/loans/${loan.id}/approve`);
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('RECOMMENDATION_REQUIRED');
    expect((await officer.put(`/loans/${loan.id}/recommendation`, { recommendation: 'NOT_RECOMMENDED', recommendationNotes: 'short' })).status).toBe(422);
    const rec = await officer.put(`/loans/${loan.id}/recommendation`, { recommendation: 'NOT_RECOMMENDED', recommendationNotes: 'Sales have fallen for three months' });
    expect(rec.status, JSON.stringify(rec.body)).toBe(200);
    expect(rec.body.data).toMatchObject({ recommendation: 'NOT_RECOMMENDED', recommender: { name: 'Ctl Officer' } });
    expect((await manager.post(`/loans/${loan.id}/approve`)).body.error.code).toBe('NOT_RECOMMENDED');
    expect((await manager.post(`/loans/${loan.id}/approve`, { notes: 'Guarantor is strong; reviewed stock' })).status).toBe(200);

    const given = await applied((await register('Yaw')).id, { recommendation: 'RECOMMEND', recommendationNotes: 'Steady trader, good savings' });
    expect(given).toMatchObject({ recommendation: 'RECOMMEND' });
    expect((await manager.post(`/loans/${given.id}/approve`)).status).toBe(200);
    await admin.put('/compliance/settings', { recommendationBeforeApproval: false });
  });

  it('the scorecard is configurable; below the lowest grade an approver gives a reason', async () => {
    const bad = await admin.put('/compliance/settings', { scorecard: { weights: { history: 50, affordability: 25, bureau: 15, identity: 10, savings: 10 }, grades: { A: 80, B: 65, C: 50 }, minGrade: null } });
    expect(bad.status).toBe(422);
    const ok = await admin.put('/compliance/settings', { scorecard: { weights: { history: 20, affordability: 30, bureau: 20, identity: 20, savings: 10 }, grades: { A: 95, B: 90, C: 85 }, minGrade: 'A' } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const loan = await applied((await register('Akos')).id);
    expect(loan.scoreDetails.factors.find((f) => f.key === 'history').max).toBe(20);
    const r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('BELOW_MIN_GRADE');
    expect((await manager.post(`/loans/${loan.id}/approve`, { notes: 'Known customer of the branch' })).status).toBe(200);
    await admin.put('/compliance/settings', { scorecard: STANDARD_CARD });
  });

  it('approvers outside head office are held to ceilings by product and by branch', async () => {
    await admin.put('/ops/settings', { approvals: { productLimits: { [productId]: '500' } } });
    const a = await applied((await register('Efua')).id);
    const r = await manager.post(`/loans/${a.id}/approve`);
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/this product above/);
    expect((await admin.post(`/loans/${a.id}/approve`)).status).toBe(200);

    await admin.put('/ops/settings', { approvals: { productLimits: {}, branchLimits: { [branchId]: '500' } } });
    expect((await admin.get('/ops/settings')).body.data.approvals.productLimits).toEqual({});
    const b = await applied((await register('Kojo')).id);
    const rb = await manager.post(`/loans/${b.id}/approve`);
    expect(rb.status).toBe(403);
    expect(rb.body.error.message).toMatch(/this branch above/);
    await admin.put('/ops/settings', { approvals: { branchLimits: {} } });
    expect((await manager.post(`/loans/${b.id}/approve`)).status).toBe(200);
  });

  it('optionally, whoever approved a loan may not pay it out', async () => {
    await admin.put('/ops/settings', { approvals: { approverCannotDisburse: true } });
    const loan = await applied((await register('Adwoa')).id);
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
    const r = await manager.post(`/loans/${loan.id}/disburse`, { method: 'CASH' });
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/someone else must pay it out/);
    expect((await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status).toBe(200);
    await admin.put('/ops/settings', { approvals: { approverCannotDisburse: false } });
  });

  it('restructuring a large loan is done by head office', async () => {
    const loan = await applied((await register('Kwesi')).id);
    await manager.post(`/loans/${loan.id}/approve`);
    expect((await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status).toBe(200);
    await admin.put('/ops/settings', { approvals: { restructureHeadOfficeFrom: '500' } });
    const body = { instalments: 8, frequency: 'WEEKLY', reason: 'Business slowed down' };
    const r = await manager.post(`/loans/${loan.id}/restructure`, body);
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/done by head office/);
    const done = await admin.post(`/loans/${loan.id}/restructure`, body);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
  });
});
