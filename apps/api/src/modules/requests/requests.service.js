/**
 * Four eyes on reversals, restructures and write-offs (Operations settings → approvals.secondApprover, on by default).
 *
 * The person who would have done it records a request with the reason; nothing changes yet. Someone else who may
 * do the same thing (same permission, within their reach) approves it, and only then is it done, in the approver's
 * name, exactly as asked. If it can no longer be done (e.g. the payment was reversed meanwhile), approval fails with
 * the reason and the request stays open to be rejected. The requester may withdraw their own request.
 */
import { assertExtraNotSettled } from '../repayments/overpayments.service.js';
import { can } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import { sequelize, ApprovalRequest, Customer, GroupLoan, GroupRepayment, Loan, PriorPayment, Repayment, User } from '../../models/index.js';
import { opsSettings } from '../ops/settings.js';
import { postRepayment, reverseRepayment } from '../repayments/repayments.service.js';
import { reverseGroupRepayment } from '../groups/groups.service.js';
import { reversePriorPayment } from '../migration/prior-payments.service.js';
import { collateralPayments, reverseCashCollateral } from '../loans/upfront.service.js';
import { restructure } from '../loans/modify.service.js';
import { writeOff } from '../loans/loans.service.js';

const ghs = (minor) => `GH¢${(minor / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Write a loan off, applying any held cash collateral first (only the rest is written off). */
export async function writeOffLoan(req, loanId, { reason }, { transaction: outer } = {}) {
  const run = async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    const use = loan.status === 'ACTIVE' ? Math.min(loan.collateralHeld, loan.totalOutstanding) : 0;
    if (use > 0) await postRepayment(req, loan.id, { amount: use, method: 'COLLATERAL', notes: 'Cash collateral applied before write-off' }, { transaction });
    // Collateral that covers the whole balance closes the loan: nothing is left to write off.
    if ((await Loan.findByPk(loan.id, { transaction })).status === 'ACTIVE') await writeOff(req, loan.id, { reason }, { transaction });
  };
  return outer ? run(outer) : sequelize.transaction(run);
}

/** What each kind needs, does, and checks when it is asked for. */
const KINDS = {
  REPAYMENT_REVERSAL: {
    permission: 'repayments.reverse',
    ask: 'repayments.post', // whoever takes payments may ask; a manager or administrator decides
    label: 'Reverse repayment',
    async describe(target) {
      const r = await Repayment.findByPk(target, { include: [{ model: Loan, as: 'loan' }] });
      if (!r) throw notFound('Repayment');
      if (r.reversed) throw conflict('This repayment has already been reversed', 'ALREADY_REVERSED');
      if (r.groupRepaymentId) throw conflict('This payment is part of a group receipt. Reverse the group receipt instead.', 'GROUP_REPAYMENT');
      await assertExtraNotSettled(r.id);
      return { loan: r.loan, amount: r.amount, summary: `Reverse receipt ${r.receiptNo} (${ghs(r.amount)}) on ${r.loan.loanNo}` };
    },
    run: (req, q, transaction) => reverseRepayment(req, Number(q.target), { reason: q.reason }, { transaction }),
  },
  GROUP_REPAYMENT_REVERSAL: {
    permission: 'repayments.reverse',
    ask: 'repayments.post', // whoever takes payments may ask; a manager or administrator decides
    label: 'Reverse group receipt',
    async describe(target) {
      const gr = await GroupRepayment.findByPk(target);
      if (!gr) throw notFound('Group repayment');
      if (gr.reversed) throw conflict('This receipt has already been reversed', 'ALREADY_REVERSED');
      const gl = await GroupLoan.findByPk(gr.groupLoanId);
      return { groupLoan: gl, amount: gr.amount, summary: `Reverse group receipt ${gr.receiptNo} (${ghs(gr.amount)}) on ${gl.groupLoanNo}` };
    },
    run: (req, q, transaction) => reverseGroupRepayment(req, Number(q.target), { reason: q.reason }, { transaction }),
  },
  PRIOR_PAYMENT_REVERSAL: {
    permission: 'repayments.reverse',
    ask: 'repayments.post', // whoever takes payments may ask; a manager or administrator decides
    label: 'Reverse payment from the old system',
    async describe(target, loanId) {
      const p = await PriorPayment.findOne({ where: { id: target, loanId } });
      if (!p) throw notFound('Payment');
      if (p.reversed) throw conflict('This payment has already been reversed', 'ALREADY_REVERSED');
      const loan = await Loan.findByPk(loanId);
      return { loan, amount: p.amount, summary: `Reverse old-system payment of ${ghs(p.amount)} (${p.paymentDate}${p.reference ? `, ${p.reference}` : ''}) on ${loan.loanNo}` };
    },
    run: (req, q, transaction) => reversePriorPayment(req, q.loanId, Number(q.target), { reason: q.reason }, { transaction }),
  },
  COLLATERAL_REVERSAL: {
    permission: 'repayments.reverse',
    ask: 'repayments.post', // whoever takes payments may ask; a manager or administrator decides
    label: 'Reverse collateral payment',
    async describe(target, loanId) {
      const loan = await Loan.findByPk(loanId);
      if (!loan) throw notFound('Loan');
      const pay = (await collateralPayments(loan.id)).find((p) => p.receiptNo === target);
      if (!pay) throw notFound('Collateral payment');
      if (pay.reversed) throw conflict(`Collateral payment ${target} was already reversed`, 'ALREADY_REVERSED');
      return { loan, amount: pay.amount, summary: `Reverse collateral payment ${target} (${ghs(pay.amount)}) on ${loan.loanNo}` };
    },
    run: (req, q, transaction) => reverseCashCollateral(req, q.loanId, q.target, { reason: q.reason }, { transaction }),
  },
  RESTRUCTURE: {
    permission: 'waivers.approve',
    label: 'Restructure loan',
    async describe(target, _loanId, payload) {
      const loan = await Loan.findByPk(target);
      if (!loan) throw notFound('Loan');
      if (loan.status !== 'ACTIVE') throw conflict(`Only an active loan can be restructured (this one is ${loan.status})`, 'INVALID_STATUS');
      if (loan.groupLoanId) throw badRequest('Group members\' loans are restructured with the group');
      const terms = `${payload.instalments} ${payload.frequency.toLowerCase()} instalments${payload.ratePct != null ? ` at ${payload.ratePct}%` : ''}${payload.firstRepaymentDate ? `, first ${payload.firstRepaymentDate}` : ''}`;
      return { loan, amount: loan.totalOutstanding, summary: `Restructure ${loan.loanNo} (${ghs(loan.totalOutstanding)} outstanding) into ${terms}` };
    },
    run: (req, q, transaction) => restructure(req, q.loanId, { ...q.payload, reason: q.reason }, { transaction }),
  },
  WRITE_OFF: {
    permission: 'loans.writeoff',
    label: 'Write off loan',
    async describe(target) {
      const loan = await Loan.findByPk(target);
      if (!loan) throw notFound('Loan');
      if (loan.status !== 'ACTIVE') throw conflict(`Only an active loan can be written off (this one is ${loan.status})`, 'INVALID_STATUS');
      return { loan, amount: loan.totalOutstanding, summary: `Write off ${loan.loanNo} (${ghs(loan.totalOutstanding)} outstanding${loan.collateralHeld ? `, ${ghs(Math.min(loan.collateralHeld, loan.totalOutstanding))} collateral applied first` : ''})` };
    },
    run: (req, q, transaction) => writeOffLoan(req, q.loanId, { reason: q.reason }, { transaction }),
  },
};
export const REQUEST_KINDS = Object.keys(KINDS);

/** True when these actions need a second person (Operations settings; on by default). */
export async function secondApproverNeeded(transaction) {
  return (await opsSettings(transaction)).approvals?.secondApprover !== false;
}

/**
 * A reversal is asked for, not done, while Second approver is on, and always when the user only takes payments
 * (loan officers, cashiers): they give the reason and someone who may reverse payments approves it.
 */
export async function reversalIsAsked(user, transaction) {
  return !can(user, 'repayments.reverse') || secondApproverNeeded(transaction);
}

/**
 * Record a request instead of doing it. `target` is what it acts on (see KINDS); `loanId` for the kinds that act on
 * a payment of a loan. Refused if the same thing is already waiting.
 */
export async function requestApproval(req, { kind, target, loanId = null, reason, payload = null }) {
  const k = KINDS[kind];
  if (!can(req.user, k.permission) && !(k.ask && can(req.user, k.ask))) throw forbidden();
  const d = await k.describe(String(target), loanId, payload);
  const scoped = d.loan ?? d.groupLoan;
  assertInScope(req.user, scoped);
  const open = await ApprovalRequest.findOne({ where: { kind, target: String(target), status: 'PENDING', ...(loanId && { loanId }) } });
  if (open) throw conflict(`This is already waiting for approval (asked ${new Date(open.createdAt).toLocaleDateString('en-GB')}).`, 'ALREADY_REQUESTED', { requestId: open.id });
  const q = await ApprovalRequest.create({
    kind,
    target: String(target),
    loanId: d.loan?.id ?? null,
    groupLoanId: d.groupLoan?.id ?? d.loan?.groupLoanId ?? null,
    branchId: scoped.branchId,
    officerId: scoped.officerId ?? null,
    summary: d.summary.slice(0, 300),
    amount: d.amount ?? null,
    reason,
    payload,
    requestedBy: req.user.id,
  });
  await audit(req, 'request.create', 'ApprovalRequest', q.id, { kind, summary: q.summary, reason });
  return q;
}

const include = [
  { model: User, as: 'requester', attributes: ['id', 'name'] },
  { model: User, as: 'decider', attributes: ['id', 'name'], required: false },
  { model: Loan, as: 'loan', attributes: ['id', 'loanNo', 'status'], required: false, include: [{ model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName'] }] },
  { model: GroupLoan, as: 'groupLoan', attributes: ['id', 'groupLoanNo', 'status'], required: false },
];

/** Requests within the user's reach; `canDecide` on each says whether this user may approve or reject it. */
export async function listRequests(req, { status = 'PENDING', loanId, groupLoanId } = {}) {
  const rows = await ApprovalRequest.findAll({
    where: { ...scopeWhere(req.user), ...(status !== 'ALL' && { status }), ...(loanId && { loanId }), ...(groupLoanId && { groupLoanId }) },
    include,
    order: [['id', status === 'PENDING' ? 'ASC' : 'DESC']],
    limit: 200,
  });
  return rows.map((r) => {
    r.dataValues.label = KINDS[r.kind]?.label ?? r.kind;
    r.dataValues.canDecide = r.status === 'PENDING' && r.requestedBy !== req.user.id && can(req.user, KINDS[r.kind]?.permission);
    r.dataValues.canCancel = r.status === 'PENDING' && r.requestedBy === req.user.id;
    return r;
  });
}

async function lockOpen(req, id, transaction) {
  const q = await findForUpdate(ApprovalRequest, { id }, { transaction });
  if (!q) throw notFound('Request');
  assertInScope(req.user, q);
  if (q.status !== 'PENDING') throw conflict(`This request was already ${q.status.toLowerCase()}`, 'ALREADY_DECIDED');
  return q;
}

/** Approve: done now, in the approver's name, inside the same transaction (if it fails, nothing changes). */
export async function approveRequest(req, id, { notes } = {}) {
  return sequelize.transaction(async (transaction) => {
    const q = await lockOpen(req, id, transaction);
    const k = KINDS[q.kind];
    if (q.requestedBy === req.user.id) throw forbidden('Someone other than the person who asked must approve it');
    if (!can(req.user, k.permission)) throw forbidden();
    await k.run(req, q, transaction);
    await q.update({ status: 'APPROVED', decidedBy: req.user.id, decidedAt: new Date(), decisionNotes: notes ?? null }, { transaction });
    const requester = await User.findByPk(q.requestedBy, { attributes: ['name'], transaction });
    await audit(req, 'request.approve', 'ApprovalRequest', q.id, { kind: q.kind, summary: q.summary, reason: q.reason, requestedBy: requester?.name, notes: notes ?? null }, transaction);
    return q;
  });
}

/** Reject (with a reason), or the requester withdraws it: nothing is done. */
export async function closeRequest(req, id, { notes, cancel = false }) {
  return sequelize.transaction(async (transaction) => {
    const q = await lockOpen(req, id, transaction);
    if (cancel) {
      if (q.requestedBy !== req.user.id) throw forbidden('Only the person who asked can withdraw a request');
    } else {
      if (q.requestedBy === req.user.id) throw forbidden('Someone other than the person who asked must decide it; you can withdraw it');
      if (!can(req.user, KINDS[q.kind].permission)) throw forbidden();
    }
    await q.update({ status: cancel ? 'CANCELLED' : 'REJECTED', decidedBy: req.user.id, decidedAt: new Date(), decisionNotes: notes ?? null }, { transaction });
    await audit(req, cancel ? 'request.cancel' : 'request.reject', 'ApprovalRequest', q.id, { kind: q.kind, summary: q.summary, notes: notes ?? null }, transaction);
    return q;
  });
}
