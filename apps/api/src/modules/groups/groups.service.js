/**
 * Group lending.
 *
 * A group (solidarity group) is a set of customers of one branch who borrow together and guarantee each
 * other. A group loan is one application with an amount per member: each member gets their own loan
 * (own schedule, ledger and credit history) linked to the group loan, and the members' loans are approved
 * and disbursed together. At the group meeting the group pays one amount, which is receipted to the
 * group and split across the members' loans.
 *
 * All member actions reuse the individual loan and repayment services inside one transaction, so a
 * group action either completes for every member or for none.
 */
import { withTx } from '../../lib/tx.js';
import { Op } from 'sequelize';
import { complianceSettings } from '../compliance/settings.js';
import { GROUP_MAX_MEMBERS, GROUP_MIN_LOAN_MEMBERS, GROUP_MIN_MEMBERS, GROUP_OFFICER_ROLES, displayDay, instalmentOutstanding, splitGroupPayment, sum, toIso, can, companyWide, portfolioOnly } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertBackdateAllowed, assertInScope } from '../../middleware/auth.js';
import { sequelize, Customer, Group, GroupLoan, GroupMember, GroupRepayment, Loan, LoanSchedule, Repayment, User } from '../../models/index.js';
import { applyForLoan, decide, disburse, loadProduct, toEngine } from '../loans/loans.service.js';
import { postRepayment, reverseRepayment } from '../repayments/repayments.service.js';
import { payUpfront, requirementFor } from '../loans/upfront.service.js';
import { getSettings } from '../calendar/calendar.service.js';
import { opsSettings, recordApproval } from '../ops/settings.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { syncGroupLoanStatus } from './group-status.js';
import { guardDuplicate } from '../../lib/duplicates.js';
import { assertMayCollect } from '../collections/accounts.service.js';

const OPEN_LOAN = ['PENDING', 'APPROVED', 'ACTIVE'];
const customerName = (c) => [c.firstName, c.lastName].filter(Boolean).join(' ');

// --- Groups -----------------------------------------------------------------------------------------
async function checkOfficer(req, officerId, branchId, transaction) {
  if (!officerId) return null;
  const officer = await User.findByPk(officerId, { transaction });
  if (!officer || !officer.active || !(await portfolioRoleCodes()).includes(officer.role)) throw badRequest('The group\'s officer must be an active loan officer');
  if (officer.branchId !== branchId) throw badRequest('The group\'s officer must work in the group\'s branch');
  return officer;
}

/** Officers create groups for themselves; branch staff only in their branch. */
function placeGroup(req, input, existing) {
  const u = req.user;
  let branchId = input.branchId ?? existing?.branchId;
  let officerId = input.officerId === undefined ? existing?.officerId ?? null : input.officerId;
  if (!companyWide(u)) branchId = u.branchId;
  if (portfolioOnly(u)) {
    if (input.officerId && input.officerId !== u.id) throw forbidden('Loan officers can only run their own groups');
    officerId = u.id;
  }
  if (!branchId) throw badRequest('Choose the group\'s branch');
  return { branchId, officerId };
}

export async function createGroup(req, input) {
  return sequelize.transaction(async (transaction) => {
    const { branchId, officerId } = placeGroup(req, input);
    await checkOfficer(req, officerId, branchId, transaction);
    const groupNo = await nextNumber('group', { prefix: 'GRP', width: 6, transaction });
    const group = await Group.create(
      {
        groupNo,
        name: input.name,
        branchId,
        officerId,
        meetingDay: input.meetingDay ?? null,
        meetingFrequency: input.meetingFrequency ?? null,
        meetingPlace: input.meetingPlace ?? null,
        formedDate: input.formedDate ?? today(),
        notes: input.notes ?? null,
        status: 'ACTIVE',
        createdBy: req.user.id,
      },
      { transaction },
    );
    await audit(req, 'group.create', 'Group', group.id, { groupNo, name: input.name }, transaction);
    return group;
  });
}

async function lockGroup(req, id, transaction) {
  const group = await findForUpdate(Group, { id }, { transaction });
  if (!group) throw notFound('Group');
  assertInScope(req.user, group);
  return group;
}

