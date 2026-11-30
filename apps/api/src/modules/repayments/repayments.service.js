import { allocatePayment, instalmentOutstanding, sum } from '@mc/shared';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { withTx } from '../../lib/tx.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertBackdateAllowed, assertInScope } from '../../middleware/auth.js';
import { sequelize, Account, Loan, LoanSchedule, Repayment, RepaymentAllocation } from '../../models/index.js';
import { post } from '../accounts/ledger.service.js';
import { refreshLoan, toEngine } from '../loans/loans.service.js';

const FIELD = { PRINCIPAL: 'principalPaid', INTEREST: 'interestPaid', CHARGES: 'chargesPaid', PENALTY: 'penaltyPaid' };

async function loadSchedule(loanId, transaction) {
  return LoanSchedule.findAll({ where: { loanId }, order: [['instalmentNo', 'ASC']], transaction });
}

/** Apply engine allocations to schedule rows and persist them + the allocation lines. */
async function applyAllocations(repayment, rows, result, transaction) {
  const byNo = new Map(rows.map((r) => [r.instalmentNo, r]));
  for (const updated of result.instalments) {
    const row = byNo.get(updated.instalmentNo);
    let changed = false;
    for (const f of Object.values(FIELD)) {
      if (row[f] !== updated[f]) {
        row[f] = updated[f];
        changed = true;
      }
    }
    if (changed) {
      row.paidDate = instalmentOutstanding(updated) === 0 ? repayment.paymentDate : null;
      await row.save({ transaction });
    }
  }
  await RepaymentAllocation.bulkCreate(
    result.allocations.map((a) => ({ repaymentId: repayment.id, scheduleId: byNo.get(a.instalmentNo).id, instalmentNo: a.instalmentNo, component: a.component, amount: a.amount })),
    { transaction },
  );
  repayment.principalPaid = result.totals.PRINCIPAL;
  repayment.interestPaid = result.totals.INTEREST;
  repayment.chargesPaid = result.totals.CHARGES;
  repayment.penaltyPaid = result.totals.PENALTY;
  await repayment.save({ transaction });
}

/** `groupRepaymentId` (set by the group repayment flow) links the member's share to the group receipt. */
export async function postRepayment(req, loanId, input, { transaction: outer, groupRepaymentId = null } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    if (loan.status !== 'ACTIVE') throw conflict(`Repayments can only be posted to active loans (this loan is ${loan.status})`, 'INVALID_STATUS');
    const paymentDate = input.paymentDate ?? today();
    if (paymentDate > today()) throw badRequest('Payment date cannot be in the future');
    if (paymentDate < loan.disbursementDate) throw badRequest('Payment date cannot be before the disbursement date');
    assertBackdateAllowed(req.user, paymentDate, today(), 'A repayment dated');

    const rows = await loadSchedule(loan.id, transaction);
    const outstanding = sum(rows.map((r) => instalmentOutstanding(toEngine(r))));
    if (input.amount > outstanding) {
      throw badRequest(`Amount exceeds the outstanding balance of ${(outstanding / 100).toFixed(2)}`, { outstanding });
    }

    const result = allocatePayment(input.amount, rows.map(toEngine), loan.terms.allocationOrder);
    const receiptNo = await nextNumber('receipt', { prefix: 'RC', width: 8, transaction });
    const repayment = await Repayment.create(
      { receiptNo, loanId: loan.id, amount: input.amount, paymentDate, method: input.method, reference: input.reference ?? null, notes: input.notes ?? null, receivedBy: req.user.id, groupRepaymentId },
      { transaction },
    );
    await applyAllocations(repayment, rows, result, transaction);

    // Collateral applied to the loan: comes out of the locked part of savings and reduces the lien.
    if (input.method === 'COLLATERAL') {
      if (input.amount > loan.collateralHeld) throw badRequest(`Only ${(loan.collateralHeld / 100).toFixed(2)} of collateral is held for this loan`);
      const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
      if (!savings) throw badRequest('Customer has no active savings account');
      const locked = await findForUpdate(Account, { id: savings.id }, { transaction });
      await post(locked, { type: 'COLLATERAL_APPLIED', direction: 'DEBIT', amount: input.amount, loanId: loan.id, repaymentId: repayment.id, txnDate: paymentDate, reference: receiptNo, narration: `Collateral applied to ${loan.loanNo}`, userId: req.user.id, fromCollateral: true }, transaction);
      await loan.update({ collateralHeld: loan.collateralHeld - input.amount }, { transaction });
    }
    // Funds from savings: debit the customer's savings first (fails on insufficient balance).
    if (input.method === 'SAVINGS') {
      const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
      if (!savings) throw badRequest('Customer has no active savings account');
      const locked = await findForUpdate(Account, { id: savings.id }, { transaction });
      await post(locked, { type: 'LOAN_REPAYMENT', direction: 'DEBIT', amount: input.amount, loanId: loan.id, repaymentId: repayment.id, txnDate: paymentDate, reference: receiptNo, narration: `Repayment of ${loan.loanNo}`, userId: req.user.id }, transaction);
    }
    const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
    const narration = input.method === 'COLLATERAL' ? 'Repayment from cash collateral' : `Repayment (${input.method.replace('_', ' ').toLowerCase()})`;
    await post(account, { type: 'REPAYMENT', direction: 'CREDIT', amount: input.amount, loanId: loan.id, repaymentId: repayment.id, txnDate: paymentDate, reference: receiptNo, narration, userId: req.user.id }, transaction);

    const lastRepaymentDate = loan.lastRepaymentDate && loan.lastRepaymentDate > paymentDate ? loan.lastRepaymentDate : paymentDate;
    await loan.update({ lastRepaymentDate }, { transaction });
    await refreshLoan(loan, today(), transaction, rows);
    await audit(req, 'repayment.post', 'Loan', loan.id, { receiptNo, amount: input.amount, totals: result.totals }, transaction);
    return repayment;
  });
}

