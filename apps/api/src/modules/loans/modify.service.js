/**
 * Changing a loan after disbursement: waivers, early settlement, restructuring, top-ups and recoveries.
 *
 *   Waiver            Part of the penalties, interest or charges still owed is forgiven (requested by staff,
 *                     approved by a manager). Penalties are taken off the oldest instalments, interest and
 *                     charges off the latest. No ledger entry: loan income is only booked when collected.
 *   Early settlement  The customer pays everything now; interest and charges not yet due are rebated by the
 *                     policy % (an automatic, recorded waiver), then the payment closes the loan.
 *   Restructure       The principal still owed becomes a new loan on new terms; arrears of interest, charges
 *                     and penalties are carried into it as a charge spread over the new instalments. The old
 *                     loan is marked RESTRUCTURED. Cash collateral moves to the new loan.
 *   Top-up            A new loan whose disbursement first settles the old loan (early settlement), the
 *                     customer receiving the difference.
 *   Recovery          Money collected on a written-off loan: income (recoveries), the schedule is not reopened.
 */
import { withTx } from '../../lib/tx.js';
import { instalmentOutstanding, percentOf } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertBackdateAllowed, assertInScope } from '../../middleware/auth.js';
import { sequelize, Account, Customer, Loan, LoanSchedule, Repayment, Waiver } from '../../models/index.js';
import { post } from '../accounts/ledger.service.js';
import { openAccount } from '../accounts/accounts.service.js';
import { loadCalendar } from '../calendar/calendar.service.js';
import { paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { assertRestructureAllowed, opsSettings } from '../ops/settings.js';
import { engineTerms, refreshLoan, toEngine } from './loans.service.js';
import { buildSchedule } from '@mc/shared';

const COMPONENT = { PENALTY: ['penaltyDue', 'penaltyPaid'], INTEREST: ['interestDue', 'interestPaid'], CHARGES: ['chargesDue', 'chargesPaid'] };
const unpaid = (row, kind) => row[COMPONENT[kind][0]] - row[COMPONENT[kind][1]];
const ghs = (m) => (m / 100).toFixed(2);

async function lockActive(req, id, transaction) {
  const loan = await findForUpdate(Loan, { id }, { transaction });
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  if (loan.status !== 'ACTIVE') throw conflict(`This loan is ${loan.status.toLowerCase().replace('_', ' ')}`, 'INVALID_STATUS');
  return loan;
}
const scheduleOf = (loanId, transaction) => LoanSchedule.findAll({ where: { loanId }, order: [['instalmentNo', 'ASC']], transaction });

/** Take `amount` of a component off the schedule; returns [{ instalmentNo, amount }]. */
async function reduceDues(rows, kind, amount, transaction, { newestFirst }) {
  const order = newestFirst ? [...rows].reverse() : rows;
  let left = amount;
  const taken = [];
  for (const row of order) {
    if (left <= 0) break;
    const take = Math.min(left, unpaid(row, kind));
    if (take <= 0) continue;
    row[COMPONENT[kind][0]] -= take;
    left -= take;
    taken.push({ instalmentNo: row.instalmentNo, amount: take });
    await row.save({ transaction });
  }
  if (left > 0) throw badRequest(`Only ${ghs(amount - left)} of ${kind.toLowerCase()} is outstanding`);
  return taken;
}

/** Apply an approved waiver to the schedule and the customer's loan account. */
async function applyWaiver(loan, waiver, parts, userId, transaction) {
  const rows = await scheduleOf(loan.id, transaction);
  const details = [];
  for (const [kind, amount] of Object.entries(parts)) {
    if (amount > 0) details.push({ kind, lines: await reduceDues(rows, kind, amount, transaction, { newestFirst: kind !== 'PENALTY' }) });
  }
  const total = Object.values(parts).reduce((a, v) => a + v, 0);
  const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
  await post(account, { loanId: loan.id, type: 'WAIVER', direction: 'CREDIT', amount: total, txnDate: today(), userId, reference: `W${waiver.id}`, narration: `${waiver.kind === 'EARLY_SETTLEMENT' ? 'Early settlement rebate' : `Waiver of ${waiver.kind.toLowerCase()}`}: ${waiver.reason}` }, transaction);
  const interest = (parts.INTEREST ?? 0) + (parts.CHARGES ?? 0);
  if (interest) await loan.update({ totalRepayable: loan.totalRepayable - interest }, { transaction });
  await waiver.update({ details }, { transaction });
  await refreshLoan(loan, today(), transaction, rows);
}

export async function requestWaiver(req, loanId, { kind, amount, reason }) {
  return sequelize.transaction(async (transaction) => {
    const loan = await lockActive(req, loanId, transaction);
    const rows = await scheduleOf(loan.id, transaction);
    const owed = rows.reduce((a, r) => a + unpaid(r, kind), 0);
    if (amount > owed) throw badRequest(`Only ${ghs(owed)} of ${kind.toLowerCase()} is outstanding`);
    if (await Waiver.findOne({ where: { loanId: loan.id, status: 'PENDING' }, transaction })) throw conflict('A waiver for this loan is already waiting for approval', 'WAIVER_PENDING');
    const w = await Waiver.create({ loanId: loan.id, kind, amount, reason, status: 'PENDING', requestedBy: req.user.id }, { transaction });
    await audit(req, 'waiver.request', 'Loan', loan.id, { kind, amount, reason }, transaction);
    return w;
  });
}

export async function decideWaiver(req, id, { approve, notes }) {
  return sequelize.transaction(async (transaction) => {
    const w = await findForUpdate(Waiver, { id }, { transaction });
    if (!w) throw notFound('Waiver');
    if (w.status !== 'PENDING') throw conflict(`This waiver is ${w.status.toLowerCase()}`, 'INVALID_STATUS');
    if (w.requestedBy === req.user.id) throw forbidden('A waiver must be approved by someone other than the person who asked for it');
    const loan = await lockActive(req, w.loanId, transaction);
    if (approve) {
      await w.update({ status: 'APPROVED', approvedBy: req.user.id, approvedAt: new Date() }, { transaction });
      await applyWaiver(loan, w, { [w.kind]: w.amount }, req.user.id, transaction);
    } else await w.update({ status: 'REJECTED', approvedBy: req.user.id, approvedAt: new Date(), reason: notes ? `${w.reason} — rejected: ${notes}` : w.reason }, { transaction });
    await audit(req, approve ? 'waiver.approve' : 'waiver.reject', 'Loan', loan.id, { waiverId: w.id, amount: w.amount }, transaction);
    return w;
  });
}

/** What it takes to close the loan on `date`: everything owed, less the rebate on interest/charges not yet due. */
export async function settlementQuote(loan, date, transaction) {
  const { settlement } = await opsSettings(transaction);
  const rows = await scheduleOf(loan.id, transaction);
  const q = { principal: 0, interestDue: 0, chargesDue: 0, penalty: 0, futureInterest: 0, futureCharges: 0 };
  for (const r of rows) {
    q.principal += r.principalDue - r.principalPaid;
    q.penalty += unpaid(r, 'PENALTY');
    if (r.dueDate <= date) {
      q.interestDue += unpaid(r, 'INTEREST');
      q.chargesDue += unpaid(r, 'CHARGES');
    } else {
      q.futureInterest += unpaid(r, 'INTEREST');
      q.futureCharges += unpaid(r, 'CHARGES');
    }
  }
  const rebateInterest = percentOf(q.futureInterest, String(settlement.rebatePct));
  const rebateCharges = percentOf(q.futureCharges, String(settlement.rebatePct));
  const owed = rows.reduce((a, r) => a + instalmentOutstanding(toEngine(r)), 0);
  return { ...q, rebatePct: settlement.rebatePct, rebateInterest, rebateCharges, rebate: rebateInterest + rebateCharges, owed, total: owed - rebateInterest - rebateCharges, date };
}

/** Rebate (as a recorded waiver) so that what is left equals the quote; the caller then takes the payment. */
async function applySettlementRebate(req, loan, quote, transaction, why) {
  if (!quote.rebate) return null;
  const w = await Waiver.create(
    { loanId: loan.id, kind: 'EARLY_SETTLEMENT', amount: quote.rebate, reason: why, status: 'APPROVED', requestedBy: req.user.id, approvedBy: req.user.id, approvedAt: new Date() },
    { transaction },
  );
  await applyWaiver(loan, w, { INTEREST: quote.rebateInterest, CHARGES: quote.rebateCharges }, req.user.id, transaction);
  return w;
}

export async function settleEarly(req, loanId, { method, date, reference }, { postRepayment }) {
  return sequelize.transaction(async (transaction) => {
    const loan = await lockActive(req, loanId, transaction);
    const d = date ?? today();
    assertBackdateAllowed(req.user, d, today(), 'A settlement dated');
    const quote = await settlementQuote(loan, d, transaction);
    await applySettlementRebate(req, loan, quote, transaction, `Early settlement (${quote.rebatePct}% rebate on interest not yet due)`);
    const repayment = await postRepayment(req, loan.id, { amount: quote.total, method, paymentDate: d, reference: reference ?? null, notes: 'Early settlement' }, { transaction });
    await audit(req, 'loan.settle_early', 'Loan', loan.id, { total: quote.total, rebate: quote.rebate }, transaction);
    return { repayment, quote };
  });
}

/** Restructure: the principal still owed (plus arrears carried) becomes a new loan on new terms. */
export async function restructure(req, loanId, { instalments, frequency, firstRepaymentDate, ratePct, reason }, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const old = await lockActive(req, loanId, transaction);
    if (old.groupLoanId) throw badRequest('Group members\' loans are restructured with the group');
    await refreshLoan(old, today(), transaction);
    const rows = await scheduleOf(old.id, transaction);
    const asOf = today();
    const principal = rows.reduce((a, r) => a + r.principalDue - r.principalPaid, 0);
    const carried = rows.filter((r) => r.dueDate <= asOf).reduce((a, r) => a + unpaid(r, 'INTEREST') + unpaid(r, 'CHARGES'), 0) + rows.reduce((a, r) => a + unpaid(r, 'PENALTY'), 0);
    if (principal <= 0) throw badRequest('No principal is left to restructure');
    await assertRestructureAllowed(req.user, principal, transaction); // large restructures: head office
    const calendar = await loadCalendar(transaction);
    const terms = { ...old.terms, charges: [...(old.terms.charges ?? []).filter((c) => c.timing !== 'UPFRONT_DEDUCTED' && c.timing !== 'UPFRONT_PAID'), ...(carried ? [{ code: 'CARRY', name: `Arrears carried from ${old.loanNo}`, calcType: 'FIXED', amount: carried, ratePct: null, timing: 'CAPITALISED' }] : [])], restructure: { fromLoanNo: old.loanNo, carried, reason } };
    const draft = { principal, ratePct: ratePct ?? String(old.ratePct), rateBasis: old.rateBasis, interestMethod: old.interestMethod, frequency, instalments, graceDays: 0, graceUnit: 'DAYS', terms };
    const schedule = buildSchedule(engineTerms(draft, { disbursementDate: asOf, firstRepaymentDate }, calendar), calendar);
    const customer = await Customer.findByPk(old.customerId, { transaction });
    const account = await openAccount({ customer, type: 'LOAN', userId: req.user.id, openedDate: asOf }, transaction);
    const loanNo = await nextNumber('loan', { prefix: 'LN', width: 7, transaction });
    const loan = await Loan.create(
      {
        ...draft, loanNo, customerId: old.customerId, productId: old.productId, branchId: old.branchId, officerId: old.officerId, guarantorId: old.guarantorId, accountId: account.id,
        purpose: `Restructure of ${old.loanNo}`, sector: old.sector, applicationDate: asOf, status: 'ACTIVE', approvedAt: new Date(), approvedBy: req.user.id, approvalNotes: reason,
        disbursementDate: asOf, disbursedBy: req.user.id, disbursementMethod: 'RESTRUCTURE', netDisbursement: 0, graceEndDate: schedule.graceEndDate, firstRepaymentDate: schedule.firstDueDate, maturityDate: schedule.maturityDate,
        totalInterest: schedule.totals.interest, totalCharges: schedule.totals.instalmentCharges, upfrontCharges: 0, totalRepayable: schedule.totals.repayable, createdBy: req.user.id, restructuredFromId: old.id,
        // The cash collateral stays locked, now against the new loan.
        collateralAmount: old.collateralHeld, collateralHeld: old.collateralHeld, upfrontPaidDate: old.collateralHeld ? asOf : null, upfrontMethod: old.collateralHeld ? 'MIGRATED' : null,
      },
      { transaction },
    );
    await LoanSchedule.bulkCreate(schedule.rows.map((r) => ({ loanId: loan.id, instalmentNo: r.instalmentNo, dueDate: r.dueDate, principalDue: r.principalDue, interestDue: r.interestDue, chargesDue: r.chargesDue, status: 'PENDING' })), { transaction });
    const base = { loanId: loan.id, txnDate: asOf, userId: req.user.id, reference: old.loanNo };
    await post(account, { ...base, type: 'RESTRUCTURE', direction: 'DEBIT', amount: principal, narration: `Principal brought from ${old.loanNo}` }, transaction);
    if (schedule.totals.interest) await post(account, { ...base, type: 'INTEREST', direction: 'DEBIT', amount: schedule.totals.interest, narration: old.interestMethod === 'FLAT' ? 'Flat interest for the new term' : 'Interest for the new term (reducing balance)' }, transaction);
    if (schedule.totals.instalmentCharges) await post(account, { ...base, type: 'CHARGE', direction: 'DEBIT', amount: schedule.totals.instalmentCharges, narration: carried ? 'Charges, including arrears carried' : 'Charges payable with instalments' }, transaction);
    await refreshLoan(loan, asOf, transaction);

    const oldAccount = await findForUpdate(Account, { id: old.accountId }, { transaction });
    const oldOwed = rows.reduce((a, r) => a + instalmentOutstanding(toEngine(r)), 0);
    if (oldOwed) await post(oldAccount, { loanId: old.id, type: 'RESTRUCTURE', direction: 'CREDIT', amount: oldOwed, txnDate: asOf, userId: req.user.id, reference: loanNo, narration: `Restructured into ${loanNo}: ${reason}` }, transaction);
    await old.update({ status: 'RESTRUCTURED', closedDate: asOf, collateralHeld: 0, principalOutstanding: 0, interestOutstanding: 0, chargesOutstanding: 0, penaltyOutstanding: 0, totalOutstanding: 0, arrearsAmount: 0, daysPastDue: 0, isDefaulted: false, nextDueDate: null }, { transaction });
    await audit(req, 'loan.restructure', 'Loan', old.id, { newLoan: loanNo, principal, carried, reason }, transaction);
    return loan;
  });
}