const activeMembers = (groupId, transaction) => GroupMember.findAll({ where: { groupId, active: true }, transaction });
const openGroupLoans = (groupId, transaction) => GroupLoan.findAll({ where: { groupId, status: OPEN_LOAN }, transaction });

export async function updateGroup(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    const group = await lockGroup(req, id, transaction);
    const { branchId, officerId } = placeGroup(req, input, group);
    if (branchId !== group.branchId && (await activeMembers(group.id, transaction)).length) throw badRequest('A group with members cannot move to another branch');
    if (officerId !== group.officerId) await checkOfficer(req, officerId, branchId, transaction);
    if (input.status === 'INACTIVE' && (await openGroupLoans(group.id, transaction)).length) throw conflict('The group has a loan in progress and cannot be closed', 'GROUP_HAS_LOAN');
    const changes = { branchId, officerId };
    for (const k of ['name', 'meetingDay', 'meetingFrequency', 'meetingPlace', 'formedDate', 'notes', 'status']) if (input[k] !== undefined) changes[k] = input[k];
    await group.update(changes, { transaction });
    await audit(req, 'group.update', 'Group', group.id, changes, transaction);
    return group;
  });
}

/** Roles other than MEMBER are held by one person at a time; giving one to someone moves it. */
async function assignRole(groupId, member, role, transaction) {
  if (GROUP_OFFICER_ROLES.includes(role)) {
    await GroupMember.update({ role: 'MEMBER' }, { where: { groupId, active: true, role, id: { [Op.ne]: member.id ?? 0 } }, transaction });
  }
  member.role = role;
}

export async function addMember(req, groupId, { customerId, role = 'MEMBER' }) {
  return sequelize.transaction(async (transaction) => {
    const group = await lockGroup(req, groupId, transaction);
    if (group.status !== 'ACTIVE') throw badRequest('The group is inactive');
    const customer = await Customer.findByPk(customerId, { transaction });
    if (!customer) throw notFound('Customer');
    assertInScope(req.user, customer);
    if (customer.status !== 'ACTIVE') throw badRequest(`${customerName(customer)} is not an active customer`);
    if (customer.branchId !== group.branchId) throw badRequest('Members must be customers of the group\'s branch');
    const existing = await GroupMember.findOne({ where: { customerId, active: true }, include: [{ model: Group, as: 'group', attributes: ['name'] }], transaction });
    if (existing) throw conflict(existing.groupId === group.id ? `${customerName(customer)} is already a member` : `${customerName(customer)} already belongs to the group "${existing.group.name}"`, 'ALREADY_IN_GROUP');
    const count = (await activeMembers(group.id, transaction)).length;
    if (count >= GROUP_MAX_MEMBERS) throw badRequest(`A group can have at most ${GROUP_MAX_MEMBERS} members`);
    const member = GroupMember.build({ groupId: group.id, customerId, joinedDate: today(), active: true });
    await assignRole(group.id, member, role, transaction);
    await member.save({ transaction });
    await audit(req, 'group.member_add', 'Group', group.id, { customerId, role }, transaction);
    return member;
  });
}

async function lockMember(req, groupId, memberId, transaction) {
  await lockGroup(req, groupId, transaction);
  const member = await GroupMember.findOne({ where: { id: memberId, groupId, active: true }, transaction });
  if (!member) throw notFound('Group member');
  return member;
}

export async function updateMember(req, groupId, memberId, { role }) {
  return sequelize.transaction(async (transaction) => {
    const member = await lockMember(req, groupId, memberId, transaction);
    await assignRole(groupId, member, role, transaction);
    await member.save({ transaction });
    await audit(req, 'group.member_role', 'Group', groupId, { customerId: member.customerId, role }, transaction);
    return member;
  });
}

