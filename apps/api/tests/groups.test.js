/** Group lending: groups and members, group loan application → approval → disbursement → group repayments. */
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { today } from '../src/lib/time.js';
import { GroupLoan, Loan, LoanSchedule } from '../src/models/index.js';
import { api, as, login } from './helpers.js';

const PASS = 'Group-pass-2026';
const T = today();
const disbDate = addDays(T, -22); // three weekly instalments already due
let admin, manager, officer, officer2, cashier;
let branchId, otherBranchId, productId, bankAccountId;
let groupId, group2Id, groupLoanId;
const cust = []; // customer ids
let memberLoans = [];
let receiptId;

async function makeCustomer(who, first, branch = branchId) {
  const r = await who.post('/customers', { branchId: branch, firstName: first, lastName: 'Group', gender: 'FEMALE', phone: `024${String(1000000 + cust.length + Math.floor(Math.random() * 8000000)).slice(0, 7)}`, idNumber: `GHA-${Math.floor(100000000 + Math.random() * 899999999)}-1`, occupation: 'Trader' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data.id;
}
const del = (who, url) => api().delete(`/api/v1${url}`).set('Authorization', who.token);

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'GRP', name: 'Group Branch' })).body.data.id;
  otherBranchId = (await admin.post('/branches', { code: 'GRX', name: 'Other Group Branch' })).body.data.id;
  const mk = async (name, email, role, b = branchId) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId: b, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Grace Manager', 'g.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Gifty Officer', 'g.officer@test.local', 'LOAN_OFFICER');
  officer2 = await mk('Godwin Officer', 'g.officer2@test.local', 'LOAN_OFFICER');
  cashier = await mk('Gloria Cashier', 'g.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'GRP-W', name: 'Group Weekly', minPrincipal: '200', maxPrincipal: '5000', minInstalments: 4, maxInstalments: 24,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: true, defaultDpdThreshold: 30,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
  bankAccountId = (await admin.post('/bank-accounts', { bankName: 'Ecobank', accountName: 'FTG Group Disbursements', accountNumber: '0021099887766' })).body.data.id;
  for (const name of ['Ama', 'Akua', 'Efua', 'Abena']) cust.push(await makeCustomer(officer, name));
});