/**
 * Reverse a repayment. All instalment "paid" amounts are reset and every remaining (non-reversed)
 * repayment is re-allocated in payment order, so the schedule ends up exactly as if the reversed
 * payment had never been received. Penalties already accrued are kept.
 */
export async function reverseRepayment(req, repaymentId, { reason }, { transaction: outer, fromGroup = false } = {}) {
  return withTx(outer, async (transaction) => {
    const target = await Repayment.findByPk(repaymentId, { transaction });
    if (!target) throw notFound('Repayment');
    if (target.groupRepaymentId && !fromGroup) throw conflict('This payment is part of a group receipt. Reverse the group receipt instead.', 'GROUP_REPAYMENT');
    const loan = await findForUpdate(Loan, { id: target.loanId }, { transaction });
    assertInScope(req.user, loan);
    if (!['ACTIVE', 'CLOSED'].includes(loan.status)) throw conflict(`Cannot reverse repayments on a ${loan.status} loan`, 'INVALID_STATUS');
    const repayment = await findForUpdate(Repayment, { id: repaymentId }, { transaction });
    if (repayment.reversed) throw conflict('This repayment has already been reversed', 'ALREADY_REVERSED');

    await repayment.update({ reversed: true, reversedAt: new Date(), reversedBy: req.user.id, reversalReason: reason }, { transaction });

    const rows = await loadSchedule(loan.id, transaction);
    for (const row of rows) {
      Object.values(FIELD).forEach((f) => (row[f] = 0));
      row.paidDate = null;
      await row.save({ transaction });
    }
    const remaining = await Repayment.findAll({ where: { loanId: loan.id, reversed: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']], transaction });
    await RepaymentAllocation.destroy({ where: { repaymentId: [repayment.id, ...remaining.map((r) => r.id)] }, transaction });
    await repayment.update({ principalPaid: 0, interestPaid: 0, chargesPaid: 0, penaltyPaid: 0 }, { transaction });
    for (const r of remaining) {
      const result = allocatePayment(r.amount, rows.map(toEngine), loan.terms.allocationOrder);
      await applyAllocations(r, rows, result, transaction);
    }

    const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
    const original = { loanId: loan.id, repaymentId: repayment.id, txnDate: today(), reference: repayment.receiptNo, userId: req.user.id };
    await post(account, { ...original, type: 'REVERSAL', direction: 'DEBIT', amount: repayment.amount, narration: `Reversal of ${repayment.receiptNo}: ${reason}` }, transaction);
    if (repayment.method === 'SAVINGS' || repayment.method === 'COLLATERAL') {
      const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS' }, transaction });
      const locked = await findForUpdate(Account, { id: savings.id }, { transaction });
      await post(locked, { ...original, type: 'REVERSAL', direction: 'CREDIT', amount: repayment.amount, narration: `Reversal of ${repayment.receiptNo}` }, transaction);
      // Collateral put back is locked again (a closed loan re-locks it when it reopens, in refreshLoan).
      if (repayment.method === 'COLLATERAL' && loan.status === 'ACTIVE') await loan.update({ collateralHeld: loan.collateralHeld + repayment.amount }, { transaction });
    }

    await loan.update({ lastRepaymentDate: remaining.length ? remaining[remaining.length - 1].paymentDate : null }, { transaction });
    await refreshLoan(loan, today(), transaction, rows);
    await audit(req, 'repayment.reverse', 'Loan', loan.id, { receiptNo: repayment.receiptNo, amount: repayment.amount, reason }, transaction);
    return repayment;
  });
}