export async function removeMember(req, groupId, memberId) {
  return sequelize.transaction(async (transaction) => {
    const member = await lockMember(req, groupId, memberId, transaction);
    const open = await Loan.count({ where: { customerId: member.customerId, status: OPEN_LOAN, groupLoanId: { [Op.ne]: null } }, include: [{ model: GroupLoan, as: 'groupLoan', where: { groupId }, attributes: [] }], transaction });
    if (open) throw conflict('This member has a group loan in progress. They can leave once it is repaid.', 'MEMBER_HAS_LOAN');
    await member.update({ active: false, leftDate: today() }, { transaction });
    await audit(req, 'group.member_remove', 'Group', groupId, { customerId: member.customerId }, transaction);
    return member;
  });
}

// --- Group loans --------------------------------------------------------------------------------------
async function lockGroupLoan(req, id, transaction) {
  const gl = await findForUpdate(GroupLoan, { id }, { transaction });
  if (!gl) throw notFound('Group loan');
  assertInScope(req.user, gl);
  return gl;
}
const memberLoans = (groupLoanId, transaction, where = {}) => Loan.findAll({ where: { groupLoanId, ...where }, order: [['id', 'ASC']], transaction });

export async function applyGroupLoan(req, groupId, input) {
  return sequelize.transaction(async (transaction) => {
    const group = await lockGroup(req, groupId, transaction);
    if (group.status !== 'ACTIVE') throw badRequest('The group is inactive');
    const members = await activeMembers(group.id, transaction);
    if (members.length < GROUP_MIN_MEMBERS) throw badRequest(`A group needs at least ${GROUP_MIN_MEMBERS} members before it can borrow`);
    if ((await openGroupLoans(group.id, transaction)).length) throw conflict('This group already has a loan in progress', 'GROUP_HAS_LOAN');
    const ids = input.members.map((m) => m.customerId);
    if (new Set(ids).size !== ids.length) throw badRequest('Each member can appear only once');
    if (ids.length < GROUP_MIN_LOAN_MEMBERS) throw badRequest(`At least ${GROUP_MIN_LOAN_MEMBERS} members must take part in a group loan`);
    const memberIds = new Set(members.map((m) => m.customerId));
    if (ids.some((id) => !memberIds.has(id))) throw badRequest('Only current members of the group can take part');
    const product = await loadProduct(input.productId, transaction);
    if (!product.active) throw badRequest('This credit product is not active');

    const groupLoanNo = await nextNumber('group-loan', { prefix: 'GL', width: 7, transaction });
    const gl = await GroupLoan.create(
      {
        groupLoanNo,
        groupId: group.id,
        productId: product.id,
        branchId: group.branchId,
        officerId: group.officerId,
        frequency: input.frequency,
        instalments: input.instalments,
        purpose: input.purpose ?? null,
        applicationDate: today(),
        requestedFirstRepaymentDate: input.firstRepaymentDate ?? null,
        status: 'PENDING',
        principal: sum(input.members.map((m) => m.principal)),
        memberCount: input.members.length,
        createdBy: req.user.id,
      },
      { transaction },
    );
    for (const m of input.members) {
      try {
        await applyForLoan(
          req,
          { customerId: m.customerId, productId: product.id, principal: m.principal, instalments: input.instalments, frequency: input.frequency, firstRepaymentDate: input.firstRepaymentDate, purpose: m.purpose ?? input.purpose, officerId: group.officerId ?? undefined, groupLoanId: gl.id },
          { transaction },
        );
      } catch (err) {
        // Say which member the problem is with (e.g. amount outside the product's limits).
        const c = await Customer.findByPk(m.customerId, { attributes: ['firstName', 'lastName'], transaction });
        if (err.expose && c) err.message = `${customerName(c)}: ${err.message}`;
        throw err;
      }
    }
    await audit(req, 'group_loan.apply', 'GroupLoan', gl.id, { groupLoanNo, groupId: group.id, principal: gl.principal, members: ids.length }, transaction);
    // Fees and collateral taken with the application: saved together, or not at all.
    if (input.upfrontPayment) {
      if (!can(req.user, 'repayments.post')) throw forbidden('You can apply for the group loan, but not take the registration fees and collateral');
      await payMembersUpfront(req, gl, input.upfrontPayment, transaction, { orNone: true });
    }
    return gl;
  });
}