describe('groups and members', () => {
  it('an officer forms a group in their own branch; cashiers cannot', async () => {
    expect((await cashier.post('/groups', { name: 'Nope' })).status).toBe(403);
    const r = await officer.post('/groups', { name: 'Asafo Market Women', branchId: otherBranchId, meetingDay: 'TUESDAY', meetingFrequency: 'WEEKLY', meetingPlace: 'Asafo market shed 4' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ groupNo: expect.stringMatching(/^GRP\d{6}$/), branchId, officer: { name: 'Gifty Officer' }, members: [] });
    groupId = r.body.data.id;
    group2Id = (await officer.post('/groups', { name: 'Second Group' })).body.data.id;
  });

  it('adds members with roles; a role moves when given to someone else', async () => {
    let r = await officer.post(`/groups/${groupId}/members`, { customerId: cust[0], role: 'LEADER' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    r = await officer.post(`/groups/${groupId}/members`, { customerId: cust[1], role: 'LEADER' });
    expect(r.body.data.members.map((m) => [m.customerId, m.role])).toEqual([[cust[1], 'LEADER'], [cust[0], 'MEMBER']]);
    r = await officer.put(`/groups/${groupId}/members/${r.body.data.members[1].id}`, { role: 'TREASURER' });
    expect(r.status).toBe(200);
    expect(r.body.data.members.map((m) => m.role)).toEqual(['LEADER', 'TREASURER']);
  });

  it('a customer belongs to one group at a time, and only in the group\'s branch', async () => {
    expect((await officer.post(`/groups/${group2Id}/members`, { customerId: cust[3] })).status).toBe(201);
    const dup = await officer.post(`/groups/${groupId}/members`, { customerId: cust[3] });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toMatch(/already belongs to the group "Second Group"/);
    const elsewhere = await makeCustomer(admin, 'Far', otherBranchId);
    expect((await admin.post(`/groups/${groupId}/members`, { customerId: elsewhere })).body.error.message).toMatch(/group's branch/);
    expect((await officer2.get(`/groups/${groupId}`)).status).toBe(403); // another officer's group
  });

  it('a group needs three members before it can borrow', async () => {
    const r = await officer.post(`/groups/${groupId}/loans`, { productId, frequency: 'WEEKLY', instalments: 8, members: [{ customerId: cust[0], principal: '1000' }, { customerId: cust[1], principal: '800' }] });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/at least 3 members/);
    expect((await officer.post(`/groups/${groupId}/members`, { customerId: cust[2] })).status).toBe(201);
  });
});

describe('group loan', () => {
  it('applies once with an amount per member; each member gets a loan (no individual guarantor needed)', async () => {
    const tooBig = await officer.post(`/groups/${groupId}/loans`, { productId, frequency: 'WEEKLY', instalments: 8, members: [{ customerId: cust[0], principal: '1000' }, { customerId: cust[1], principal: '9000' }] });
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error.message).toMatch(/^Akua Group: Principal must be between/);
    expect((await officer.post(`/groups/${groupId}/loans`, { productId, frequency: 'WEEKLY', instalments: 8, members: [{ customerId: cust[0], principal: '1000' }, { customerId: cust[3], principal: '800' }] })).body.error.message).toMatch(/current members/);

    const r = await officer.post(`/groups/${groupId}/loans`, {
      productId, frequency: 'WEEKLY', instalments: 8, purpose: 'Stock for the Christmas market',
      members: [{ customerId: cust[0], principal: '1000' }, { customerId: cust[1], principal: '800' }, { customerId: cust[2], principal: '600' }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    groupLoanId = r.body.data.id;
    expect(r.body.data).toMatchObject({ groupLoanNo: expect.stringMatching(/^GL\d{7}$/), status: 'PENDING', principal: 240_000, memberCount: 3, totals: { principal: 240_000 } });
    expect(r.body.data.members.map((m) => m.status)).toEqual(['PENDING', 'PENDING', 'PENDING']);
    memberLoans = r.body.data.members.map((m) => m.loanId);
    // A second application while this one is open is refused.
    expect((await officer.post(`/groups/${groupId}/loans`, { productId, frequency: 'WEEKLY', instalments: 8, members: [{ customerId: cust[0], principal: '500' }, { customerId: cust[1], principal: '500' }] })).status).toBe(409);
    const loan = (await officer.get(`/loans/${memberLoans[0]}`)).body.data;
    expect(loan.groupLoan).toMatchObject({ id: groupLoanId, group: { name: 'Asafo Market Women' } });
    // Approvals lists individual loans only: members' loans are decided on the group loan.
    const ids = async (extra = '') => (await officer.get(`/loans?status=PENDING&pageSize=100${extra}`)).body.data.map((l) => l.id);
    expect(await ids()).toEqual(expect.arrayContaining(memberLoans));
    expect((await ids('&individual=true')).filter((x) => memberLoans.includes(x))).toEqual([]);
  });

  it('is approved as a whole by someone else; member loans cannot be decided one by one', async () => {
    expect((await manager.post(`/loans/${memberLoans[0]}/approve`)).body.error.code).toBe('GROUP_LOAN');
    expect((await officer.post(`/group-loans/${groupLoanId}/approve`)).status).toBe(403);
    expect((await manager.get('/group-loans?status=PENDING')).body.data.map((g) => g.id)).toContain(groupLoanId);
    const r = await manager.post(`/group-loans/${groupLoanId}/approve`, { notes: 'Strong group' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.status).toBe('APPROVED');
    expect(r.body.data.members.every((m) => m.status === 'APPROVED')).toBe(true);
    expect((await manager.get(`/group-loans/${groupLoanId}/statement`)).status).toBe(400); // not paid out: no statement yet
  });

  it('disburses every member together, one cheque each', async () => {
    await GroupLoan.update({ applicationDate: addDays(disbDate, -2) }, { where: { id: groupLoanId } });
    await Loan.update({ applicationDate: addDays(disbDate, -2) }, { where: { groupLoanId } });
    const base = { method: 'CHEQUE', bankAccountId, disbursementDate: disbDate };
    expect((await manager.post(`/group-loans/${groupLoanId}/disburse`, { ...base, cheques: [{ loanId: memberLoans[0], number: '100001' }] })).body.error.message).toMatch(/every member/);
    expect((await manager.post(`/group-loans/${groupLoanId}/disburse`, { ...base, cheques: memberLoans.map((loanId) => ({ loanId, number: '100001' })) })).body.error.message).toMatch(/different cheque/);
    expect((await manager.post(`/loans/${memberLoans[0]}/disburse`, { ...base, cheque: { number: '1' } })).body.error.code).toBe('GROUP_LOAN');
    const r = await manager.post(`/group-loans/${groupLoanId}/disburse`, { ...base, cheques: memberLoans.map((loanId, i) => ({ loanId, number: `10000${i + 1}` })) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ status: 'ACTIVE', disbursementDate: disbDate });
    expect(r.body.data.members.map((m) => [m.status, m.disbursementReference])).toEqual([['ACTIVE', '100001'], ['ACTIVE', '100002'], ['ACTIVE', '100003']]);
    const dates = await Promise.all(memberLoans.map(async (id) => (await LoanSchedule.findAll({ where: { loanId: id }, order: [['instalmentNo', 'ASC']] })).map((s) => s.dueDate)));
    expect(dates[1]).toEqual(dates[0]); // everyone repays on the same days
    expect(dates[2]).toEqual(dates[0]);
    expect(r.body.data.totals.dueNow).toBeGreaterThan(0);
    const cheques = (await manager.get('/cheques')).body.data.filter((c) => memberLoans.includes(c.loanId));
    expect(cheques).toHaveLength(3);
  });
});

describe('group repayments', () => {
  it('suggests a split that pays what each member has due', async () => {
    const gl = (await cashier.get(`/group-loans/${groupLoanId}`)).body.data;
    const due = gl.totals.dueNow;
    const s = await cashier.get(`/group-loans/${groupLoanId}/repayment-split?amount=${(due / 100).toFixed(2)}`);
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(s.body.data.members.map((m) => m.amount)).toEqual(gl.members.map((m) => m.dueNow));
    expect((await cashier.get(`/group-loans/${groupLoanId}/repayment-split?amount=99999`)).status).toBe(400);
  });

  it('takes a group payment dated before the first due date', async () => {
    const gl = (await admin.get(`/group-loans/${groupLoanId}`)).body.data;
    expect(gl.disbursementDate < gl.firstRepaymentDate).toBe(true);
    const early = await admin.post(`/group-loans/${groupLoanId}/repayments`, { amount: '10', method: 'CASH', paymentDate: gl.disbursementDate });
    expect(early.status, JSON.stringify(early.body)).toBe(201);
    const after = (await admin.get(`/group-loans/${groupLoanId}`)).body.data;
    expect(after.totalOutstanding ?? 0).toBeLessThanOrEqual(gl.totalOutstanding ?? 0);
  });

  it('takes one payment from the group and receipts each member\'s share', async () => {
    const before = (await cashier.get(`/group-loans/${groupLoanId}`)).body.data;
    const amount = before.totals.dueNow - 3_000; // GHS 30 short
    expect((await cashier.post(`/group-loans/${groupLoanId}/repayments`, { amount: '10', method: 'SAVINGS' })).status).toBe(422); // groups pay in cash, MoMo, bank or cheque
    const bad = await cashier.post(`/group-loans/${groupLoanId}/repayments`, { amount: (amount / 100).toFixed(2), method: 'CASH', split: [{ loanId: memberLoans[0], amount: '1' }] });
    expect(bad.body.error.message).toMatch(/add up/);
    const r = await cashier.post(`/group-loans/${groupLoanId}/repayments`, { amount: (amount / 100).toFixed(2), method: 'CASH', reference: 'Meeting 3' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    receiptId = r.body.data.receipt.id;
    expect(r.body.data.receipt.receiptNo).toMatch(/^GR\d{7}$/);
    const after = r.body.data.groupLoan;
    expect(before.totals.outstanding - after.totals.outstanding).toBe(amount);
    const rep = after.repayments[0];
    expect(rep.memberRepayments).toHaveLength(3);
    expect(rep.memberRepayments.reduce((a, m) => a + m.amount, 0)).toBe(amount);
    // Each member's own loan shows their share as a normal repayment.
    const own = (await cashier.get(`/loans/${memberLoans[0]}/repayments`)).body.data;
    expect(own[0]).toMatchObject({ groupRepaymentId: receiptId, notes: expect.stringContaining(r.body.data.receipt.receiptNo) });
  });

  it('a manual split is honoured, and a share above a member\'s balance names the member', async () => {
    const gl = (await cashier.get(`/group-loans/${groupLoanId}`)).body.data;
    const over = gl.members[2].outstanding + 100;
    const r = await cashier.post(`/group-loans/${groupLoanId}/repayments`, { amount: ((over + 100) / 100).toFixed(2), method: 'MOBILE_MONEY', split: [{ loanId: memberLoans[0], amount: '1.00' }, { loanId: memberLoans[2], amount: (over / 100).toFixed(2) }] });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/^Efua Group: Amount exceeds/);
    const ok = await cashier.post(`/group-loans/${groupLoanId}/repayments`, { amount: '50', method: 'MOBILE_MONEY', split: [{ loanId: memberLoans[1], amount: '50' }] });
    expect(ok.status).toBe(201);
    expect(ok.body.data.groupLoan.repayments[0].memberRepayments.map((m) => [m.loanId, m.amount])).toEqual([[memberLoans[1], 5_000]]);
  });

  it('prints a statement for the whole group, in scope', async () => {
    const pdf = await api().get(`/api/v1/group-loans/${groupLoanId}/statement`).set('Authorization', cashier.token);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    expect(pdf.headers['content-disposition']).toMatch(/group-statement-/);
    expect((await officer2.get(`/group-loans/${groupLoanId}/statement`)).status).toBe(403); // an officer whose portfolio this group is not in
    // The groups list names the loan its statement opens for.
    const row = (await manager.get('/groups?q=Asafo')).body.data.find((g) => g.id === groupId);
    expect(row.statementLoan).toMatchObject({ id: groupLoanId, status: 'ACTIVE' });
    expect((await manager.get('/groups?q=Second')).body.data.find((g) => g.id === group2Id).statementLoan).toBeNull();
  });

  it('prints a group receipt', async () => {
    const pdf = await api().get(`/api/v1/group-loans/repayments/${receiptId}/receipt`).set('Authorization', cashier.token);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
  });

  it('the receipt register lists the group receipt once (not each member\'s share), searchable and in scope', async () => {
    const gr = (await cashier.get(`/group-loans/${groupLoanId}`)).body.data.repayments.find((x) => x.id === receiptId);
    const found = await cashier.get(`/receipts?q=${gr.receiptNo}`);
    expect(found.status, JSON.stringify(found.body)).toBe(200);
    expect(found.body.data).toHaveLength(1);
    expect(found.body.data[0]).toMatchObject({ kind: 'GROUP', receiptNo: gr.receiptNo, amount: gr.amount, pdf: `/group-loans/repayments/${receiptId}/receipt` });
    const byGroup = (await cashier.get(`/receipts?kind=GROUP&q=${found.body.data[0].loanNo}`)).body;
    expect(byGroup.meta.total).toBeGreaterThanOrEqual(2);
    const memberLoan = (await cashier.get(`/loans/${memberLoans[0]}`)).body.data;
    const shares = (await cashier.get(`/receipts?kind=REPAYMENT&q=${memberLoan.loanNo}`)).body.data;
    expect(shares).toHaveLength(0); // members' shares are covered by the group receipt
    const pdf = await api().get(`/api/v1${found.body.data[0].pdf}`).set('Authorization', cashier.token);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    if (process.env.RECEIPT_SAMPLES) (await import('node:fs')).writeFileSync(`${process.env.RECEIPT_SAMPLES}/group.pdf`, pdf.body);
    expect((await officer2.get(`/receipts?q=${gr.receiptNo}`)).body.data).toHaveLength(0); // another officer's portfolio
  });

  it('a group receipt is reversed as a whole', async () => {
    const gl = (await manager.get(`/group-loans/${groupLoanId}`)).body.data;
    const part = gl.repayments.find((g) => g.id === receiptId).memberRepayments[0];
    expect((await manager.post(`/repayments/${part.id}/reverse`, { reason: 'Wrong amount' })).body.error.code).toBe('GROUP_REPAYMENT');
    // A cashier only asks (a manager decides); withdrawn here so the manager reverses it directly.
    const asked = await cashier.post(`/group-loans/repayments/${receiptId}/reverse`, { reason: 'Counted twice' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    expect((await cashier.post(`/approval-requests/${asked.body.data.requested.id}/cancel`, {})).status).toBe(200);
    const r = await manager.post(`/group-loans/repayments/${receiptId}/reverse`, { reason: 'Counted twice' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const rev = r.body.data.repayments.find((g) => g.id === receiptId);
    expect(rev.reversed).toBe(true);
    expect(rev.memberRepayments.every((m) => m.reversed)).toBe(true);
    expect(r.body.data.totals.outstanding).toBe(gl.totals.outstanding + gl.repayments.find((g) => g.id === receiptId).amount);
    expect((await manager.post(`/group-loans/repayments/${receiptId}/reverse`, { reason: 'Again please' })).status).toBe(409);
  });

  it('members with a loan in progress cannot leave; the group portfolio report lists the group', async () => {
    const g = (await officer.get(`/groups/${groupId}`)).body.data;
    expect(g.currentLoanId).toBe(groupLoanId);
    expect(g.members.find((m) => m.customerId === cust[0]).currentLoan).toMatchObject({ loanNo: expect.any(String), status: 'ACTIVE' });
    const m0 = g.members.find((m) => m.customerId === cust[0]);
    expect((await del(officer, `/groups/${groupId}/members/${m0.id}`)).status).toBe(409);
    const rep = await manager.get('/reports/group-portfolio');
    expect(rep.status).toBe(200);
    const row = rep.body.data.rows.find((x) => x.groupLoanNo === g.loans[0].groupLoanNo);
    expect(row).toMatchObject({ members: 3, principal: 240_000, inArrears: expect.any(Number) });
  });

  it('paying everything off closes the group loan, and then members can leave', async () => {
    const gl = (await cashier.get(`/group-loans/${groupLoanId}`)).body.data;
    const r = await manager.post(`/group-loans/${groupLoanId}/repayments`, { amount: (gl.totals.outstanding / 100).toFixed(2), method: 'BANK_TRANSFER' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.groupLoan.status).toBe('CLOSED');
    expect(r.body.data.groupLoan.members.every((m) => m.status === 'CLOSED')).toBe(true);
    const g = (await officer.get(`/groups/${groupId}`)).body.data;
    expect(g.currentLoanId).toBeNull();
    const m0 = g.members.find((m) => m.customerId === cust[0]);
    const left = await del(officer, `/groups/${groupId}/members/${m0.id}`);
    expect(left.status).toBe(200);
    expect(left.body.data.formerMembers.map((m) => m.customerId)).toContain(cust[0]);
    expect((await officer.post(`/groups/${group2Id}/members`, { customerId: cust[0] })).status).toBe(201); // free to join another group
  });
});
