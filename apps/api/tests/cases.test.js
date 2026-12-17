/**
 * Cases register: complaints, credit bureau disputes, data protection requests and data breaches. Logged by staff,
 * owned and resolved by a manager (breaches: compliance), with a deadline and the monthly report.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { as, login } from './helpers.js';
import { today } from '../src/lib/time.js';

const PASS = 'Cases-pass-2026';
let admin, manager, officer, cashier, otherManager;
let branchId, managerId;
let customerId;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'CAS', name: 'Cases Branch' })).body.data.id;
  const otherBranch = (await admin.post('/branches', { code: 'CA2', name: 'Cases Other' })).body.data.id;
  const mk = async (name, email, role, b = branchId) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId: b, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return [as(await login(email, PASS)), r.body.data.id];
  };
  [manager, managerId] = await mk('Cara Manager', 'cs.manager@test.local', 'BRANCH_MANAGER');
  [officer] = await mk('Cid Officer', 'cs.officer@test.local', 'LOAN_OFFICER');
  [cashier] = await mk('Cy Cashier', 'cs.cashier@test.local', 'CASHIER');
  [otherManager] = await mk('Odo Manager', 'cs.other@test.local', 'BRANCH_MANAGER', otherBranch);
  const c = await officer.post('/customers', { branchId, firstName: 'Adwoa', lastName: 'Case', phone: '0247711001' });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  customerId = c.body.data.id;
});

describe('a complaint', () => {
  it('is logged by a cashier, assigned, worked and resolved by a manager, then closed', async () => {
    const r = await cashier.post('/cases', { kind: 'COMPLAINT', category: 'REPAYMENT_POSTING', channel: 'WALK_IN', subject: 'Payment not showing', details: 'Paid GH¢200 on Monday, the statement does not show it', customerId });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const c = r.body.data;
    expect(c).toMatchObject({ caseNo: expect.stringMatching(/^CS\d{6}$/), status: 'OPEN', receivedDate: today(), dueDate: addDays(today(), 10), branchId, canManage: false });
    expect(c.notes).toHaveLength(1);

    expect((await cashier.post(`/cases/${c.id}/resolve`, { resolution: 'Found and posted it', customerInformedAt: today() })).status, 'cashiers do not resolve').toBe(403);
    expect((await otherManager.get(`/cases/${c.id}`)).status, 'another branch').toBe(403);

    const a = await manager.put(`/cases/${c.id}`, { assignedTo: managerId, note: 'Checking the till sheet' });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.data).toMatchObject({ status: 'IN_PROGRESS', assignee: { name: 'Cara Manager' } });
    expect(a.body.data.notes.map((n) => n.action)).toEqual(['NOTE', 'ASSIGNED', 'NOTE']);

    expect((await manager.put(`/cases/${c.id}`, { dueDate: addDays(today(), 20) })).status, 'moving the deadline needs a reason').toBe(400);
    expect((await manager.post(`/cases/${c.id}/close`, {})).status, 'resolve first').toBe(400);
    expect((await manager.post(`/cases/${c.id}/resolve`, { resolution: 'Payment was posted to another loan; moved' })).status, 'customer told?').toBe(400);
    const res = await manager.post(`/cases/${c.id}/resolve`, { resolution: 'Payment was posted to another loan; moved', customerInformedAt: today(), customerInformedHow: 'PHONE' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'RESOLVED', resolver: { name: 'Cara Manager' }, customerInformedHow: 'PHONE' });
    expect((await manager.post(`/cases/${c.id}/close`, {})).body.data.status).toBe('CLOSED');
    expect((await manager.post(`/cases/${c.id}/reopen`, { note: 'Customer came back' })).body.data.status).toBe('IN_PROGRESS');

    const list = (await officer.get(`/cases?customerId=${customerId}`)).body.data;
    expect(list.map((x) => x.id)).toContain(c.id);
  });

  it('refuses a category of another kind and a future received date', async () => {
    expect((await officer.post('/cases', { kind: 'COMPLAINT', category: 'ACCESS', channel: 'PHONE', subject: 'Wrong', details: 'A wrong category for this', customerId })).status).toBe(400);
    expect((await officer.post('/cases', { kind: 'COMPLAINT', category: 'OTHER', channel: 'PHONE', subject: 'Later', details: 'Received tomorrow?', customerId, receivedDate: addDays(today(), 1) })).status).toBe(400);
  });
});

describe('a bureau dispute', () => {
  it('needs the date the bureau was updated when the record was corrected', async () => {
    const c = (await officer.post('/cases', { kind: 'BUREAU_DISPUTE', category: 'WRONG_STATUS', channel: 'BUREAU', subject: 'Shown as written off', details: 'XDS shows the loan as written off; it was repaid', customerId, extra: { bureau: 'XDS', bureauReference: 'XDS-991' } })).body.data;
    const r = await manager.post(`/cases/${c.id}/resolve`, { resolution: 'Loan was repaid in full; status corrected', customerInformedAt: today(), extra: { corrected: true } });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/sent to the credit bureau/);
    const ok = await manager.post(`/cases/${c.id}/resolve`, { resolution: 'Loan was repaid in full; status corrected', customerInformedAt: today(), extra: { corrected: true, bureauUpdatedAt: today() } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.extra).toMatchObject({ bureau: 'XDS', bureauReference: 'XDS-991', corrected: true, bureauUpdatedAt: today() });
  });
});

describe('data breaches', () => {
  it('anyone may report one; only compliance sees and handles it', async () => {
    const r = await officer.post('/cases', { kind: 'DATA_BREACH', category: 'LOST_DEVICE', channel: 'STAFF', subject: 'Phone with the field app lost', details: 'Lost at the market; signed in to the field app', extra: { recordsAffected: 40 } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const c = r.body.data;
    expect(c.dueDate).toBe(addDays(today(), 3));
    expect((await manager.get(`/cases/${c.id}`)).status, 'not a manager\'s').toBe(404);
    expect((await manager.get('/cases')).body.data.some((x) => x.id === c.id)).toBe(false);
    expect((await officer.get(`/cases/${c.id}`)).status, 'the reporter sees it').toBe(200);
    expect((await admin.post(`/cases/${c.id}/resolve`, { resolution: 'Sessions revoked; device wiped remotely', extra: { reportedToDpcAt: today() } })).status).toBe(200);
  });
});

describe('the monthly report', () => {
  it('counts cases received, resolved and on time', async () => {
    const month = today().slice(0, 7);
    const r = await manager.get(`/cases/report?month=${month}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const s = Object.fromEntries(r.body.data.summary.map((x) => [x.label, x.value]));
    expect(s.Received).toBeGreaterThanOrEqual(2);
    expect(s['Data breach']).toBeUndefined(); // managers don't see breaches
    expect(r.body.data.rows.every((x) => x.kind !== 'Data breach')).toBe(true);
    expect((await officer.get(`/cases/report?month=${month}`)).status).toBe(403);
    const a = await admin.get(`/cases/report?month=${month}`);
    expect(Object.fromEntries(a.body.data.summary.map((x) => [x.label, x.value]))['Data breach']).toBeGreaterThanOrEqual(1);
  });
});
