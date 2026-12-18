import { allocatePayment, displayDay, instalmentOutstanding, sum } from '@mc/shared';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { withTx } from '../../lib/tx.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertBackdateAllowed, assertInScope } from '../../middleware/auth.js';
import { sequelize, Account, Loan, LoanSchedule, Repayment, RepaymentAllocation } from '../../models/index.js';
import { post } from '../accounts/ledger.service.js';
import { holdOverpayment } from './overpayments.service.js';
import { refreshLoan, toEngine } from '../loans/loans.service.js';
import { postReallocation, postRepaymentJournal, postRepaymentReversal, repaymentSplit } from '../accounting/postings.js';
import { paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { Customer } from '../../models/index.js';
import { ghs, loanValues, queueSms } from '../sms/sms.service.js';
import { guardDuplicate } from '../../lib/duplicates.js';
import { opsSettings } from '../ops/settings.js';
import { assertMayCollect } from '../collections/accounts.service.js';

/** A recovery on a written-off loan is undone on its own: the schedule was never touched. */
async function reverseRecovery(req, target, reason, transaction) {
  const loan = await findForUpdate(Loan, { id: target.loanId }, { transaction });
  assertInScope(req.user, loan);
  const r = await findForUpdate(Repayment, { id: target.id }, { transaction });
  if (r.reversed) throw conflict('This repayment has already been reversed', 'ALREADY_REVERSED');
  await r.update({ reversed: true, reversedAt: new Date(), reversedBy: req.user.id, reversalReason: reason }, { transaction });
  await loan.update({ recoveredAmount: loan.recoveredAmount - r.amount }, { transaction });
  const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
  const base = { loanId: loan.id, repaymentId: r.id, txnDate: today(), reference: r.receiptNo, userId: req.user.id };
  await post(account, { ...base, type: 'REVERSAL', direction: 'DEBIT', amount: r.amount, narration: `Recovery ${r.receiptNo} reversed: ${reason}` }, transaction);
  await post(account, { ...base, type: 'REVERSAL', direction: 'CREDIT', amount: r.amount, narration: 'Recovery income reversed' }, transaction);
  await postJournal({ date: today(), branchId: loan.branchId, sourceType: 'RECOVERY', sourceId: r.id, narration: `Reversal of recovery ${r.receiptNo}: ${reason}`, reference: r.receiptNo, lines: [{ account: await systemAccount('RECOVERIES', transaction), debit: r.amount }, { account: await paymentAccount(r.method, { branchId: loan.branchId }, transaction), credit: r.amount }], userId: req.user.id }, transaction);
  await audit(req, 'repayment.reverse', 'Loan', loan.id, { receiptNo: r.receiptNo, amount: r.amount, reason, recovery: true }, transaction);
  return r;
}

export const FIELD = { PRINCIPAL: 'principalPaid', INTEREST: 'interestPaid', CHARGES: 'chargesPaid', PENALTY: 'penaltyPaid' };

export async function loadSchedule(loanId, transaction) {
  return LoanSchedule.findAll({ where: { loanId }, order: [['instalmentNo', 'ASC']], transaction });
}

/** Apply engine allocations to schedule rows and persist them + the allocation lines. */
export async function applyAllocations(repayment, rows, result, transaction) {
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
/** `byHand`: entered by a person (the repayment form or the field app), so a likely duplicate is refused unless confirmed. */
/**
 * No repayment before the first due date: refused (NOT_DUE_YET) while instalment 1 is due after `paymentDate`, unless
 * Operations settings turn the rule off. `rows`: the loan's schedule in instalment order, or its id to load it.
 */
export async function assertFirstDueReached(rows, paymentDate = today(), transaction) {
  if (!(await opsSettings(transaction)).repayments.onlyWhenDue) return;
  const schedule = Array.isArray(rows) ? rows : await loadSchedule(rows, transaction);
  const first = schedule[0]; // instalment 1
  if (first && first.dueDate > paymentDate) {
    throw conflict(`Repayments start on the first due date: the first payment of GH₵${ghs(instalmentOutstanding(toEngine(first)))} is due on ${displayDay(first.dueDate)}. Take the payment from that day. To pay off the whole loan early, use Settle early on the loan’s page.`, 'NOT_DUE_YET', { firstDueDate: first.dueDate });
  }
}

/** `onlyWhenDue`: the repayment form and the field app; refused before the first instalment's due date (Operations settings can turn this off). After it, any day. */
export async function postRepayment(req, loanId, input, { transaction: outer, groupRepaymentId = null, byHand = false, onlyWhenDue = false, captured = false } = {}) {
  return withTx(outer, async (transaction) => {
    // Sent again by the field app or MTN: the first one counts, the rest return it.
    if (input.clientRef) {
      const dup = await Repayment.findOne({ where: { clientRef: input.clientRef }, transaction });
      if (dup) return dup;
    }
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    // Checked again now the loan is locked: two sends of the same item at once both got past the check above.
    if (input.clientRef) {
      const dup = await Repayment.findOne({ where: { clientRef: input.clientRef }, transaction });
      if (dup) return dup;
    }
    // A loan officer with an old day not accounted for takes no more money (Operations settings). Payments already
    // taken offline (`captured`) still come in, so the record isn't lost.
    if (byHand && !captured) await assertMayCollect(req.user, transaction);
    if (loan.status !== 'ACTIVE') throw conflict(`Repayments can only be posted to active loans (this loan is ${loan.status})`, 'INVALID_STATUS');
    // Entered by hand: refuse what looks like the same money twice (the loan is locked, so two at once queue here).
    if (byHand) {
      await guardDuplicate({ model: Repayment, where: { loanId: loan.id, reversed: false, paymentDate: input.paymentDate ?? today() }, amount: input.amount, reference: input.reference, method: input.method, confirm: input.confirmDuplicate, what: 'a repayment on this loan', transaction });
    }
    const paymentDate = input.paymentDate ?? today();
    if (paymentDate > today()) throw badRequest('Payment date cannot be in the future');
    if (paymentDate < loan.disbursementDate) throw badRequest('Payment date cannot be before the disbursement date');
    assertBackdateAllowed(req.user, paymentDate, today(), 'A repayment dated');

    const rows = await loadSchedule(loan.id, transaction);
    if (onlyWhenDue) await assertFirstDueReached(rows, paymentDate, transaction);
    const outstanding = sum(rows.map((r) => instalmentOutstanding(toEngine(r))));
    // More than is owed: refused, unless the extra is to be held for the customer (refunded or moved to savings later).
    let excess = 0;
    if (input.amount > outstanding) {
      if (!input.holdExcess || outstanding <= 0 || !['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE'].includes(input.method)) {
        throw badRequest(`Amount exceeds the outstanding balance of ${(outstanding / 100).toFixed(2)}`, { outstanding });
      }
      excess = input.amount - outstanding;
      input = { ...input, amount: outstanding };
    }

    const result = allocatePayment(input.amount, rows.map(toEngine), loan.terms.allocationOrder);
    const receiptNo = await nextNumber('receipt', { prefix: 'RC', width: 8, transaction });
    const repayment = await Repayment.create(
      { receiptNo, loanId: loan.id, amount: input.amount, paymentDate, method: input.method, reference: input.reference ?? null, notes: input.notes ?? null, receivedBy: req.user.id, groupRepaymentId, clientRef: input.clientRef ?? null },
      { transaction },
    );
    await applyAllocations(repayment, rows, result, transaction);
    await postRepaymentJournal(loan, repayment, { userId: req.user.id }, transaction);

    // Collateral applied to the loan: comes out of the locked part of savings and reduces the lien.
    if (input.method === 'COLLATERAL') {
      if (input.amount > loan.collateralHeld) throw badRequest(`Only ${(loan.collateralHeld / 100).toFixed(2)} of collateral is held for this loan`);
      const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
      if (!savings) throw badRequest('Customer has no active collateral account');
      const locked = await findForUpdate(Account, { id: savings.id }, { transaction });
      await post(locked, { type: 'COLLATERAL_APPLIED', direction: 'DEBIT', amount: input.amount, loanId: loan.id, repaymentId: repayment.id, txnDate: paymentDate, reference: receiptNo, narration: `Collateral applied to ${loan.loanNo}`, userId: req.user.id, fromCollateral: true }, transaction);
      await loan.update({ collateralHeld: loan.collateralHeld - input.amount }, { transaction });
    }
    // Funds from savings: debit the customer's savings first (fails on insufficient balance).
    if (input.method === 'SAVINGS') {
      const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
      if (!savings) throw badRequest('Customer has no active collateral account');
      const locked = await findForUpdate(Account, { id: savings.id }, { transaction });
      await post(locked, { type: 'LOAN_REPAYMENT', direction: 'DEBIT', amount: input.amount, loanId: loan.id, repaymentId: repayment.id, txnDate: paymentDate, reference: receiptNo, narration: `Repayment of ${loan.loanNo}`, userId: req.user.id }, transaction);
    }
    const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
    const narration = input.method === 'COLLATERAL' ? 'Repayment from cash collateral' : `Repayment (${input.method.replace('_', ' ').toLowerCase()})`;
    await post(account, { type: 'REPAYMENT', direction: 'CREDIT', amount: input.amount, loanId: loan.id, repaymentId: repayment.id, txnDate: paymentDate, reference: receiptNo, narration, userId: req.user.id }, transaction);

    const lastRepaymentDate = loan.lastRepaymentDate && loan.lastRepaymentDate > paymentDate ? loan.lastRepaymentDate : paymentDate;
    await loan.update({ lastRepaymentDate }, { transaction });
    await refreshLoan(loan, today(), transaction, rows);
    if (input.method !== 'TOP_UP') {
      const customer = await Customer.findByPk(loan.customerId, { transaction });
      await queueSms({ customer, loan, event: 'REPAYMENT', values: loanValues(loan, { amount: ghs(input.amount), receiptNo }), createdBy: req.user.id }, transaction);
    }
    if (excess) {
      const o = await holdOverpayment(req, { loan, amount: excess, method: input.method, reference: input.reference ?? receiptNo, source: input.clientRef?.startsWith('momo:') ? 'MOMO' : 'COUNTER', repaymentId: repayment.id, receivedDate: paymentDate }, transaction);
      repayment.dataValues.overpayment = { id: o.id, overpaymentNo: o.overpaymentNo, amount: o.amount };
    }
    await audit(req, 'repayment.post', 'Loan', loan.id, { receiptNo, amount: input.amount, totals: result.totals, ...(excess && { overpaid: excess }) }, transaction);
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
    if (target.isRecovery) return reverseRecovery(req, target, reason, transaction);
    if (target.method === 'TOP_UP') throw conflict('This loan was settled by a top-up loan; that settlement cannot be reversed on its own', 'TOP_UP_SETTLEMENT');
    const loan = await findForUpdate(Loan, { id: target.loanId }, { transaction });
    assertInScope(req.user, loan);
    if (!['ACTIVE', 'CLOSED'].includes(loan.status)) throw conflict(`Cannot reverse repayments on a ${loan.status} loan`, 'INVALID_STATUS');
    const repayment = await findForUpdate(Repayment, { id: repaymentId }, { transaction });
    if (repayment.reversed) throw conflict('This repayment has already been reversed', 'ALREADY_REVERSED');

    // The split as booked in the ledger, for the reversal and the re-allocation journals.
    const bookedSplit = repaymentSplit(repayment);
    const statusBefore = loan.status;
    await repayment.update({ reversed: true, reversedAt: new Date(), reversedBy: req.user.id, reversalReason: reason }, { transaction });

    const rows = await loadSchedule(loan.id, transaction);
    for (const row of rows) {
      Object.values(FIELD).forEach((f) => (row[f] = 0));
      row.paidDate = null;
      await row.save({ transaction });
    }
    // A loan brought over from the previous system starts from what had been repaid there.
    const migratedPaid = loan.terms?.migration?.amountPaid ?? 0;
    if (migratedPaid > 0) {
      // Penalties were added after the old system's payments, so those payments never went to penalties.
      const base = allocatePayment(migratedPaid, rows.map((r) => ({ ...toEngine(r), penaltyDue: 0 })), loan.terms.allocationOrder);
      const byNo = new Map(base.instalments.map((x) => [x.instalmentNo, x]));
      for (const row of rows) {
        for (const f of Object.values(FIELD)) if (f !== 'penaltyPaid') row[f] = byNo.get(row.instalmentNo)[f];
        if (instalmentOutstanding(toEngine(row)) === 0) row.paidDate = loan.terms.migration.importedOn;
        await row.save({ transaction });
      }
    }
    const remaining = await Repayment.findAll({ where: { loanId: loan.id, reversed: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']], transaction });
    await RepaymentAllocation.destroy({ where: { repaymentId: [repayment.id, ...remaining.map((r) => r.id)] }, transaction });
    await repayment.update({ principalPaid: 0, interestPaid: 0, chargesPaid: 0, penaltyPaid: 0 }, { transaction });
    const oldSplits = remaining.map(repaymentSplit);
    for (const r of remaining) {
      const result = allocatePayment(r.amount, rows.map(toEngine), loan.terms.allocationOrder);
      await applyAllocations(r, rows, result, transaction);
    }
    const diff = { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
    remaining.forEach((r, i) => Object.entries(repaymentSplit(r)).forEach(([k, v]) => (diff[k] += v - oldSplits[i][k])));
    const jDate = today();
    // Collateral paid back while the loan is open is locked again; on a closed loan it lands in free savings.
    await postRepaymentReversal(loan, repayment, bookedSplit, { date: jDate, userId: req.user.id, collateralTo: repayment.method === 'COLLATERAL' && statusBefore !== 'ACTIVE' ? 'SAVINGS' : undefined }, transaction);
    await postReallocation(loan, diff, { date: jDate, userId: req.user.id }, transaction);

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