export async function decideGroupLoan(req, id, { approve, notes }) {
  return sequelize.transaction(async (transaction) => {
    const gl = await lockGroupLoan(req, id, transaction);
    if (gl.status !== 'PENDING') throw conflict(`Group loan is ${gl.status}, not pending`, 'INVALID_STATUS');
    if (gl.createdBy === req.user.id) throw forbidden('A loan must be approved or rejected by someone other than the person who captured it');
    const pending = await memberLoans(gl.id, transaction, { status: 'PENDING' });
    if (approve) await assertMembersKycVerified(pending, transaction);
    if (approve) {
      // Every member pays their registration fee and collateral before the group loan can be approved.
      const settings = await getSettings(transaction);
      const unpaid = pending.filter((l) => !l.upfrontPaidDate && requirementFor(l, settings).total > 0);
      if (unpaid.length) {
        const names = await Customer.findAll({ where: { id: unpaid.map((l) => l.customerId) }, attributes: ['firstName', 'lastName'], transaction });
        throw conflict(`The registration fee and collateral are still unpaid for ${names.map(customerName).join(', ')}`, 'UPFRONT_UNPAID');
      }
    }
    if (approve && pending.length) {
      // The group's total decides the approval band; the approvals are kept on every member loan.
      const a = await recordApproval(req.user, pending.reduce((s, l) => s + l.principal, 0), pending[0].approvals, transaction, notes, { productId: pending[0].productId, branchId: gl.branchId ?? pending[0].branchId });
      for (const loan of pending) await loan.update({ approvals: a.approvals }, { transaction });
      if (!a.complete) {
        await audit(req, 'group_loan.approve_first', 'GroupLoan', gl.id, { notes }, transaction);
        return gl;
      }
    }
    for (const loan of pending) {
      await decide(req, loan.id, { approve, notes }, { transaction, fromGroup: true });
    }
    await syncGroupLoanStatus(gl.id, transaction);
    await audit(req, approve ? 'group_loan.approve' : 'group_loan.reject', 'GroupLoan', gl.id, { notes }, transaction);
    return gl;
  });
}

/** Every member's KYC verified before the group loan is approved or paid out (setting kycBeforeLoan); names them all. */
async function assertMembersKycVerified(loans, transaction) {
  if (!(await complianceSettings(transaction)).kycBeforeLoan) return;
  const unverified = await Customer.findAll({ where: { id: loans.map((l) => l.customerId), kycStatus: { [Op.ne]: 'VERIFIED' } }, attributes: ['firstName', 'lastName'], transaction });
  if (unverified.length) throw conflict(`KYC is not verified yet for ${unverified.map(customerName).join(', ')}. A manager must verify each member's identity first.`, 'KYC_NOT_VERIFIED');
}

/** Pay every unpaid member's fee and collateral (one receipt each). `orNone`: nobody owes anything is fine. */
async function payMembersUpfront(req, gl, input, transaction, { orNone = false } = {}) {
  const settings = await getSettings(transaction);
  const unpaid = (await memberLoans(gl.id, transaction, { status: 'PENDING' })).filter((l) => !l.upfrontPaidDate && requirementFor(l, settings).total > 0);
  if (!unpaid.length) {
    if (orNone) return [];
    throw badRequest('Every member has already paid');
  }
  const receipts = [];
  for (const loan of unpaid) {
    try {
      const paid = await payUpfront(req, loan.id, input, { transaction });
      receipts.push({ loanId: loan.id, receiptNo: paid.upfrontReceiptNo, fee: paid.processingFee + (paid.supportFee ?? 0), collateral: paid.collateralAmount });
    } catch (err) {
      const c = await Customer.findByPk(loan.customerId, { attributes: ['firstName', 'lastName'], transaction });
      if (err.expose && c) err.message = `${customerName(c)}: ${err.message}`;
      throw err;
    }
  }
  await audit(req, 'group_loan.upfront_paid', 'GroupLoan', gl.id, { members: receipts.length, method: input.method }, transaction);
  return receipts;
}

