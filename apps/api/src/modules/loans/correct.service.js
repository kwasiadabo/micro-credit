/**
 * Correct a running loan that was booked wrongly: its principal, interest rate, number of instalments, repayment
 * frequency, application date, disbursement date or first payment date. With `recalculate` and no change, it only
 * applies the payments again and reworks penalties (e.g. after payments were entered with their earlier dates). The loan keeps its number, its payments and its receipts.
 *
 *   1. The schedule is rebuilt from the corrected terms with the product's rules (charges included).
 *   2. The payments already received are replayed day by day in date order, with penalties accrued each day as
 *      end of day would have done. The change in penalties is recorded on the loan account.
 *   3. The books follow:
 *      - loan account: the differences in principal, interest, charges and fees;
 *      - general ledger (when the amount paid out changes): Loan portfolio against the account the loan was paid
 *        out from (cash, bank, MoMo or the customer's savings), charges income for fees deducted at payout; a loan
 *        brought over from the old system adjusts Opening balance equity instead;
 *      - a changed split of the payments between principal, interest, charges and penalties is a re-allocation;
 *      - a new disbursement date moves the disbursement entries to it.
 *   4. Days late, arrears and the defaulter flag are worked out again.
 *
 * Correcting assumes the corrected figures are what really happened (the customer received the corrected amount).
 * `preview` runs everything in a transaction that is then rolled back, so the preview is exactly what saving does.
 */
