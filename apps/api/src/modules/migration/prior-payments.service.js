/**
 * Payments made in the previous system on a loan brought over from it.
 *
 * A loan imported "in progress" carries one figure, the amount repaid before the import
 * (Loan.terms.migration.amountPaid). The old system's payment history can be imported on top, one row per
 * payment, so each shows with the loan's repayments under its own date. The itemised payments are a breakdown
 * of that figure, never added to it: what they don't cover shows as one "not itemised" line.
 *
 * Reversing one (a payment wrongly put on this customer in the old system) takes it out of the amount repaid
 * before the import, rebuilds the schedule as if it had never been made, and posts the difference to the loan
 * account and, once the books are open, to the ledger against Opening balance equity. No cash moves in this app.
 */
import { withTx } from '../../lib/tx.js';
import { allocatePayment, instalmentOutstanding, sum } from '@mc/shared';
import { conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { assertInScope } from '../../middleware/auth.js';
import { sequelize, Account, Loan, PriorPayment, Repayment, RepaymentAllocation, User } from '../../models/index.js';
import { post } from '../accounts/ledger.service.js';
import { refreshLoan, toEngine } from '../loans/loans.service.js';
import { FIELD, applyAllocations, loadSchedule } from '../repayments/repayments.service.js';
import { postJournal, systemAccount } from '../accounting/gl.service.js';
import { postReallocation, repaymentSplit } from '../accounting/postings.js';

const ghs = (minor) => `GH₵${(minor / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ZERO = { principalPaid: 0, interestPaid: 0, chargesPaid: 0, penaltyPaid: 0 };

/** The old system's payments never went to penalties (those were added at the import). */
const freshRows = (rows) => rows.map((r) => ({ ...toEngine(r), ...ZERO, penaltyDue: 0 }));

/** Principal / interest / charges of each amount, paid one after the other into a fresh schedule. */
export function splitInOrder(rows, amounts, order) {
  let inst = freshRows(rows);
  return amounts.map((a) => {
    if (a <= 0) return { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
    const res = allocatePayment(a, inst, order);
    inst = res.instalments;
    return res.totals;
  });
}

const byDate = (a, b) => (a.paymentDate === b.paymentDate ? a.id - b.id : a.paymentDate < b.paymentDate ? -1 : 1);

/** Sum of a loan's itemised (not reversed) previous-system payments. */
export async function itemisedTotal(loanId, transaction) {
  return (await PriorPayment.sum('amount', { where: { loanId, reversed: false }, transaction })) || 0;
}

/** For the loan's repayments tab: the itemised payments and what of the amount repaid before the import they don't cover. */
export async function listPriorPayments(loan) {
  const migration = loan.terms?.migration;
  if (!migration) return { migrated: false, rows: [], unitemised: null };
  const all = await PriorPayment.findAll({ where: { loanId: loan.id }, include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }], order: [['paymentDate', 'ASC'], ['id', 'ASC']] });
  const active = all.filter((p) => !p.reversed).sort(byDate);
  const amountPaid = migration.amountPaid ?? 0;
  const rest = Math.max(0, amountPaid - sum(active.map((p) => p.amount)));
  const schedule = await loadSchedule(loan.id);
  const order = loan.terms.allocationOrder;
  const splits = splitInOrder(schedule, [...active.map((p) => p.amount), rest], order);
  const splitOf = new Map(active.map((p, i) => [p.id, splits[i]]));
  const rows = all.map((p) => {
    const s = splitOf.get(p.id) ?? { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
    return { ...p.get({ plain: true }), principalPaid: s.PRINCIPAL, interestPaid: s.INTEREST, chargesPaid: s.CHARGES, penaltyPaid: 0 };
  });
  const r = splits[splits.length - 1];
  return {
    migrated: true,
    importedOn: migration.importedOn,
    amountPaid,
    rows,
    unitemised: rest > 0 ? { amount: rest, paymentDate: migration.importedOn, principalPaid: r.PRINCIPAL, interestPaid: r.INTEREST, chargesPaid: r.CHARGES, penaltyPaid: 0 } : null,
  };
}

/**
 * Take a wrongly recorded previous-system payment off the loan. The schedule is rebuilt from the smaller amount
 * repaid before the import, then this app's repayments are applied again in date order (as a repayment reversal does).
 */
export async function reversePriorPayment(req, loanId, priorId, { reason }, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    const p = await findForUpdate(PriorPayment, { id: priorId, loanId: loan.id }, { transaction });
    if (!p) throw notFound('Payment');
    if (p.reversed) throw conflict('This payment has already been reversed', 'ALREADY_REVERSED');
    if (!['ACTIVE', 'CLOSED'].includes(loan.status)) throw conflict(`Cannot reverse payments on a ${loan.status.toLowerCase().replace('_', ' ')} loan`, 'INVALID_STATUS');
    const migration = loan.terms?.migration;
    const before = migration?.amountPaid ?? 0;
    if (p.amount > before) throw conflict(`The loan shows only ${ghs(before)} repaid before the import`, 'NOT_ENOUGH');
    const after = before - p.amount;

    const rows = await loadSchedule(loan.id, transaction);
    const order = loan.terms.allocationOrder;
    const [oldSplit] = splitInOrder(rows, [before], order);
    const [newSplit] = splitInOrder(rows, [after], order);

    // Rebuild: reset, apply what was repaid before the import, then this app's repayments in payment order.
    for (const row of rows) {
      Object.values(FIELD).forEach((f) => (row[f] = 0));
      row.paidDate = null;
    }
    if (after > 0) {
      const base = allocatePayment(after, freshRows(rows), order);
      const byNo = new Map(base.instalments.map((x) => [x.instalmentNo, x]));
      for (const row of rows) {
        for (const f of Object.values(FIELD)) if (f !== 'penaltyPaid') row[f] = byNo.get(row.instalmentNo)[f];
        if (instalmentOutstanding(toEngine(row)) === 0) row.paidDate = migration.importedOn;
      }
    }
    for (const row of rows) await row.save({ transaction });
    const repayments = await Repayment.findAll({ where: { loanId: loan.id, reversed: false, isRecovery: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']], transaction });
    const oldSplits = repayments.map(repaymentSplit);
    await RepaymentAllocation.destroy({ where: { repaymentId: repayments.length ? repayments.map((r) => r.id) : [0] }, transaction });
    for (const r of repayments) {
      const result = allocatePayment(r.amount, rows.map(toEngine), order);
      await applyAllocations(r, rows, result, transaction);
    }
    const diff = { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
    repayments.forEach((r, i) => Object.entries(repaymentSplit(r)).forEach(([k, v]) => (diff[k] += v - oldSplits[i][k])));

    await p.update({ reversed: true, reversedAt: new Date(), reversedBy: req.user.id, reversalReason: reason }, { transaction });
    await loan.update({ terms: { ...loan.terms, migration: { ...migration, amountPaid: after } } }, { transaction });

    // The customer owes the amount again: the loan account, and the ledger (principal brought over is in the opening balances).
    const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
    const when = p.paymentDate.split('-').reverse().join('/');
    await post(account, { loanId: loan.id, type: 'BALANCE_BROUGHT_FORWARD', direction: 'DEBIT', amount: p.amount, txnDate: today(), reference: p.reference ?? loan.externalRef, narration: `Previous-system payment of ${when} reversed: ${reason}`, userId: req.user.id }, transaction);
    const dPrincipal = oldSplit.PRINCIPAL - newSplit.PRINCIPAL;
    let journal = null;
    if (dPrincipal > 0) {
      journal = await postJournal({
        date: today(), branchId: loan.branchId, sourceType: 'LOAN_CORRECTION', sourceId: loan.id,
        narration: `Loan ${loan.loanNo}: previous-system payment of ${when} reversed: ${reason}`,
        lines: [{ account: await systemAccount('LOAN_PORTFOLIO', transaction), debit: dPrincipal, memo: 'Principal owed again' }, { account: await systemAccount('OPENING_BALANCE', transaction), credit: dPrincipal, memo: 'Loan brought over: opening balance corrected' }],
        userId: req.user.id, approvedBy: req.user.id,
      }, transaction);
    }
    await postReallocation(loan, diff, { date: today(), userId: req.user.id }, transaction);
    await refreshLoan(loan, today(), transaction, rows);
    await audit(req, 'loan.prior_payment_reverse', 'Loan', loan.id, { paymentDate: p.paymentDate, amount: p.amount, reference: p.reference, reason, paidBeforeImport: { from: before, to: after }, principalOwedAgain: dPrincipal, journalId: journal?.id ?? null }, transaction);
    return p;
  });
}
