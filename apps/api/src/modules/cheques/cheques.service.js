import { displayDate, toIso } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { assertInScope } from '../../middleware/auth.js';
import { sequelize, CompanyBankAccount, Customer, DisbursementCheque, Loan } from '../../models/index.js';
import { postChequeCancelled, postChequeReplacement } from '../accounting/postings.js';

/**
 * Cheque lifecycle: ISSUED -> CLEARED (paid by the bank) or ISSUED -> CANCELLED (voided; a replacement
 * may be issued for the same loan). Cheques never move money on the loan account — the loan was
 * disbursed when the first cheque was written — so status changes do not touch the ledger.
 */

export async function resolveBankAccount(id, transaction, loan) {
  if (!id) throw badRequest('Select the company bank account the funds are paid from');
  const account = await CompanyBankAccount.findByPk(id, { transaction });
  if (!account || !account.active) throw badRequest('Bank account not found or inactive');
  // Accounts reserved for one branch may only pay that branch's loans (enforced here, not just in the UI).
  if (loan && account.branchId && account.branchId !== loan.branchId) throw forbidden('This bank account is reserved for another branch');
  return account;
}

/** Write a cheque for a loan. Cheque numbers are unique per bank account, including cancelled ones. */
export async function issueCheque({ loan, bankAccount, cheque, amount, userId, replacesChequeId = null, minDate }, transaction) {
  const number = String(cheque?.number ?? '').trim();
  if (!number) throw badRequest('Cheque number is required');
  const dup = await DisbursementCheque.findOne({ where: { bankAccountId: bankAccount.id, chequeNumber: number }, transaction });
  if (dup) throw conflict(`Cheque ${number} has already been issued from this account`, 'DUPLICATE_CHEQUE');
  const chequeDate = toIso(cheque.date ?? today());
  if (minDate && chequeDate < minDate) throw badRequest('Cheque date cannot be before the application date');
  let payeeName = cheque.payeeName;
  if (!payeeName) {
    const c = await Customer.findByPk(loan.customerId, { transaction });
    payeeName = [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ');
  }
  return DisbursementCheque.create(
    { loanId: loan.id, bankAccountId: bankAccount.id, chequeNumber: number, chequeDate, payeeName, amount, issuedBy: userId, status: 'ISSUED', replacesChequeId },
    { transaction },
  );
}

async function lockCheque(req, id, transaction) {
  const cheque = await findForUpdate(DisbursementCheque, { id }, { transaction });
  if (!cheque) throw notFound('Cheque');
  const loan = await Loan.findByPk(cheque.loanId, { transaction });
  assertInScope(req.user, loan);
  return { cheque, loan };
}

export async function clearCheques(req, ids, { clearedDate }) {
  const date = toIso(clearedDate ?? today());
  if (date > today()) throw badRequest('Cleared date cannot be in the future');
  return sequelize.transaction(async (transaction) => {
    const done = [];
    for (const id of ids) {
      const { cheque } = await lockCheque(req, id, transaction);
      if (cheque.status !== 'ISSUED') throw conflict(`Cheque ${cheque.chequeNumber} is ${cheque.status.toLowerCase()}, not issued`, 'INVALID_STATUS');
      if (date < cheque.chequeDate) throw badRequest(`Cheque ${cheque.chequeNumber} cannot clear before its date (${displayDate(cheque.chequeDate)})`);
      await cheque.update({ status: 'CLEARED', clearedDate: date, statusBy: req.user.id, statusAt: new Date() }, { transaction });
      await audit(req, 'cheque.clear', 'Loan', cheque.loanId, { chequeId: cheque.id, chequeNumber: cheque.chequeNumber, clearedDate: date }, transaction);
      done.push(cheque);
    }
    return done;
  });
}

/** Cancel an issued cheque; optionally issue its replacement in the same step. */
export async function cancelCheque(req, id, { reason, cancelledDate, replacement }) {
  return sequelize.transaction(async (transaction) => {
    const { cheque, loan } = await lockCheque(req, id, transaction);
    if (cheque.status !== 'ISSUED') throw conflict(`Only issued cheques can be cancelled (this one is ${cheque.status.toLowerCase()})`, 'INVALID_STATUS');
    const date = toIso(cancelledDate ?? today());
    if (date > today()) throw badRequest('Cancellation date cannot be in the future');
    await cheque.update({ status: 'CANCELLED', cancelledDate: date, cancelReason: reason, statusBy: req.user.id, statusAt: new Date() }, { transaction });
    await postChequeCancelled(loan, cheque, { date, userId: req.user.id }, transaction);
    await audit(req, 'cheque.cancel', 'Loan', loan.id, { chequeId: cheque.id, chequeNumber: cheque.chequeNumber, reason }, transaction);
    let next = null;
    if (replacement) next = await replace(req, loan, cheque, replacement, transaction);
    return { cancelled: cheque, replacement: next };
  });
}

/** Issue a replacement for a loan whose cheque was cancelled earlier. */
export async function reissueCheque(req, loanId, input) {
  return sequelize.transaction(async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    if (loan.disbursementMethod !== 'CHEQUE') throw badRequest('This loan was not disbursed by cheque');
    const cheques = await DisbursementCheque.findAll({ where: { loanId }, order: [['id', 'DESC']], transaction });
    // A cancelled cheque still needs replacing until another cheque names it as the one it replaces.
    const replaced = new Set(cheques.map((c) => c.replacesChequeId).filter(Boolean));
    const open = cheques.filter((c) => c.status === 'CANCELLED' && !replaced.has(c.id));
    if (!open.length) throw conflict('Every cancelled cheque on this loan has been replaced; cancel a cheque first', 'LIVE_CHEQUE');
    const old = input.replacesChequeId ? open.find((c) => c.id === input.replacesChequeId) : open[0];
    if (!old) throw badRequest('That cheque is not a cancelled cheque of this loan waiting to be replaced');
    return replace(req, loan, old, input, transaction);
  });
}

async function replace(req, loan, old, input, transaction) {
  const bankAccount = await resolveBankAccount(input.bankAccountId ?? old.bankAccountId, transaction, loan);
  const next = await issueCheque(
    { loan, bankAccount, cheque: input, amount: old.amount, userId: req.user.id, replacesChequeId: old.id, minDate: loan.applicationDate },
    transaction,
  );
  // The loan's reference lists the cheques that now pay it.
  const live = await DisbursementCheque.findAll({ where: { loanId: loan.id }, order: [['id', 'ASC']], transaction });
  const numbers = live.filter((c) => c.status !== 'CANCELLED').map((c) => c.chequeNumber);
  await loan.update({ disbursementReference: numbers.join(', ').slice(0, 100), disbursementBankAccountId: bankAccount.id }, { transaction });
  await postChequeReplacement(loan, next, { date: next.chequeDate, userId: req.user.id }, transaction);
  await audit(req, 'cheque.reissue', 'Loan', loan.id, { chequeId: next.id, chequeNumber: next.chequeNumber, replaces: old.chequeNumber }, transaction);
  return next;
}