import { Op } from 'sequelize';
import { accruePenalty, addDays, allocatePayment, buildSchedule, instalmentOutstanding, sum, toIso } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { assertInScope } from '../../middleware/auth.js';
import { sequelize, Account, AccountTransaction, CreditProduct, Journal, Loan, LoanSchedule, Repayment, RepaymentAllocation } from '../../models/index.js';
import { loadCalendar } from '../calendar/calendar.service.js';
import { bookSettings, cashAccount, paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { postReallocation, repaymentSplit } from '../accounting/postings.js';
import { post } from '../accounts/ledger.service.js';
import { engineTerms, refreshLoan, toEngine } from './loans.service.js';
import { itemisedTotal } from '../migration/prior-payments.service.js';

const FIELDS = ['principalPaid', 'interestPaid', 'chargesPaid', 'penaltyPaid'];
const DISBURSEMENT_TYPES = ['DISBURSEMENT', 'INTEREST', 'CHARGE', 'FEE', 'FEE_PAYMENT'];
export const CORRECTABLE = ['principal', 'ratePct', 'rateBasis', 'interestMethod', 'charges', 'instalments', 'frequency', 'applicationDate', 'disbursementDate', 'firstRepaymentDate'];
class Preview extends Error {}

/** The loan's terms after a correction; scheduleEdited null = no longer edited (rebuilt from the terms). */
function nextTerms(terms, { charges, migration, scheduleEdited }) {
  const t = { ...terms, ...(charges && { charges }), ...(migration && { migration }) };
  if (scheduleEdited) t.scheduleEdited = scheduleEdited;
  else if (scheduleEdited === null) delete t.scheduleEdited;
  return t;
}

/**
 * A schedule from instalments edited one by one. The principal of the instalments must still add up to the
 * loan's principal (a wrong principal is corrected as such); interest and charges may change and are adjusted
 * on the loan account. Fees at payout and the amount paid out stay as they are.
 */
export function customSchedule(input, { schedule, principal, disbursementDate, graceEndDate }) {
  if (!input.length) throw badRequest('Keep at least one instalment');
  const rows = input.map((r, i) => {
    const row = { instalmentNo: i + 1, dueDate: toIso(r.dueDate), principalDue: r.principalDue, interestDue: r.interestDue, chargesDue: r.chargesDue ?? 0 };
    for (const k of ['principalDue', 'interestDue', 'chargesDue']) if (!Number.isSafeInteger(row[k]) || row[k] < 0) throw badRequest(`Instalment ${i + 1}: amounts cannot be negative`);
    row.totalDue = row.principalDue + row.interestDue + row.chargesDue;
    if (row.totalDue <= 0) throw badRequest(`Instalment ${i + 1} has nothing to pay: remove it instead`);
    if (row.dueDate <= disbursementDate) throw badRequest(`Instalment ${i + 1} is due on ${row.dueDate}, not after the loan was paid out (${disbursementDate})`);
    if (i > 0 && row.dueDate < toIso(input[i - 1].dueDate)) throw badRequest(`Instalment ${i + 1} is due before instalment ${i}: keep the dates in order`);
    return row;
  });
  const p = sum(rows.map((r) => r.principalDue));
  if (p !== principal) {
    throw badRequest(`The instalments' principal adds up to ${ghs(p)} but the loan's principal is ${ghs(principal)} (${p > principal ? 'over' : 'short'} by ${ghs(Math.abs(p - principal))}). Move the difference to another instalment; a wrong principal is corrected with Correct loan.`);
  }
  const totals = { ...schedule.totals, interest: sum(rows.map((r) => r.interestDue)), instalmentCharges: sum(rows.map((r) => r.chargesDue)), repayable: sum(rows.map((r) => r.totalDue)) };
  totals.costOfCredit = totals.interest + totals.instalmentCharges + totals.upfrontCharges;
  return { ...schedule, rows, totals, firstDueDate: rows[0].dueDate, maturityDate: rows.at(-1).dueDate, graceEndDate: graceEndDate ?? schedule.graceEndDate };
}

const ghs = (m) => `GH₵${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
const feesOf = (schedule, timing) => sum(schedule.charges.lines.filter((l) => l.timing === timing).map((l) => l.total));

export async function correctLoan(req, loanId, input, { preview = false } = {}) {
  let result;
  try {
    await sequelize.transaction(async (transaction) => {
      result = await correct(req, loanId, input, transaction);
      if (preview) throw new Preview(); // undo everything: the preview changes nothing
    });
  } catch (err) {
    if (!(err instanceof Preview)) throw err;
  }
  return { ...result, preview };
}

/** The original date-only correction (kept for the existing screen and API). */
export const correctDisbursementDate = (req, loanId, input, opts) => correctLoan(req, loanId, input, opts);

async function correct(req, loanId, input, transaction) {
  const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  if (loan.status !== 'ACTIVE') throw conflict(`Only running loans can be corrected (this one is ${loan.status.toLowerCase()})`, 'INVALID_STATUS');
  if (loan.groupLoanId) throw conflict('This loan was paid out with its group; group loans cannot be corrected one member at a time', 'GROUP_LOAN');

  // What changes (anything not given stays as it is).
  const oldDate = loan.disbursementDate;
  const next = {
    principal: input.principal ?? loan.principal,
    ratePct: input.ratePct != null ? String(input.ratePct) : String(loan.ratePct),
    rateBasis: input.rateBasis ?? loan.rateBasis,
    interestMethod: input.interestMethod ?? loan.interestMethod,
    instalments: input.instalments ?? loan.instalments,
    frequency: input.frequency ?? loan.frequency,
    disbursementDate: input.disbursementDate ? toIso(input.disbursementDate) : oldDate,
  };
  const firstRepaymentDate = input.firstRepaymentDate ? toIso(input.firstRepaymentDate) : null;
  const applicationDate = input.applicationDate ? toIso(input.applicationDate) : loan.applicationDate;
  // Charges: the loan's own (copied from the product when it was applied for). `input.charges` lists the ones to
  // keep, each with an optional new amount (fixed) or rate (percentage); any left out is removed from this loan.
  const oldCharges = loan.terms?.charges ?? [];
  let charges = oldCharges;
  if (input.charges) {
    const byCode = new Map(oldCharges.map((c) => [c.code, c]));
    charges = input.charges.map((c) => {
      const was = byCode.get(c.code);
      if (!was) throw badRequest(`This loan has no charge with code ${c.code}`);
      return {
        ...was,
        ...(was.calcType === 'FIXED' && c.amount != null && { amount: c.amount }),
        ...(was.calcType === 'PERCENT' && c.ratePct != null && { ratePct: String(c.ratePct) }),
      };
    });
  }
  const changed = {
    principal: next.principal !== loan.principal,
    ratePct: Number(next.ratePct) !== Number(loan.ratePct),
    rateBasis: next.rateBasis !== loan.rateBasis,
    interestMethod: next.interestMethod !== loan.interestMethod,
    instalments: next.instalments !== loan.instalments,
    frequency: next.frequency !== loan.frequency,
    disbursementDate: next.disbursementDate !== oldDate,
    firstRepaymentDate: !!firstRepaymentDate,
    applicationDate: applicationDate !== loan.applicationDate,
    charges: JSON.stringify(charges) !== JSON.stringify(oldCharges),
  };
  const termChanged = Object.values(changed).some(Boolean);
  // Brought over from the old system: what had been repaid there can be set straight (e.g. back to the uploaded figure).
  const setPaidBefore = input.paidBeforeImport != null;
  if (setPaidBefore && !loan.terms?.migration) throw badRequest('Only a loan brought over from the old system has an amount repaid before the import');
  if (setPaidBefore && input.migrationBasis === 'OWED') throw badRequest('Set the amount repaid before the import, or keep the balance owed at import, not both');
  changed.paidBeforeImport = setPaidBefore && input.paidBeforeImport !== (loan.terms.migration.amountPaid ?? 0);
  if (input.schedule && termChanged) throw badRequest('Edit the instalments on their own: save any change to the loan terms first, as a separate correction');
  changed.schedule = !!input.schedule;
  if (!termChanged && !input.schedule && !changed.paidBeforeImport && !input.recalculate) throw badRequest('Nothing to correct: every value is the same as on the loan');
  const newDate = next.disbursementDate;
  if (next.principal <= 0) throw badRequest('The principal must be more than zero');
  if (Number(next.ratePct) < 0) throw badRequest('The interest rate cannot be negative');
  if (next.interestMethod !== 'FLAT' && next.rateBasis === 'PER_LOAN') throw badRequest('Reducing-balance interest needs a rate per year, month or period, not one rate for the whole loan');
  if (!Number.isInteger(next.instalments) || next.instalments < 1) throw badRequest('There must be at least one instalment');
  if (changed.frequency) {
    const product = await CreditProduct.findByPk(loan.productId, { attributes: ['name', 'frequencies'], transaction });
    if (product && !product.frequencies.split(',').includes(next.frequency)) throw badRequest(`${product.name} does not allow ${next.frequency.toLowerCase()} repayments`);
  }
  if (newDate > today()) throw badRequest('The disbursement date cannot be in the future');
  if (applicationDate > today()) throw badRequest('The application date cannot be in the future');
  if (newDate < applicationDate) {
    throw badRequest(changed.applicationDate
      ? 'The application date must be on or before the disbursement date'
      : `The loan was recorded as applied for on ${applicationDate}, after ${newDate}. If it was booked late, correct the application date as well.`);
  }
  const repayments = await Repayment.findAll({ where: { loanId: loan.id, reversed: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']], transaction });
  const firstPaid = repayments.find((r) => !r.isRecovery)?.paymentDate;
  if (firstPaid && firstPaid < newDate) throw badRequest(`A payment was received on ${firstPaid}, before ${newDate}: the loan must have been paid out by then`);
  const books = await bookSettings(transaction);
  for (const d of new Set([oldDate, newDate])) {
    if (changed.disbursementDate && books.booksClosedThrough && d <= books.booksClosedThrough) throw conflict(`The books are closed through ${books.booksClosedThrough}; re-open that period to move a loan paid out on ${d}`, 'PERIOD_CLOSED');
  }

  // 1. Old and new schedules (the old one only for its amounts).
  const calendar = await loadCalendar(transaction);
  const plain = loan.get({ plain: true });
  const oldSchedule = buildSchedule(engineTerms(loan, { disbursementDate: oldDate, firstRepaymentDate: loan.requestedFirstRepaymentDate && loan.requestedFirstRepaymentDate > oldDate ? loan.requestedFirstRepaymentDate : null }, calendar), calendar);
  const keepFirst = !changed.frequency && !changed.instalments && loan.requestedFirstRepaymentDate && loan.requestedFirstRepaymentDate > newDate ? loan.requestedFirstRepaymentDate : null;
  let schedule = buildSchedule(engineTerms({ ...plain, ...next, terms: { ...loan.terms, charges } }, { disbursementDate: newDate, firstRepaymentDate: firstRepaymentDate ?? keepFirst }, calendar), calendar);
  const oldRows = await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']], transaction });
  // Instalments edited one by one: the new ones as given; a recalculation keeps instalments edited earlier
  // (a change to the terms rebuilds them from the terms).
  const edited = input.schedule ?? (loan.terms?.scheduleEdited && !termChanged ? oldRows.map((r) => ({ dueDate: r.dueDate, principalDue: r.principalDue, interestDue: r.interestDue, chargesDue: r.chargesDue })) : null);
  if (edited) {
    schedule = customSchedule(edited, { schedule, principal: next.principal, disbursementDate: newDate, graceEndDate: loan.graceEndDate });
    next.instalments = schedule.rows.length;
  }
  const before = {
    principal: loan.principal, ratePct: Number(loan.ratePct), rateBasis: loan.rateBasis, interestMethod: loan.interestMethod, instalments: loan.instalments, frequency: loan.frequency, disbursementDate: oldDate, applicationDate: loan.applicationDate,
    interest: loan.totalInterest, charges: loan.totalCharges, net: loan.netDisbursement, repayable: loan.totalRepayable,
    firstDue: loan.firstRepaymentDate, maturity: loan.maturityDate, penalties: sum(oldRows.map((r) => r.penaltyDue)), daysLate: loan.daysPastDue, arrears: loan.arrearsAmount,
    chargeLines: oldSchedule.charges.lines.map((c) => ({ code: c.code, name: c.name, timing: c.timing, total: c.total })),
    dates: oldRows.map((r) => r.dueDate), instalment: oldRows[0] ? oldRows[0].principalDue + oldRows[0].interestDue + oldRows[0].chargesDue : 0,
  };

  // 2. New instalments; replay payments and penalties day by day.
  const allocated = repayments.filter((r) => !r.isRecovery);
  const oldSplits = allocated.map(repaymentSplit);
  // Principal repaid before the import (the instalments' principal paid, less what this app's repayments paid).
  const priorPrincipal = (list) => sum(list.map((r) => r.principalPaid)) - sum(allocated.map((r) => repaymentSplit(r).PRINCIPAL));
  const oldPriorPrincipal = priorPrincipal(oldRows);
  await RepaymentAllocation.destroy({ where: { repaymentId: allocated.length ? allocated.map((r) => r.id) : [0] }, transaction });
  // A loan brought over from the old system had no back-penalties for the time before the import, and the penalties
  // owed then were brought in as a figure: keep its penalties exactly as they are rather than working them out again.
  const migrated = loan.terms?.migration;
  const keptPenalties = migrated ? new Map(oldRows.map((r) => [r.instalmentNo, { due: r.penaltyDue, last: r.penaltyLastDate }])) : null;
  // Imported with "balance still owed": that balance stays, so what was repaid before the import follows the new total.
  let paidBeforeImport = migrated?.amountPaid ?? 0;
  if (migrated && input.migrationBasis === 'OWED') {
    paidBeforeImport = schedule.totals.repayable - (loan.totalRepayable - (migrated.amountPaid ?? 0));
    if (paidBeforeImport < 0) throw badRequest(`Keeping the balance owed at import (${ghs(loan.totalRepayable - (migrated.amountPaid ?? 0))}) would mean more is owed than the corrected loan's ${ghs(schedule.totals.repayable)}`);
  }
  if (setPaidBefore) paidBeforeImport = input.paidBeforeImport;
  if (migrated && paidBeforeImport !== (migrated.amountPaid ?? 0)) {
    const itemised = await itemisedTotal(loan.id, transaction);
    if (paidBeforeImport < itemised) throw badRequest(`The old system's payments listed for this loan add up to ${ghs(itemised)}, more than the ${ghs(paidBeforeImport)} it would show as repaid before the import. Reverse the wrong ones first, or keep what was repaid.`);
  }
  let rows;
  if (schedule.rows.length === oldRows.length) {
    rows = oldRows; // same number of instalments: keep the rows (and their ids)
    rows.forEach((r, i) => Object.assign(r, { dueDate: schedule.rows[i].dueDate, principalDue: schedule.rows[i].principalDue, interestDue: schedule.rows[i].interestDue, chargesDue: schedule.rows[i].chargesDue }));
  } else {
    await LoanSchedule.destroy({ where: { loanId: loan.id }, transaction });
    rows = await LoanSchedule.bulkCreate(schedule.rows.map((r) => ({ loanId: loan.id, instalmentNo: r.instalmentNo, dueDate: r.dueDate, principalDue: r.principalDue, interestDue: r.interestDue, chargesDue: r.chargesDue, status: 'PENDING' })), { transaction });
  }
  rows.forEach((r) => Object.assign(r, { penaltyDue: 0, penaltyLastDate: null, paidDate: null, ...Object.fromEntries(FIELDS.map((f) => [f, 0])) }));
  const rule = loan.terms?.penalty;
  const order = loan.terms.allocationOrder;
  const byNo = new Map(rows.map((r) => [r.instalmentNo, r]));
  if (keptPenalties) {
    let leftover = 0;
    for (const [no, p] of keptPenalties) {
      const row = byNo.get(no);
      if (row) Object.assign(row, { penaltyDue: p.due, penaltyLastDate: p.last });
      else leftover += p.due;
    }
    if (leftover) rows[0].penaltyDue += leftover; // fewer instalments now: their penalties stay on the first
  }
  if (paidBeforeImport > 0) {
    const base = allocatePayment(paidBeforeImport, rows.map((r) => ({ ...toEngine(r), penaltyDue: 0 })), order);
    if (base.unallocated > 0) throw badRequest(`${ghs(paidBeforeImport)} was already repaid before the loan was brought over, more than the corrected loan's ${ghs(schedule.totals.repayable)}`);
    for (const u of base.instalments) for (const f of FIELDS) if (f !== 'penaltyPaid') byNo.get(u.instalmentNo)[f] = u[f];
  }
  const pending = [...allocated];
  for (let d = newDate; d <= today(); d = addDays(d, 1)) {
    // Payments received that day, then that night's penalties (as the end-of-day run does).
    while (pending.length && pending[0].paymentDate <= d) {
      const r = pending.shift();
      const res = allocatePayment(r.amount, rows.map(toEngine), order);
      if (res.unallocated > 0) {
        throw badRequest(`With these figures the loan would already have been paid off: ${ghs(r.amount)} received on ${r.paymentDate} (receipt ${r.receiptNo}) is ${ghs(res.unallocated)} more than was left to pay. Reverse that payment or refund the customer first.`);
      }
      for (const u of res.instalments) {
        const row = byNo.get(u.instalmentNo);
        FIELDS.forEach((f) => (row[f] = u[f]));
        if (instalmentOutstanding(u) === 0 && !row.paidDate) row.paidDate = r.paymentDate;
      }
      await RepaymentAllocation.bulkCreate(res.allocations.map((a) => ({ repaymentId: r.id, scheduleId: byNo.get(a.instalmentNo).id, instalmentNo: a.instalmentNo, component: a.component, amount: a.amount })), { transaction });
      await r.update({ principalPaid: res.totals.PRINCIPAL, interestPaid: res.totals.INTEREST, chargesPaid: res.totals.CHARGES, penaltyPaid: res.totals.PENALTY }, { transaction });
    }
    if (!rule || rule.mode === 'NONE' || keptPenalties) continue;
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

  // 3. The books.
  const penalties = sum(rows.map((r) => r.penaltyDue));
  const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
  const why = (input.reason ?? '').slice(0, 120);
  const ref = { loanId: loan.id, txnDate: today(), reference: loan.loanNo, userId: req.user.id };
  const adjust = async (type, diff, label) => {
    if (diff > 0) await post(account, { ...ref, type, direction: 'DEBIT', amount: diff, narration: `${label} corrected (+${ghs(diff)}): ${why}` }, transaction);
    if (diff < 0) await post(account, { ...ref, type, direction: 'CREDIT', amount: -diff, narration: `${label} corrected (−${ghs(-diff)}): ${why}` }, transaction);
  };
  const dPrincipal = next.principal - loan.principal;
  const deducted = { old: feesOf(oldSchedule, 'UPFRONT_DEDUCTED'), now: feesOf(schedule, 'UPFRONT_DEDUCTED') };
  const paidFees = { old: feesOf(oldSchedule, 'UPFRONT_PAID'), now: feesOf(schedule, 'UPFRONT_PAID') };
  const dNet = schedule.netDisbursement - loan.netDisbursement;
  await adjust('DISBURSEMENT', dPrincipal, 'Principal');
  await adjust('INTEREST', schedule.totals.interest - loan.totalInterest, 'Interest');
  await adjust('CHARGE', schedule.totals.instalmentCharges - loan.totalCharges, 'Charges with instalments');
  const dFees = deducted.now + paidFees.now - (deducted.old + paidFees.old);
  if (dFees) {
    await adjust('FEE', dFees, 'Fees at payout');
    await post(account, { ...ref, type: 'FEE_PAYMENT', direction: dFees > 0 ? 'CREDIT' : 'DEBIT', amount: Math.abs(dFees), narration: `Fees at payout corrected: ${why}` }, transaction);
  }
  if (penalties !== before.penalties) await adjust('PENALTY', penalties - before.penalties, 'Penalties recalculated');
  const dPaidBefore = paidBeforeImport - (migrated?.amountPaid ?? 0);
  if (dPaidBefore) {
    await post(account, { ...ref, type: 'BALANCE_BROUGHT_FORWARD', direction: dPaidBefore > 0 ? 'CREDIT' : 'DEBIT', amount: Math.abs(dPaidBefore), narration: `Repaid before the import corrected (balance owed at import kept): ${why}` }, transaction);
  }

  // The customer's savings account, when the loan was paid into it.
  if (dNet && !migrated && loan.disbursementMethod === 'SAVINGS') {
    const savings = await AccountTransaction.findOne({ where: { loanId: loan.id, type: 'LOAN_DISBURSEMENT', accountId: { [Op.ne]: loan.accountId } }, transaction });
    if (savings) {
      const sav = await findForUpdate(Account, { id: savings.accountId }, { transaction });
      if (dNet < 0 && sav.balance < -dNet) throw badRequest(`The loan was paid into savings, which now holds ${ghs(sav.balance)}: not enough to take back ${ghs(-dNet)}. Collect it from the customer first.`);
      await post(sav, { ...ref, type: 'LOAN_DISBURSEMENT', direction: dNet > 0 ? 'CREDIT' : 'DEBIT', amount: Math.abs(dNet), narration: `Loan ${loan.loanNo} proceeds corrected: ${why}` }, transaction);
    }
  }
  // General ledger: portfolio against where the money came from.
  let correctionJournal = null;
  // A new rate or term splits what was repaid before the import differently between principal and interest, so the
  // principal brought over changes too, even when the loan's own principal doesn't.
  const dBroughtOver = migrated ? dPrincipal - (priorPrincipal(rows) - oldPriorPrincipal) : 0;
  if (dPrincipal || dBroughtOver || deducted.now !== deducted.old || paidFees.now !== paidFees.old) {
    const portfolio = await systemAccount('LOAN_PORTFOLIO', transaction);
    const lines = [];
    const side = (account2, amount, memo) => amount && lines.push(amount > 0 ? { account: account2, debit: amount, memo } : { account: account2, credit: -amount, memo });
    if (migrated) {
      // Brought over from the old system: the difference is in the opening balances, not in cash.
      if (books.booksOpenedDate) {
        side(portfolio, dBroughtOver, 'Principal brought over corrected');
        side(await systemAccount('OPENING_BALANCE', transaction), -dBroughtOver, 'Loan brought over: opening balance corrected');
      }
    } else {
      side(portfolio, dPrincipal, 'Principal corrected');
      side(await paymentAccount(loan.disbursementMethod ?? 'CASH', { branchId: loan.branchId, bankAccountId: loan.disbursementBankAccountId }, transaction), -dNet, 'Amount paid out corrected');
      const income = await systemAccount('CHARGES_INCOME', transaction);
      side(income, -(deducted.now - deducted.old), 'Fees deducted at payout corrected');
      if (paidFees.now !== paidFees.old) {
        side(await cashAccount(loan.branchId, transaction), paidFees.now - paidFees.old, 'Fees paid at payout corrected');
        side(income, -(paidFees.now - paidFees.old), 'Fees paid at payout corrected');
      }
    }
    if (lines.length) {
      correctionJournal = await postJournal({ date: today(), branchId: loan.branchId, sourceType: 'LOAN_CORRECTION', sourceId: loan.id, narration: `Loan ${loan.loanNo} corrected: ${why}`, lines, userId: req.user.id, approvedBy: req.user.id }, transaction);
    }
  }
  if (changed.disbursementDate) {
    await AccountTransaction.update({ txnDate: newDate }, { where: { loanId: loan.id, txnDate: oldDate, type: DISBURSEMENT_TYPES }, transaction });
    await AccountTransaction.update({ txnDate: newDate }, { where: { loanId: loan.id, txnDate: oldDate, type: 'LOAN_DISBURSEMENT', accountId: { [Op.ne]: loan.accountId } }, transaction });
    const journalDate = books.booksOpenedDate && newDate < books.booksOpenedDate ? books.booksOpenedDate : newDate;
    await Journal.update({ date: journalDate }, { where: { sourceType: 'DISBURSEMENT', sourceId: loan.id }, transaction });
  }
  const diff = { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
  allocated.forEach((r, i) => Object.entries(repaymentSplit(r)).forEach(([k, v]) => (diff[k] += v - oldSplits[i][k])));
  await postReallocation(loan, diff, { date: today(), userId: req.user.id }, transaction);

  // 4. Loan terms, dates and position.
  await loan.update({
    principal: next.principal,
    ratePct: next.ratePct,
    rateBasis: next.rateBasis,
    interestMethod: next.interestMethod,
    instalments: next.instalments,
    frequency: next.frequency,
    applicationDate,
    terms: nextTerms(loan.terms, { charges: changed.charges && charges, migration: dPaidBefore && { ...migrated, amountPaid: paidBeforeImport }, scheduleEdited: input.schedule ? { on: today(), by: req.user.id } : termChanged ? null : undefined }),
    disbursementDate: newDate,
    netDisbursement: schedule.netDisbursement,
    totalInterest: schedule.totals.interest,
    totalCharges: schedule.totals.instalmentCharges,
    upfrontCharges: schedule.totals.upfrontCharges,
    totalRepayable: schedule.totals.repayable,
    firstRepaymentDate: schedule.firstDueDate,
    maturityDate: schedule.maturityDate,
    graceEndDate: schedule.graceEndDate,
    ...(firstRepaymentDate && { requestedFirstRepaymentDate: firstRepaymentDate }),
  }, { transaction });
  await refreshLoan(loan, today(), transaction, rows);
  const after = {
    principal: loan.principal, ratePct: Number(loan.ratePct), rateBasis: loan.rateBasis, interestMethod: loan.interestMethod, instalments: loan.instalments, frequency: loan.frequency, disbursementDate: newDate,
    interest: loan.totalInterest, charges: loan.totalCharges, net: loan.netDisbursement, repayable: loan.totalRepayable,
    firstDue: loan.firstRepaymentDate, maturity: loan.maturityDate, penalties, daysLate: loan.daysPastDue, arrears: loan.arrearsAmount,
    chargeLines: schedule.charges.lines.map((c) => ({ code: c.code, name: c.name, timing: c.timing, total: c.total })),
    dates: rows.map((r) => r.dueDate), instalment: rows[0] ? rows[0].principalDue + rows[0].interestDue + rows[0].chargesDue : 0,
  };
  after.applicationDate = applicationDate;
  const changes = Object.fromEntries(Object.entries(changed).filter(([, v]) => v).map(([k]) => [k, k === 'firstRepaymentDate' ? { to: firstRepaymentDate } : k === 'charges' ? { from: oldCharges, to: charges } : k === 'paidBeforeImport' ? { from: migrated.amountPaid ?? 0, to: paidBeforeImport } : k === 'schedule' ? { from: before.dates.length, to: rows.length, instalments: rows.map((r) => [r.dueDate, r.principalDue, r.interestDue, r.chargesDue]) } : { from: before[k], to: after[k] }]));
  await audit(req, 'loan.correct', 'Loan', loan.id, { changes, recalculateOnly: !Object.keys(changes).length, migrationBasis: migrated ? input.migrationBasis ?? 'PAID' : undefined, paidBeforeImport: dPaidBefore ? { from: migrated.amountPaid, to: paidBeforeImport } : undefined, reason: input.reason, netPaidOutChange: dNet, penaltiesBefore: before.penalties, penaltiesAfter: penalties, journalId: correctionJournal?.id ?? null }, transaction);
  return {
    loanNo: loan.loanNo, from: oldDate, to: newDate, changed: Object.keys(changes), before, after,
    paidOutChange: migrated ? 0 : dNet, migrated: !!migrated, paidInto: loan.disbursementMethod, collateralHeld: loan.collateralHeld ?? 0,
    paidBeforeImport: migrated ? { before: migrated.amountPaid ?? 0, after: paidBeforeImport } : null,
  };
}
