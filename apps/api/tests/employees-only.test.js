/** Apart from administrators, every user of the app must be an active employee of the company. */
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { today } from '../src/lib/time.js';
import { sequelize, Employee, User } from '../src/models/index.js';
import { api, as, login } from './helpers.js';

const PASS = 'Staff-pass-2026!';
let admin, branchId;
const employee = async (extra = {}) => (await admin.post('/employees', { firstName: 'Abla', lastName: `Staff${Math.random().toString(36).slice(2, 6)}`, branchId, basicSalary: '1000', ...extra })).body.data;
// Straight to the API, without the test helper that makes an employee for every new account.
const createUser = (body) => api().post('/api/v1/users').set('Authorization', admin.token).send({ mustChangePassword: false, password: PASS, ...body });
const signIn = (email) => api().post('/api/v1/auth/login').send({ email, password: PASS });

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.get('/branches')).body.data[0].id;
});

describe('only employees use the app', () => {
  it('a staff account is made for an active employee, one account each', async () => {
    const none = await createUser({ name: 'No Employee', email: 'emp.none@test.local', role: 'CASHIER', branchId });
    expect(none.status).toBe(400);
    expect(none.body.error.message).toMatch(/employee/);

    const e = await employee({ email: 'emp.cashier@test.local' });
    const ok = await createUser({ name: 'Emp Cashier', email: 'emp.cashier@test.local', role: 'CASHIER', branchId, employeeId: e.id });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.data).toMatchObject({ employed: true, canSignIn: true, employee: { id: e.id, staffNo: e.staffNo } });
    expect((await createUser({ name: 'Second', email: 'emp.second@test.local', role: 'CASHIER', branchId, employeeId: e.id })).body.error.message).toMatch(/already has an account/);

    const left = await employee({ endDate: addDays(today(), -1) });
    expect((await createUser({ name: 'Left', email: 'emp.left@test.local', role: 'CASHIER', branchId, employeeId: left.id })).status).toBe(400);

    // The Users screen picks from active employees, and sees who already has an account.
    const list = (await admin.get('/users/employees')).body.data;
    expect(list.find((x) => x.id === e.id)).toMatchObject({ userId: ok.body.data.id, email: 'emp.cashier@test.local' });
    expect(list.find((x) => x.id === left.id)).toBeUndefined();
    const cashier = as(await login('emp.cashier@test.local', PASS));
    expect((await cashier.get('/users/employees')).status).toBe(403);
  });

  it('administrators need no employee record', async () => {
    expect((await createUser({ name: 'IT Admin', email: 'emp.admin@test.local', role: 'ADMIN' })).status).toBe(201);
    expect((await signIn('emp.admin@test.local')).status).toBe(200);
  });

  it('leaving the company ends access at once, and signing in is refused', async () => {
    const e = await employee();
    const u = (await createUser({ name: 'Leaving Soon', email: 'emp.leaving@test.local', role: 'LOAN_OFFICER', branchId, employeeId: e.id })).body.data;
    const token = (await signIn('emp.leaving@test.local')).body.data.token;
    const me = () => api().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect((await me()).status).toBe(200);

    await admin.put(`/employees/${e.id}`, { active: false });
    expect((await me()).status).toBe(401);
    const refused = await signIn('emp.leaving@test.local');
    // Same answer as a wrong password: sign-in doesn't confirm a former employee's password.
    expect(refused.status).toBe(401);
    expect(refused.body.error.message).toBe('Username or password is incorrect');
    expect((await admin.get('/users')).body.data.find((x) => x.id === u.id)).toMatchObject({ employed: false, canSignIn: false });

    // Back at work: in again.
    await admin.put(`/employees/${e.id}`, { active: true });
    expect((await signIn('emp.leaving@test.local')).status).toBe(200);
    // An end date that has passed counts as having left.
    await admin.put(`/employees/${e.id}`, { endDate: addDays(today(), -1) });
    expect((await signIn('emp.leaving@test.local')).status).toBe(401);
  });

  it('an administrator made into another role must be given an employee', async () => {
    const a = (await createUser({ name: 'Was Admin', email: 'emp.wasadmin@test.local', role: 'ADMIN' })).body.data;
    expect((await admin.put(`/users/${a.id}`, { role: 'ACCOUNTANT' })).status).toBe(400);
    const e = await employee();
    const changed = await admin.put(`/users/${a.id}`, { role: 'ACCOUNTANT', employeeId: e.id });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body.data.employee.id).toBe(e.id);
    // An account belongs to one employee: the payroll page can't give it to a second one.
    expect((await admin.put(`/employees/${(await employee()).id}`, { userId: a.id })).status).toBe(409);
  });

  it('going live links existing accounts to the employee with the same email or phone', async () => {
    const hash = (await User.scope('withPassword').findOne({ where: { email: 'admin@microcredit.local' } })).passwordHash;
    const byEmail = await User.create({ name: 'Old Officer', email: 'old.officer@test.local', role: 'LOAN_OFFICER', branchId, passwordHash: hash });
    const byPhone = await User.create({ name: 'Old Cashier', email: 'old.cashier@test.local', phone: '0244 555 123', role: 'CASHIER', branchId, passwordHash: hash });
    const nobody = await User.create({ name: 'Old Nobody', email: 'old.nobody@test.local', role: 'CASHIER', branchId, passwordHash: hash });
    const e1 = await employee({ email: 'OLD.officer@test.local' });
    const e2 = await employee({ phone: '+233244555123' });
    const migration = createRequire(import.meta.url)('../src/db/migrations/20261227000036-users-are-employees.cjs');
    await migration.up(sequelize.getQueryInterface());
    expect((await Employee.findByPk(e1.id)).userId).toBe(byEmail.id);
    expect((await Employee.findByPk(e2.id)).userId).toBe(byPhone.id);
    expect(await Employee.findOne({ where: { userId: nobody.id } })).toBeNull();
    expect((await admin.get('/users')).body.data.find((x) => x.id === nobody.id)).toMatchObject({ canSignIn: false });
  });
});

