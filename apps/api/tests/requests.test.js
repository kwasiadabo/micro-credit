/**
 * Four eyes on reversals, restructures and write-offs: one person asks with a reason, someone else who may do the
 * same approves, and only then is it done (in the approver's name). Rejecting or withdrawing changes nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';

const PASS = 'Request-pass-2026';
let admin, managerA, managerB, officer, cashier;
let branchId, productId;
let seq = 0;

async function activeLoan(first) {
  const c = await officer.post('/customers', { branchId, firstName: first, lastName: 'Request', phone: `020${String(5100000 + (seq += 1) * 7717).padStart(7, '0')}` });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const l = (await officer.post('/loans', { customerId: c.body.data.id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' })).body.data;
  expect((await managerA.post(`/loans/${l.id}/approve`)).status).toBe(200);
  expect((await cashier.post(`/loans/${l.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  return l;
}
const pay = async (loan, amount = '100') => {
  const r = await cashier.post(`/loans/${loan.id}/repayments`, { amount, method: 'CASH' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const loanOf = async (id) => (await admin.get(`/loans/${id}`)).body.data;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'REQ', name: 'Requests Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  managerA = await mk('Rex Manager', 'q.managera@test.local', 'BRANCH_MANAGER');
  managerB = await mk('Ria Manager', 'q.managerb@test.local', 'BRANCH_MANAGER');
  officer = await mk('Ray Officer', 'q.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Rue Cashier', 'q.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'REQ-W', name: 'Request Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
  expect((await admin.put('/ops/settings', { approvals: { secondApprover: true } })).status).toBe(200);
});

afterAll(async () => {
  await admin.put('/ops/settings', { approvals: { secondApprover: false } }); // other suites act directly
});

describe('a second person approves', () => {
  it('a repayment reversal is asked for, then done only when someone else approves it', async () => {
    const loan = await activeLoan('Ama');
    const rep = await pay(loan);
    const asked = await managerA.post(`/repayments/${rep.id}/reverse`, { reason: 'Entered on the wrong loan' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    const q = asked.body.data.requested;
    expect(q).toMatchObject({ kind: 'REPAYMENT_REVERSAL', status: 'PENDING', loanId: loan.id, amount: 10_000, reason: 'Entered on the wrong loan' });
    expect(q.summary).toMatch(new RegExp(`Reverse receipt ${rep.receiptNo} \\(GH¢100\\.00\\) on ${loan.loanNo}`));
    const { Repayment } = await import('../src/models/index.js');
    expect((await Repayment.findByPk(rep.id)).reversed, 'nothing changes yet').toBe(false);
    // Asked twice: refused. The asker, or someone without the permission, can't approve.
    expect((await managerB.post(`/repayments/${rep.id}/reverse`, { reason: 'Again please' })).body.error.code).toBe('ALREADY_REQUESTED');
    expect((await managerA.post(`/approval-requests/${q.id}/approve`)).status).toBe(403);
    expect((await cashier.post(`/approval-requests/${q.id}/approve`)).status).toBe(403);
    expect((await officer.post(`/repayments/${rep.id}/reverse`, { reason: 'Asking as well' })).body.error.code, 'officers may ask, but only once').toBe('ALREADY_REQUESTED');

    const list = (await managerB.get('/approval-requests')).body.data;
    expect(list.find((x) => x.id === q.id)).toMatchObject({ label: 'Reverse repayment', canDecide: true, canCancel: false, requester: { name: 'Rex Manager' } });
    expect((await managerA.get(`/approval-requests?loanId=${loan.id}`)).body.data[0]).toMatchObject({ canDecide: false, canCancel: true });

    const ok = await managerB.post(`/approval-requests/${q.id}/approve`, { notes: 'Checked the till slip' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const after = (await Repayment.findByPk(rep.id)).get({ plain: true });
    expect(after).toMatchObject({ reversed: true, reversalReason: 'Entered on the wrong loan' });
    expect((await managerB.get('/approval-requests?status=APPROVED')).body.data.find((x) => x.id === q.id)).toMatchObject({ decider: { name: 'Ria Manager' }, decisionNotes: 'Checked the till slip' });
    expect((await managerB.post(`/approval-requests/${q.id}/approve`)).body.error.code).toBe('ALREADY_DECIDED');
    const trail = (await admin.get(`/audit?entityType=ApprovalRequest&entityId=${q.id}`)).body.data.map((a) => a.action);
    expect(trail).toEqual(expect.arrayContaining(['request.create', 'request.approve']));
  });

  it('a write-off can be rejected (with a reason), and a restructure withdrawn by the asker: nothing changes', async () => {
    const loan = await activeLoan('Kofi');
    const w = (await managerA.post(`/loans/${loan.id}/write-off`, { reason: 'Customer has travelled' })).body.data.requested;
    expect(w).toMatchObject({ kind: 'WRITE_OFF', status: 'PENDING' });
    expect((await managerB.post(`/approval-requests/${w.id}/reject`, {})).status, 'a reason is needed').toBe(422);
    expect((await managerB.post(`/approval-requests/${w.id}/reject`, { notes: 'Try collections first' })).body.data.status).toBe('REJECTED');
    expect((await loanOf(loan.id)).status).toBe('ACTIVE');

    const r = (await managerA.post(`/loans/${loan.id}/restructure`, { instalments: 8, frequency: 'WEEKLY', reason: 'Business slowed' })).body.data.requested;
    expect(r.summary).toMatch(/into 8 weekly instalments/);
    expect((await managerB.post(`/approval-requests/${r.id}/cancel`)).status, 'only the asker withdraws').toBe(403);
    expect((await managerA.post(`/approval-requests/${r.id}/cancel`)).body.data.status).toBe('CANCELLED');
    expect((await loanOf(loan.id)).status).toBe('ACTIVE');
  });

  it('a restructure and a write-off are done when approved', async () => {
    const loan = await activeLoan('Esi');
    const r = (await managerA.post(`/loans/${loan.id}/restructure`, { instalments: 8, frequency: 'WEEKLY', reason: 'Business slowed' })).body.data.requested;
    expect((await managerB.post(`/approval-requests/${r.id}/approve`)).status).toBe(200);
    expect((await loanOf(loan.id)).status).toBe('RESTRUCTURED');

    const other = await activeLoan('Yaw');
    const w = (await managerB.post(`/loans/${other.id}/write-off`, { reason: 'Customer has died' })).body.data.requested;
    const ok = await admin.post(`/approval-requests/${w.id}/approve`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await loanOf(other.id)).status).toBe('WRITTEN_OFF');
  });

  it('if it can no longer be done, approval fails with the reason and the request stays open', async () => {
    const loan = await activeLoan('Efua');
    const rep = await pay(loan);
    const q = (await managerA.post(`/repayments/${rep.id}/reverse`, { reason: 'Duplicate entry' })).body.data.requested;
    // Meanwhile it was reversed directly (rule switched off for a moment).
    await admin.put('/ops/settings', { approvals: { secondApprover: false } });
    expect((await managerB.post(`/repayments/${rep.id}/reverse`, { reason: 'Duplicate entry' })).status).toBe(200);
    await admin.put('/ops/settings', { approvals: { secondApprover: true } });
    const fail = await managerB.post(`/approval-requests/${q.id}/approve`);
    expect(fail.status).toBe(409);
    expect(fail.body.error.code).toBe('ALREADY_REVERSED');
    expect((await managerB.get(`/approval-requests?loanId=${loan.id}`)).body.data[0]).toMatchObject({ id: q.id, status: 'PENDING' });
  });
});
