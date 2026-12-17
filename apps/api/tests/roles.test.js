/** Roles set up by the company: create, change responsibilities, reach, approval limits and safeguards. */
import { beforeAll, describe, expect, it } from 'vitest';
import { api, as, login } from './helpers.js';

const PASS = 'Roles-pass-2026!';
let admin, branchId, productId;
const loginAs = async (email) => as(await login(email, PASS));

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { name: 'Roles Test Branch' })).body.data.id;
  productId = (await admin.post('/products', { name: 'Roles Monthly', minPrincipal: '100', maxPrincipal: '50000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH' })).body.data.id;
});

describe('roles', () => {
  it('lists the built-in roles with their users and responsibilities', async () => {
    const r = (await admin.get('/roles')).body.data;
    expect(r.filter((x) => x.isSystem).map((x) => x.code).sort()).toEqual(['ACCOUNTANT', 'ADMIN', 'AUDITOR', 'BRANCH_MANAGER', 'CASHIER', 'COLLECTIONS_OFFICER', 'COMPLIANCE_OFFICER', 'IT_ADMIN', 'LOAN_OFFICER', 'MANAGING_DIRECTOR', 'REPORTING_OFFICER', 'RISK_MANAGER']);
    expect(r.find((x) => x.code === 'ADMIN').permissions).toContain('roles.manage');
    expect(r.find((x) => x.code === 'ADMIN').users).toBeGreaterThan(0);
  });

  it('a new role does only what it is given, and picks up added responsibilities', async () => {
    const c = await admin.post('/roles', { name: 'Credit Analyst', scope: 'BRANCH', permissions: ['reports.view', 'customers.manage', 'creditcheck.record'] });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.data.code).toBe('CA');
    const roleId = c.body.data.id;
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Ann Analyst', email: 'r.analyst@test.local', role: 'CA', password: PASS })).status).toBe(400); // branch needed
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Ann Analyst', email: 'r.analyst@test.local', role: 'CA', branchId, password: PASS })).status).toBe(201);
    let analyst = await loginAs('r.analyst@test.local');
    const me = (await analyst.get('/auth/me')).body.data;
    expect(me).toMatchObject({ roleName: 'Credit Analyst', scope: 'BRANCH' });
    expect(me.permissions).toEqual(['reports.view', 'customers.manage', 'creditcheck.record', 'business.view']); // a role with business duties sees the records
    const cust = (await analyst.post('/customers', { branchId, firstName: 'Role', lastName: 'Customer', phone: '0244556670' })).body.data;
    expect(cust.id).toBeTruthy();
    const lo = (await admin.post('/users', { mustChangePassword: false, name: 'Role Officer', email: 'r.role-officer@test.local', role: 'LOAN_OFFICER', branchId, password: PASS })).body.data;
    expect((await admin.post('/customers/assign-officer', { customerIds: [cust.id], officerId: lo.id })).status).toBe(200);
    expect((await analyst.post('/loans', { customerId: cust.id, productId, principal: '1000', instalments: 2, frequency: 'MONTHLY' })).status).toBe(403);
    expect((await analyst.get('/roles')).status).toBe(200); // anyone can read the role list
    expect((await analyst.post('/roles', { name: 'Hack', scope: 'COMPANY', permissions: ['roles.manage'] })).status).toBe(403);

    // Add "apply for loans": the analyst is signed out, then can apply.
    expect((await admin.put(`/roles/${roleId}`, { permissions: ['reports.view', 'customers.manage', 'creditcheck.record', 'loans.apply'] })).status).toBe(200);
    expect((await analyst.get('/auth/me')).status).toBe(401);
    analyst = await loginAs('r.analyst@test.local');
    const loan = await analyst.post('/loans', { customerId: cust.id, productId, principal: '1000', instalments: 2, frequency: 'MONTHLY' });
    expect(loan.status, JSON.stringify(loan.body)).toBe(201);
  });

  it('a role that approves loans needs an approval limit', async () => {
    const c = (await admin.post('/roles', { name: 'Credit Committee', code: 'CREDIT_COMMITTEE', scope: 'COMPANY', permissions: ['reports.view', 'loans.approve'] })).body.data;
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Cobby Committee', email: 'r.committee@test.local', role: c.code, password: PASS })).status).toBe(201);
    const officer = (await admin.post('/users', { mustChangePassword: false, name: 'Ofori Officer', email: 'r.officer@test.local', role: 'LOAN_OFFICER', branchId, password: PASS })).body.data;
    expect(officer.id).toBeTruthy();
    const off = await loginAs('r.officer@test.local');
    const cust = (await off.post('/customers', { branchId, firstName: 'Limit', lastName: 'Test', phone: '0244556678' })).body.data;
    const loan = (await off.post('/loans', { customerId: cust.id, productId, principal: '2000', instalments: 2, frequency: 'MONTHLY' })).body.data;
    const committee = await loginAs('r.committee@test.local');
    const r = await committee.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/No approval limit is set for the Credit Committee role/);
    expect((await admin.put('/ops/settings', { approvals: { limits: { CREDIT_COMMITTEE: '20000' } } })).status).toBe(200);
    expect((await committee.post(`/loans/${loan.id}/approve`)).body.data.status).toBe('APPROVED');
  });

  it('built-in roles can be changed; a responsibility taken away is refused at once', async () => {
    const roles = (await admin.get('/roles')).body.data;
    const mgr = roles.find((x) => x.code === 'BRANCH_MANAGER');
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Mabel Manager', email: 'r.manager@test.local', role: 'BRANCH_MANAGER', branchId, password: PASS })).status).toBe(201);
    let manager = await loginAs('r.manager@test.local');
    expect((await manager.get('/compliance/collateral')).status).toBe(200);
    expect((await admin.put(`/roles/${mgr.id}`, { permissions: mgr.permissions.filter((p) => p !== 'reports.view') })).status).toBe(200);
    manager = await loginAs('r.manager@test.local');
    expect((await manager.get('/reports')).status).toBe(403);
    expect((await admin.put(`/roles/${mgr.id}`, { permissions: mgr.permissions })).status).toBe(200); // put it back
  });

  it('protects against locking everyone out and removing roles in use', async () => {
    const roles = (await admin.get('/roles')).body.data;
    const adminRole = roles.find((x) => x.code === 'ADMIN');
    const r = await admin.put(`/roles/${adminRole.id}`, { permissions: adminRole.permissions.filter((p) => p !== 'users.manage') });
    expect(r.status).toBe(400);
    expect((await api().delete(`/api/v1/roles/${adminRole.id}`).set('Authorization', admin.token)).status).toBe(400);
    const ca = roles.find((x) => x.code === 'CA');
    expect((await api().delete(`/api/v1/roles/${ca.id}`).set('Authorization', admin.token)).status).toBe(409);
    const spare = (await admin.post('/roles', { name: 'Spare Role', scope: 'BRANCH', permissions: [] })).body.data;
    expect((await api().delete(`/api/v1/roles/${spare.id}`).set('Authorization', admin.token)).body.data.deleted).toBe(true);
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Nobody', email: 'r.nobody@test.local', role: 'NO_SUCH_ROLE', branchId, password: PASS })).status).toBe(400);
  });

  it('a role with its own customers can be given customers like a loan officer', async () => {
    const fo = (await admin.post('/roles', { name: 'Field Officer', scope: 'PORTFOLIO', permissions: ['reports.view', 'customers.manage', 'loans.apply', 'repayments.post'] })).body.data;
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Fiifi Field', email: 'r.field@test.local', role: fo.code, branchId, password: PASS })).status).toBe(201);
    const list = (await admin.get(`/users?portfolio=true&branchId=${branchId}`)).body.data;
    expect(list.map((u) => u.email)).toContain('r.field@test.local');
    const field = await loginAs('r.field@test.local');
    const cust = (await field.post('/customers', { branchId, firstName: 'Own', lastName: 'Portfolio', phone: '0244556679' })).body.data;
    expect(cust.officerId).toBeTruthy();
    expect((await field.get('/customers')).body.data.every((c) => c.officerId === cust.officerId)).toBe(true);
  });
});

