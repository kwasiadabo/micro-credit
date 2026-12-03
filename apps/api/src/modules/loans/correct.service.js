/**
 * Correct the disbursement date of a running loan that was paid out on a different day than recorded.
 *
 *   1. Due dates, first payment date, grace end and maturity are rebuilt from the right date with the product's
 *      rules (instalment amounts and totals stay as they are).
 *   2. The payments already received are replayed day by day in date order, with penalties accrued each day as
 *      end of day would have done under the right dates. The change in penalties is recorded on the loan account.
 *   3. The disbursement entries move to the right date: loan account, savings (if paid into savings) and the
 *      general ledger. A change in how payments split between principal, interest and penalties is posted as a
 *      re-allocation journal.
 *   4. Days late, arrears and the defaulter flag are worked out again.
 *
 * `preview` runs everything in a transaction that is then rolled back, so the preview is exactly what saving does.
 */
import { Op } from 'sequelize';
import { accruePenalty, addDays, allocatePayment, buildSchedule, instalmentOutstanding, sum, toIso } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { assertInScope } from '../../middleware/auth.js';
import { sequelize, Account, AccountTransaction, Journal, Loan, LoanSchedule, Repayment, RepaymentAllocation } from '../../models/index.js';
import { loadCalendar } from '../calendar/calendar.service.js';
import { bookSettings } from '../accounting/gl.service.js';
import { postReallocation, repaymentSplit } from '../accounting/postings.js';
import { post } from '../accounts/ledger.service.js';
import { engineTerms, refreshLoan, toEngine } from './loans.service.js';

const FIELDS = ['principalPaid', 'interestPaid', 'chargesPaid', 'penaltyPaid'];
const DISBURSEMENT_TYPES = ['DISBURSEMENT', 'INTEREST', 'CHARGE', 'FEE', 'FEE_PAYMENT'];
class Preview extends Error {}

export async function correctDisbursementDate(req, loanId, { disbursementDate, firstRepaymentDate, reason }, { preview = false } = {}) {
  let result;
  try {
    await sequelize.transaction(async (transaction) => {
      result = await correct(req, loanId, { disbursementDate: toIso(disbursementDate), firstRepaymentDate: firstRepaymentDate ? toIso(firstRepaymentDate) : null, reason }, transaction);
      if (preview) throw new Preview(); // undo everything: the preview changes nothing
    });
  } catch (err) {
    if (!(err instanceof Preview)) throw err;
  }
  return { ...result, preview };
}