/** Money collected after a write-off. */
export async function recordRecovery(req, loanId, { amount, method, date, reference }) {
  return sequelize.transaction(async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    if (loan.status !== 'WRITTEN_OFF') throw conflict('Recoveries are recorded on written-off loans', 'INVALID_STATUS');
    const left = loan.writeOffAmount - loan.recoveredAmount;
    if (amount > left) throw badRequest(`Only ${ghs(left)} was written off and not yet recovered`);
    const d = date ?? today();
    assertBackdateAllowed(req.user, d, today(), 'A recovery dated');
    const receiptNo = await nextNumber('receipt', { prefix: 'RC', width: 8, transaction });
    const r = await Repayment.create({ receiptNo, loanId: loan.id, amount, paymentDate: d, method, reference: reference ?? null, notes: 'Recovery after write-off', receivedBy: req.user.id, isRecovery: true }, { transaction });
    const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
    await post(account, { loanId: loan.id, repaymentId: r.id, type: 'RECOVERY', direction: 'DEBIT', amount, txnDate: d, userId: req.user.id, reference: receiptNo, narration: 'Written-off balance recovered (income)' }, transaction);
    await post(account, { loanId: loan.id, repaymentId: r.id, type: 'RECOVERY', direction: 'CREDIT', amount, txnDate: d, userId: req.user.id, reference: receiptNo, narration: `Recovery received (${method.replace('_', ' ').toLowerCase()})` }, transaction);
    await loan.update({ recoveredAmount: loan.recoveredAmount + amount, lastRepaymentDate: d }, { transaction });
    await postJournal({ date: d, branchId: loan.branchId, sourceType: 'RECOVERY', sourceId: r.id, narration: `Recovery on written-off ${loan.loanNo} (${receiptNo})`, reference: receiptNo, lines: [{ account: await paymentAccount(method, { branchId: loan.branchId }, transaction), debit: amount }, { account: await systemAccount('RECOVERIES', transaction), credit: amount }], userId: req.user.id }, transaction);
    await audit(req, 'loan.recovery', 'Loan', loan.id, { receiptNo, amount }, transaction);
    return r;
  });
}

/** During a top-up disbursement: settle the old loan out of the new one. Returns the amount used. */
export async function settleForTopUp(req, oldLoanId, date, transaction, { postRepayment }) {
  const old = await lockActive(req, oldLoanId, transaction);
  const quote = await settlementQuote(old, date, transaction);
  await applySettlementRebate(req, old, quote, transaction, `Settled by top-up (${quote.rebatePct}% rebate on interest not yet due)`);
  await postRepayment(req, old.id, { amount: quote.total, method: 'TOP_UP', paymentDate: date, notes: 'Settled from a top-up loan' }, { transaction });
  return quote.total;
}