describe('first sign-in password', () => {
  it('a user given a password must choose their own before doing anything else', async () => {
    const created = await admin.post('/users', { name: 'Newton New', email: 'r.new@test.local', role: 'CASHIER', branchId, password: 'Given-pass-2026!' });
    expect(created.status).toBe(201);
    expect(created.body.data.mustChangePassword).toBe(true);
    let t = await login('r.new@test.local', 'Given-pass-2026!');
    let me = await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${t}`);
    expect(me.body.data.mustChangePassword).toBe(true);
    const blocked = await api().get('/api/v1/customers').set('Authorization', `Bearer ${t}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await api().post('/api/v1/auth/change-password').set('Authorization', `Bearer ${t}`).send({ currentPassword: 'Given-pass-2026!', newPassword: 'Given-pass-2026!' })).status).toBe(400); // must differ
    const ch = await api().post('/api/v1/auth/change-password').set('Authorization', `Bearer ${t}`).send({ currentPassword: 'Given-pass-2026!', newPassword: 'My-own-pass-2026' });
    expect(ch.status).toBe(200);
    t = ch.body.data.token;
    expect((await api().get('/api/v1/customers').set('Authorization', `Bearer ${t}`)).status).toBe(200);

    // An administrator setting a new password asks for a change again (unless told not to).
    await admin.put(`/users/${created.body.data.id}`, { password: 'Reset-pass-2026!' });
    t = await login('r.new@test.local', 'Reset-pass-2026!');
    expect((await api().get('/api/v1/customers').set('Authorization', `Bearer ${t}`)).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    await admin.put(`/users/${created.body.data.id}`, { password: 'Reset-pass-2027!', mustChangePassword: false });
    t = await login('r.new@test.local', 'Reset-pass-2027!');
    expect((await api().get('/api/v1/customers').set('Authorization', `Bearer ${t}`)).status).toBe(200);
  });
});