async function correct(req, loanId, { disbursementDate: newDate, firstRepaymentDate, reason }, transaction) {
  const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  if (loan.status !== 'ACTIVE') throw conflict(`Only running loans can be corrected (this one is ${loan.status.toLowerCase()})`, 'INVALID_STATUS');
  if (loan.groupLoanId) throw conflict('This loan was paid out with its group; group loans cannot be corrected one member at a time', 'GROUP_LOAN');
  const oldDate = loan.disbursementDate;
  if (newDate === oldDate && !firstRepaymentDate) throw badRequest('That is already the disbursement date');
  if (newDate > today()) throw badRequest('The disbursement date cannot be in the future');
  if (newDate < loan.applicationDate) throw badRequest(`The loan was applied for on ${loan.applicationDate}; it cannot have been paid out before that`);
  const repayments = await Repayment.findAll({ where: { loanId: loan.id, reversed: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']], transaction });
  const firstPaid = repayments.find((r) => !r.isRecovery)?.paymentDate;
  if (firstPaid && firstPaid < newDate) throw badRequest(`A payment was received on ${firstPaid}, before ${newDate}: the loan must have been paid out by then`);
  const books = await bookSettings(transaction);
  for (const d of [oldDate, newDate]) {
    if (books.booksClosedThrough && d <= books.booksClosedThrough) throw conflict(`The books are closed through ${books.booksClosedThrough}; re-open that period to correct a loan paid out on ${d}`, 'PERIOD_CLOSED');
  }

  // 1. New dates (same amounts).
  const rows = await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']], transaction });
  const calendar = await loadCalendar(transaction);
  const keepFirst = loan.requestedFirstRepaymentDate && loan.requestedFirstRepaymentDate > newDate ? loan.requestedFirstRepaymentDate : null;
  const schedule = buildSchedule(engineTerms(loan, { disbursementDate: newDate, firstRepaymentDate: firstRepaymentDate ?? keepFirst }, calendar), calendar);
  if (schedule.rows.length !== rows.length) throw conflict('The schedule cannot be rebuilt with the same number of instalments', 'SCHEDULE_MISMATCH');
  const before = { firstDue: loan.firstRepaymentDate, maturity: loan.maturityDate, penalties: sum(rows.map((r) => r.penaltyDue)), daysLate: loan.daysPastDue, arrears: loan.arrearsAmount, dates: rows.map((r) => r.dueDate) };
  rows.forEach((r, i) => Object.assign(r, { dueDate: schedule.rows[i].dueDate, penaltyDue: 0, penaltyLastDate: null, paidDate: null, ...Object.fromEntries(FIELDS.map((f) => [f, 0])) }));

  // 2. Replay payments and penalties day by day.
  const rule = loan.terms?.penalty;
  const order = loan.terms.allocationOrder;
  const byNo = new Map(rows.map((r) => [r.instalmentNo, r]));
  const migrated = loan.terms?.migration;
  if (migrated?.amountPaid > 0) {
    const base = allocatePayment(migrated.amountPaid, rows.map((r) => ({ ...toEngine(r), penaltyDue: 0 })), order);
    for (const u of base.instalments) for (const f of FIELDS) if (f !== 'penaltyPaid') byNo.get(u.instalmentNo)[f] = u[f];
  }
  const allocated = repayments.filter((r) => !r.isRecovery);
  const oldSplits = allocated.map(repaymentSplit);
  await RepaymentAllocation.destroy({ where: { repaymentId: allocated.length ? allocated.map((r) => r.id) : [0] }, transaction });
  const pending = [...allocated];
  const last = today();
  for (let d = newDate; d <= last; d = addDays(d, 1)) {
    // Payments received that day, then that night's penalties (as the end-of-day run does).
    while (pending.length && pending[0].paymentDate <= d) {
      const r = pending.shift();
      const res = allocatePayment(r.amount, rows.map(toEngine), order);
      for (const u of res.instalments) {
        const row = byNo.get(u.instalmentNo);
        FIELDS.forEach((f) => (row[f] = u[f]));
        if (instalmentOutstanding(u) === 0 && !row.paidDate) row.paidDate = r.paymentDate;
      }
      await RepaymentAllocation.bulkCreate(res.allocations.map((a) => ({ repaymentId: r.id, scheduleId: byNo.get(a.instalmentNo).id, instalmentNo: a.instalmentNo, component: a.component, amount: a.amount })), { transaction });
      await r.update({ principalPaid: res.totals.PRINCIPAL, interestPaid: res.totals.INTEREST, chargesPaid: res.totals.CHARGES, penaltyPaid: res.totals.PENALTY }, { transaction });
    }
    if (!rule || rule.mode === 'NONE') continue;
    for (const row of rows) {
      if (row.dueDate >= d) continue;
      const { amount, lastDate } = accruePenalty(toEngine(row), rule, d);
      if (amount > 0) row.penaltyDue += amount;
      if (lastDate && (amount > 0 || rule.mode === 'PERCENT_DAILY')) row.penaltyLastDate = lastDate;
    }
  }
  for (const row of rows) {
    if (instalmentOutstanding(toEngine(row)) > 0) row.paidDate = null;
    await row.save({ transaction });
  }

  // 3. Ledger: penalty difference on the loan account; disbursement entries to the right date; re-allocation journal.
  const penalties = sum(rows.map((r) => r.penaltyDue));
  const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
  const ref = { loanId: loan.id, txnDate: today(), reference: loan.loanNo, userId: req.user.id };
  if (penalties > before.penalties) await post(account, { ...ref, type: 'PENALTY', direction: 'DEBIT', amount: penalties - before.penalties, narration: `Penalties recalculated: disbursement date corrected to ${newDate}` }, transaction);
  if (penalties < before.penalties) await post(account, { ...ref, type: 'PENALTY', direction: 'CREDIT', amount: before.penalties - penalties, narration: `Penalties recalculated: disbursement date corrected to ${newDate}` }, transaction);
  if (newDate !== oldDate) {
    await AccountTransaction.update({ txnDate: newDate }, { where: { loanId: loan.id, txnDate: oldDate, type: DISBURSEMENT_TYPES }, transaction });
    await AccountTransaction.update({ txnDate: newDate }, { where: { loanId: loan.id, txnDate: oldDate, type: 'LOAN_DISBURSEMENT', accountId: { [Op.ne]: loan.accountId } }, transaction });
    const journalDate = books.booksOpenedDate && newDate < books.booksOpenedDate ? books.booksOpenedDate : newDate;
    await Journal.update({ date: journalDate }, { where: { sourceType: 'DISBURSEMENT', sourceId: loan.id }, transaction });
  }
  const diff = { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
  allocated.forEach((r, i) => Object.entries(repaymentSplit(r)).forEach(([k, v]) => (diff[k] += v - oldSplits[i][k])));
  await postReallocation(loan, diff, { date: today(), userId: req.user.id }, transaction);

  // 4. Loan dates and position.
  await loan.update({ disbursementDate: newDate, firstRepaymentDate: schedule.firstDueDate, maturityDate: schedule.maturityDate, graceEndDate: schedule.graceEndDate, ...(firstRepaymentDate && { requestedFirstRepaymentDate: firstRepaymentDate }) }, { transaction });
  await refreshLoan(loan, today(), transaction, rows);
  const after = { firstDue: loan.firstRepaymentDate, maturity: loan.maturityDate, penalties, daysLate: loan.daysPastDue, arrears: loan.arrearsAmount, dates: rows.map((r) => r.dueDate) };
  await audit(req, 'loan.correct_disbursement_date', 'Loan', loan.id, { from: oldDate, to: newDate, firstRepaymentDate, reason, penaltiesBefore: before.penalties, penaltiesAfter: penalties }, transaction);
  return { loanNo: loan.loanNo, from: oldDate, to: newDate, before, after };
}