/** Record the registration fee and collateral for every member who has not paid yet (one receipt each). */
export async function payGroupUpfront(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    const gl = await lockGroupLoan(req, id, transaction);
    if (gl.status !== 'PENDING') throw conflict(`Group loan is ${gl.status}; fees and collateral are paid while it is pending`, 'INVALID_STATUS');
    return payMembersUpfront(req, gl, input, transaction);
  });
}

export async function disburseGroupLoan(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    const gl = await lockGroupLoan(req, id, transaction);
    if (gl.status !== 'APPROVED') throw conflict(`Group loan is ${gl.status}; only approved loans can be disbursed`, 'INVALID_STATUS');
    const loans = await memberLoans(gl.id, transaction, { status: 'APPROVED' });
    await assertMembersKycVerified(loans, transaction);
    const cheques = new Map((input.cheques ?? []).map((c) => [c.loanId, c]));
    if (input.method === 'CHEQUE') {
      const missing = loans.filter((l) => !cheques.get(l.id)?.number);
      if (missing.length) throw badRequest('Enter a cheque number for every member');
      const numbers = loans.map((l) => cheques.get(l.id).number.trim());
      if (new Set(numbers).size !== numbers.length) throw badRequest('Each member needs a different cheque number');
    }
    const disbursementDate = toIso(input.disbursementDate ?? today());
    for (const loan of loans) {
      const c = cheques.get(loan.id);
      await disburse(
        req,
        loan.id,
        {
          disbursementDate,
          firstRepaymentDate: input.firstRepaymentDate,
          method: input.method,
          reference: input.reference,
          bankAccountId: input.bankAccountId,
          cheque: input.method === 'CHEQUE' ? { number: c.number, date: c.date ?? input.chequeDate, payeeName: c.payeeName } : null,
        },
        { transaction, fromGroup: true },
      );
    }
    await gl.update({ disbursementDate }, { transaction });
    await syncGroupLoanStatus(gl.id, transaction);
    await audit(req, 'group_loan.disburse', 'GroupLoan', gl.id, { disbursementDate, method: input.method, members: loans.length }, transaction);
    return gl;
  });
}

// --- Group repayments ---------------------------------------------------------------------------------
/** Each active member loan with what is due by `asOf` (arrears + instalments due) and the full balance. */
export async function memberDues(groupLoanId, asOf, transaction) {
  const loans = await memberLoans(groupLoanId, transaction, { status: 'ACTIVE' });
  const rows = loans.length ? await LoanSchedule.findAll({ where: { loanId: loans.map((l) => l.id) }, transaction }) : [];
  return loans.map((l) => {
    const mine = rows.filter((r) => r.loanId === l.id);
    return {
      loanId: l.id,
      due: sum(mine.filter((r) => r.dueDate <= asOf).map((r) => instalmentOutstanding(toEngine(r)))),
      outstanding: sum(mine.map((r) => instalmentOutstanding(toEngine(r)))),
    };
  });
}

export async function suggestSplit(req, id, { amount, paymentDate }) {
  const gl = await GroupLoan.findByPk(id);
  if (!gl) throw notFound('Group loan');
  assertInScope(req.user, gl);
  const dues = await memberDues(gl.id, paymentDate ?? today());
  const totalDue = sum(dues.map((d) => d.due));
  const outstanding = sum(dues.map((d) => d.outstanding));
  let split = dues.map((d) => ({ loanId: d.loanId, amount: 0 }));
  if (amount) {
    try {
      split = splitGroupPayment(amount, dues);
    } catch (err) {
      throw badRequest(err.message);
    }
  }
  return { totalDue, outstanding, members: dues.map((d, i) => ({ ...d, amount: split[i].amount })) };
}