describe('the employee register stands apart from payroll', () => {
  it('staff are captured without pay; pay is seen and set only by payroll', async () => {
    // An HR role: manages employees, sees no payroll.
    const role = (await admin.post('/roles', { name: 'People Officer', code: 'PEOPLE', scope: 'COMPANY', permissions: ['employees.view', 'employees.manage'] })).body.data;
    expect(role.code).toBe('PEOPLE');
    const self = await employee({ email: 'hr.officer@test.local' });
    expect((await createUser({ name: 'Hr Officer', email: 'hr.officer@test.local', role: 'PEOPLE', employeeId: self.id })).status).toBe(201);
    const hr = as(await login('hr.officer@test.local', PASS));

    const e = await hr.post('/employees', { firstName: 'New', lastName: 'Joiner', branchId, position: 'Teller', startDate: today() });
    expect(e.status, JSON.stringify(e.body)).toBe(201);
    expect(e.body.data).toMatchObject({ hasPay: false, staffNo: expect.stringMatching(/^EMP/) });
    expect(e.body.data).not.toHaveProperty('basicSalary');
    expect((await hr.post('/employees', { firstName: 'Paid', lastName: 'Joiner', basicSalary: '900' })).status).toBe(403);
    expect((await hr.put(`/employees/${e.body.data.id}`, { basicSalary: '900' })).status).toBe(403);
    expect((await hr.put(`/employees/${e.body.data.id}`, { position: 'Senior teller' })).body.data.position).toBe('Senior teller');
    const listed = (await hr.get('/employees')).body.data;
    expect(listed.length).toBeGreaterThan(1);
    expect(listed.every((x) => !('basicSalary' in x) && !('bankAccount' in x))).toBe(true);
    expect((await hr.get('/finance/payroll')).status).toBe(403);

    // Payroll sets the pay; the register shows it to payroll only.
    const paid = await admin.put(`/employees/${e.body.data.id}`, { basicSalary: '1500', bankName: 'GCB', bankAccount: '1234' });
    expect(paid.body.data).toMatchObject({ basicSalary: 150000, hasPay: true, bankAccount: '1234' });
    expect((await hr.get(`/employees/${e.body.data.id}`)).body.data).toMatchObject({ hasPay: true, position: 'Senior teller' });

    // Ending employment from the register stops the app account, as before.
    const left = await hr.put(`/employees/${self.id}`, { active: false });
    expect(left.status).toBe(200);
    expect((await hr.get('/employees')).status).toBe(401);
  });

  it('roles that ran payroll keep managing employees; others do not see the register', async () => {
    const roles = (await admin.get('/roles')).body.data;
    expect(roles.find((r) => r.code === 'ACCOUNTANT').permissions).toEqual(expect.arrayContaining(['employees.view', 'employees.manage']));
    expect(roles.find((r) => r.code === 'IT_ADMIN').permissions).not.toContain('employees.manage');
  });
});
