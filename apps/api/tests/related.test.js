/**
 * Related parties: only managers mark them; their loans are approved by head office, never by the insider they
 * are linked to; the exposure report lists what they owe.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';

const PASS = 'Related-pass-2026';
let admin, manager, officer, cashier;
let branchId, productId, managerId;
let seq = 0;

const register = async (first) => {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Related', phone: `026${String(6200000 + (seq += 1) * 7717).padStart(7, '0')}` });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const apply = async (customerId) => {
  const r = await officer.post('/loans', { customerId, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'REL', name: 'Related Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return [as(await login(email, PASS)), r.body.data.id];
  };
  [manager, managerId] = await mk('Rel Manager', 'rel.manager@test.local', 'BRANCH_MANAGER');
  [officer] = await mk('Rel Officer', 'rel.officer@test.local', 'LOAN_OFFICER');
  [cashier] = await mk('Rel Cashier', 'rel.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'REL-W', name: 'Related Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
});

afterAll(async () => {
  await admin.put('/compliance/settings', { relatedPartyHeadOffice: true });
});

describe('related parties', () => {
  it('only a manager marks a customer as a related party', async () => {
    const c = await register('Kwame');
    expect((await officer.put(`/customers/${c.id}`, { relatedParty: 'STAFF_RELATIVE', relatedTo: 'Rel Manager' })).status).toBe(403);
    const r = await manager.put(`/customers/${c.id}`, { relatedParty: 'STAFF_RELATIVE', relatedTo: 'Rel Manager (brother)', relatedUserId: managerId });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ relatedParty: 'STAFF_RELATIVE', relatedUserId: managerId });
    // An officer may still edit other details.
    expect((await officer.put(`/customers/${c.id}`, { occupation: 'Tailor', relatedParty: 'STAFF_RELATIVE' })).status).toBe(200);
  });

  it('a related party\'s loan is approved by head office, never by the linked insider', async () => {
    const c = await register('Ama');
    await manager.put(`/customers/${c.id}`, { relatedParty: 'STAFF', relatedTo: 'Rel Cashier', relatedUserId: null });
    const loan = await apply(c.id);
    const r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/related party \(staff\): the loan is approved by head office/);
    expect((await admin.post(`/loans/${loan.id}/approve`)).status).toBe(200);

    const linked = await register('Esi');
    await manager.put(`/customers/${linked.id}`, { relatedParty: 'DIRECTOR_RELATIVE', relatedTo: 'Rel Manager', relatedUserId: managerId });
    await admin.put('/compliance/settings', { relatedPartyHeadOffice: false });
    const l2 = await apply(linked.id);
    const own = await manager.post(`/loans/${l2.id}/reject`, { notes: 'Not today' });
    expect(own.status).toBe(403);
    expect(own.body.error.message).toMatch(/linked to you/);
    expect((await admin.post(`/loans/${l2.id}/approve`)).status).toBe(200);
    expect((await manager.post(`/loans/${l2.id}/disburse`, { method: 'CASH' })).status, 'nor pay it out').toBe(403);
    expect((await cashier.post(`/loans/${l2.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  });

  it('the exposure report lists related parties and what they owe', async () => {
    const r = await manager.get('/compliance/related-parties');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const esi = r.body.data.rows.find((x) => x.customer === 'Esi Related');
    expect(esi).toMatchObject({ relation: 'director relative', relatedTo: 'Rel Manager', principal: 100_000 });
    expect(esi.outstanding).toBeGreaterThan(100_000);
    expect(r.body.data.rows.find((x) => x.customer === 'Ama Related')).toMatchObject({ pending: 100_000, outstanding: 0 });
    expect(Object.fromEntries(r.body.data.summary.map((s) => [s.label, s.value]))['Related parties']).toBe(3);
    expect((await officer.get('/compliance/related-parties')).status).toBe(403);
  });
});
