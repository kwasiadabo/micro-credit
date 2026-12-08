/** Assigning many customers to one loan officer: their open loans move too; branch rules apply. */
import { beforeAll, expect, it } from 'vitest';
import { as, login } from './helpers.js';

const PASS = 'Assign-pass-2026!';
let admin, manager, officerA, officerB, officerOld, branchA, branchB, productId;
const ids = [];

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchA = (await admin.post('/branches', { name: 'Assign Branch A' })).body.data.id;
  branchB = (await admin.post('/branches', { name: 'Assign Branch B' })).body.data.id;
  const mk = async (email, role, branchId) => {
    const r = await admin.post('/users', { mustChangePassword: false, name: email, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return { id: r.body.data.id, api: as(await login(email, PASS)) };
  };
  officerA = await mk('as.officer.a@test.local', 'LOAN_OFFICER', branchA);
  officerB = await mk('as.officer.b@test.local', 'LOAN_OFFICER', branchB);
  officerOld = await mk('as.officer.old@test.local', 'LOAN_OFFICER', branchA);
  manager = await mk('as.manager.a@test.local', 'BRANCH_MANAGER', branchA);
  productId = (await admin.post('/products', { name: 'Assign Weekly', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 20, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN' })).body.data.id;
  for (const n of ['One', 'Two', 'Three']) {
    const c = await manager.api.post('/customers', { branchId: branchA, firstName: 'Assign', lastName: n, phone: `024${Math.floor(1000000 + Math.random() * 8999999)}` });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    ids.push(c.body.data.id);
  }
});

it('a manager assigns several customers to one officer; their open loans follow', async () => {
  // No loan can be booked until the customer has a loan officer.
  const refused = await manager.api.post('/loans', { customerId: ids[0], productId, principal: '500', instalments: 4, frequency: 'WEEKLY' });
  expect(refused.status).toBe(409);
  expect(refused.body.error).toMatchObject({ code: 'NO_OFFICER', message: expect.stringMatching(/^Assign One \(CUS\d+\) is not assigned to a loan officer/) });
  expect((await manager.api.post('/customers/assign-officer', { customerIds: [ids[0]], officerId: officerOld.id })).status).toBe(200);
  const booked = await manager.api.post('/loans', { customerId: ids[0], productId, principal: '500', instalments: 4, frequency: 'WEEKLY' });
  expect(booked.status, JSON.stringify(booked.body)).toBe(201);
  const loan = booked.body.data;
  expect(loan.officerId).toBe(officerOld.id);
  const r = await manager.api.post('/customers/assign-officer', { customerIds: ids, officerId: officerA.id, reason: 'New officer takes over Makola' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.data).toMatchObject({ assigned: 3, alreadyAssigned: 0, loansMoved: 1, officer: { id: officerA.id } });
  for (const id of ids) expect((await manager.api.get(`/customers/${id}`)).body.data.officerId).toBe(officerA.id);
  expect((await manager.api.get(`/loans/${loan.id}`)).body.data.officerId).toBe(officerA.id);
  // The officer now sees them; the list can be filtered by officer, or by unassigned.
  expect((await officerA.api.get('/customers?pageSize=50')).body.data.map((c) => c.id)).toEqual(expect.arrayContaining(ids));
  expect((await manager.api.get(`/customers?officerId=${officerA.id}&pageSize=50`)).body.data).toHaveLength(3);
  expect((await manager.api.get('/customers?officerId=none&pageSize=50')).body.data.some((c) => ids.includes(c.id))).toBe(false);
  // Again: nothing changes.
  expect((await manager.api.post('/customers/assign-officer', { customerIds: ids, officerId: officerA.id })).body.data).toMatchObject({ assigned: 0, alreadyAssigned: 3, loansMoved: 0 });
  const audit = (await admin.get('/audit?action=customer.assign_officer&pageSize=20')).body.data.find((a) => a.action === 'customer.assign_officer');
  expect(audit).toBeTruthy();
});

it('loans can stay with their officer; officers and other branches are refused', async () => {
  expect((await officerA.api.post('/customers/assign-officer', { customerIds: ids, officerId: officerA.id })).status).toBe(403);
  expect((await manager.api.post('/customers/assign-officer', { customerIds: ids, officerId: officerB.id })).status).toBe(403); // another branch's officer
  const r = await admin.post('/customers/assign-officer', { customerIds: ids, officerId: officerB.id });
  expect(r.status).toBe(400);
  expect(r.body.error.message).toMatch(/works in another branch from 3 of the chosen customers/);
  expect((await admin.post('/customers/assign-officer', { customerIds: ids, officerId: manager.id })).status).toBe(400); // not a loan officer

  const officer2 = (await admin.post('/users', { mustChangePassword: false, name: 'Second A', email: 'as.officer.a2@test.local', role: 'LOAN_OFFICER', branchId: branchA, password: PASS })).body.data;
  const keep = await manager.api.post('/customers/assign-officer', { customerIds: [ids[0]], officerId: officer2.id, moveLoans: false });
  expect(keep.body.data).toMatchObject({ assigned: 1, loansMoved: 0 });
  const loans = (await manager.api.get(`/loans?customerId=${ids[0]}`)).body.data;
  expect(loans.every((l) => l.officerId === officerA.id)).toBe(true);
});