export async function postGroupRepayment(req, id, input) {
  await assertMayCollect(req.user); // a loan officer with an old day not accounted for
  return sequelize.transaction(async (transaction) => {
    const gl = await lockGroupLoan(req, id, transaction);
    if (gl.status !== 'ACTIVE') throw conflict(`Repayments can only be taken on an active group loan (this one is ${gl.status})`, 'INVALID_STATUS');
    await guardDuplicate({ model: GroupRepayment, where: { groupLoanId: gl.id, reversed: false, paymentDate: input.paymentDate ?? today() }, amount: input.amount, reference: input.reference, method: input.method, confirm: input.confirmDuplicate, what: 'a repayment on this group loan', transaction });
    const paymentDate = input.paymentDate ?? today();
    if (paymentDate > today()) throw badRequest('Payment date cannot be in the future');
    if (paymentDate < gl.disbursementDate) throw badRequest('Payment date cannot be before the disbursement date');
    assertBackdateAllowed(req.user, paymentDate, today(), 'A repayment dated');

    const dues = await memberDues(gl.id, paymentDate, transaction);
    // No repayment before the first due date (as for a single loan; Operations settings can turn it off).
    if (dues.length && (await opsSettings(transaction)).repayments.onlyWhenDue) {
      const firsts = await LoanSchedule.findAll({ where: { loanId: dues.map((d) => d.loanId), instalmentNo: 1 }, attributes: ['dueDate'], transaction });
      const first = firsts.map((r) => r.dueDate).sort()[0];
      if (first && first > paymentDate) {
        throw conflict(`Repayments start on the first due date: this group's first payment is due on ${displayDay(first)}. Take the payment from that day.`, 'NOT_DUE_YET', { firstDueDate: first });
      }
    }
    let split;
    if (input.split?.length) {
      const known = new Set(dues.map((d) => d.loanId));
      if (input.split.some((s) => !known.has(s.loanId))) throw badRequest('The split names a loan that is not an active loan of this group');
      if (new Set(input.split.map((s) => s.loanId)).size !== input.split.length) throw badRequest('Each member can appear only once in the split');
      if (sum(input.split.map((s) => s.amount)) !== input.amount) throw badRequest('The members\' amounts must add up to the amount received');
      split = input.split;
    } else {
      try {
        split = splitGroupPayment(input.amount, dues);
      } catch (err) {
        throw badRequest(err.message);
      }
    }

    const receiptNo = await nextNumber('group-receipt', { prefix: 'GR', width: 7, transaction });
    const gr = await GroupRepayment.create(
      { receiptNo, groupLoanId: gl.id, amount: input.amount, paymentDate, method: input.method, reference: input.reference ?? null, notes: input.notes ?? null, receivedBy: req.user.id },
      { transaction },
    );
    for (const part of split.filter((s) => s.amount > 0)) {
      try {
        await postRepayment(req, part.loanId, { amount: part.amount, paymentDate, method: input.method, reference: input.reference ?? receiptNo, notes: `Group receipt ${receiptNo}` }, { transaction, groupRepaymentId: gr.id });
      } catch (err) {
        const loan = await Loan.findByPk(part.loanId, { include: [{ model: Customer, as: 'customer', attributes: ['firstName', 'lastName'] }], transaction });
        if (err.expose && loan) err.message = `${customerName(loan.customer)}: ${err.message}`;
        throw err;
      }
    }
    await audit(req, 'group_repayment.post', 'GroupLoan', gl.id, { receiptNo, amount: input.amount, split }, transaction);
    return gr;
  });
}

export async function reverseGroupRepayment(req, id, { reason }, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const gr = await findForUpdate(GroupRepayment, { id }, { transaction });
    if (!gr) throw notFound('Group repayment');
    const gl = await lockGroupLoan(req, gr.groupLoanId, transaction);
    if (gr.reversed) throw conflict('This receipt has already been reversed', 'ALREADY_REVERSED');
    const parts = await Repayment.findAll({ where: { groupRepaymentId: gr.id, reversed: false }, transaction });
    for (const p of parts) await reverseRepayment(req, p.id, { reason }, { transaction, fromGroup: true });
    await gr.update({ reversed: true, reversedAt: new Date(), reversedBy: req.user.id, reversalReason: reason }, { transaction });
    await syncGroupLoanStatus(gl.id, transaction);
    await audit(req, 'group_repayment.reverse', 'GroupLoan', gl.id, { receiptNo: gr.receiptNo, amount: gr.amount, reason }, transaction);
    return gr;
  });
}
