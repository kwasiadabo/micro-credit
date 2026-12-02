/**
 * Entries the accountant makes (part 1b): payment and receipt vouchers, transfers between cash and bank
 * accounts, manual journals; approval (preparer ≠ approver), rejection and reversal.
 *
 *   Payment voucher   Dr expense / other accounts        Cr cash, bank or mobile money
 *   Receipt voucher   Dr cash, bank or mobile money      Cr income / capital / borrowings ...
 *   Transfer          Dr receiving cash/bank account     Cr paying cash/bank account
 *   Manual journal    any balanced lines (never the control accounts kept by the loan and savings records)
 *
 * Vouchers and transfers up to Settings.voucherApprovalLimit are posted at once; larger ones, and every
 * manual journal, wait for approval by someone else. A branch manager may approve their own branch's
 * vouchers and transfers; manual journals need the accountant or an administrator.
 */
import { COMPANY_WIDE_ROLES } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, GlAccount, Journal, JournalLine } from '../../models/index.js';
import { bookSettings, postJournal, reverseJournal, systemAccount } from './gl.service.js';

/** Kept by the loan and savings records: changing them by hand would break the control check. */
export const CONTROL_KEYS = ['LOAN_PORTFOLIO', 'SAVINGS', 'COLLATERAL_HELD', 'DISBURSEMENT_PAYABLE', 'ACCOUNTS_PAYABLE'];
export const ENTERED_TYPES = ['PAYMENT', 'RECEIPT', 'TRANSFER', 'JOURNAL'];

async function loadAccounts(ids, transaction) {
  const accounts = new Map((await GlAccount.findAll({ where: { id: [...new Set(ids)] }, transaction })).map((a) => [a.id, a]));
  for (const id of ids) {
    const a = accounts.get(id);
    if (!a) throw badRequest('Unknown ledger account');
    if (!a.active) throw badRequest(`${a.code} ${a.name} is inactive`);
    if (CONTROL_KEYS.includes(a.systemKey)) throw badRequest(`${a.name} is kept by the loan and savings records and can't be posted to by hand`);
  }
  return accounts;
}

const fmt = (m) => (m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 });

function checkDate(date) {
  if (date > today()) throw badRequest('The date cannot be in the future');
}

/** Payment or receipt voucher. `lines`: [{ accountId, amount, memo }] on the other side of the cash account. */
export async function createVoucher(req, input) {
  return sequelize.transaction(async (transaction) => {
    const date = input.date ?? today();
    checkDate(date);
    const accounts = await loadAccounts([input.cashAccountId, ...input.lines.map((l) => l.accountId)], transaction);
    const cash = accounts.get(input.cashAccountId);
    if (!cash.isCash) throw badRequest('Choose a cash, bank or mobile money account to pay from / receive into');
    for (const l of input.lines) if (accounts.get(l.accountId).isCash) throw badRequest('Use a transfer to move money between cash and bank accounts');
    const total = input.lines.reduce((a, l) => a + l.amount, 0);
    if (total <= 0) throw badRequest('Enter the amounts');
    // A branch's cash pays that branch's bills; a company bank account can pay any branch's.
    const branchId = cash.branchId ?? input.branchId ?? req.user.branchId ?? null;
    const payment = input.type === 'PAYMENT';
    const lines = [
      ...input.lines.map((l) => ({ accountId: l.accountId, [payment ? 'debit' : 'credit']: l.amount, memo: l.memo })),
      { account: cash, [payment ? 'credit' : 'debit']: total },
    ];
    const settings = await bookSettings(transaction);
    const needsApproval = total > settings.voucherApprovalLimit;
    const journal = await postJournal(
      {
        date, branchId, sourceType: input.type, narration: input.narration, lines, userId: req.user.id,
        status: needsApproval ? 'PENDING' : 'POSTED', payee: input.payee ?? null, paymentMethod: input.paymentMethod ?? null, reference: input.reference ?? null,
      },
      transaction,
    );
    await audit(req, `voucher.${input.type.toLowerCase()}`, 'Journal', journal.id, { total, status: journal.status }, transaction);
    return journal;
  });
}

export async function createTransfer(req, input) {
  return sequelize.transaction(async (transaction) => {
    const date = input.date ?? today();
    checkDate(date);
    if (input.fromAccountId === input.toAccountId) throw badRequest('Choose two different accounts');
    const accounts = await loadAccounts([input.fromAccountId, input.toAccountId], transaction);
    const from = accounts.get(input.fromAccountId);
    const to = accounts.get(input.toAccountId);
    if (!from.isCash || !to.isCash) throw badRequest('Transfers are between cash, bank and mobile money accounts');
    // Between branches the money passes through the inter-branch account, so each branch's books balance.
    const settings = await bookSettings(transaction);
    const fromBranch = from.branchId ?? to.branchId ?? null;
    const toBranch = to.branchId ?? from.branchId ?? null;
    const lines = [{ account: to, debit: input.amount, branchId: toBranch }, { account: from, credit: input.amount, branchId: fromBranch }];
    if (fromBranch !== toBranch) {
      const ib = await systemAccount('INTER_BRANCH', transaction);
      lines.push({ account: ib, credit: input.amount, branchId: toBranch }, { account: ib, debit: input.amount, branchId: fromBranch });
    }
    const journal = await postJournal(
      {
        date, branchId: fromBranch, sourceType: 'TRANSFER', narration: input.narration || `Transfer ${from.name} → ${to.name}`,
        lines,
        userId: req.user.id, status: input.amount > settings.voucherApprovalLimit ? 'PENDING' : 'POSTED', reference: input.reference ?? null,
      },
      transaction,
    );
    await audit(req, 'voucher.transfer', 'Journal', journal.id, { amount: input.amount, status: journal.status }, transaction);
    return journal;
  });
}

/** Manual journal: balanced lines; always waits for approval. */
export async function createManualJournal(req, input) {
  return sequelize.transaction(async (transaction) => {
    const date = input.date ?? today();
    checkDate(date);
    await loadAccounts(input.lines.map((l) => l.accountId), transaction);
    for (const l of input.lines) if ((l.debit ?? 0) > 0 && (l.credit ?? 0) > 0) throw badRequest('A line is either a debit or a credit');
    const dr = input.lines.reduce((a, l) => a + (l.debit ?? 0), 0);
    const cr = input.lines.reduce((a, l) => a + (l.credit ?? 0), 0);
    if (dr !== cr) throw badRequest(`Debits (${fmt(dr)}) and credits (${fmt(cr)}) must be equal`);
    if (dr === 0) throw badRequest('Enter the amounts');
    const journal = await postJournal(
      { date, branchId: input.branchId ?? null, sourceType: 'JOURNAL', narration: input.narration, lines: input.lines.map((l) => ({ ...l, branchId: l.branchId ?? input.branchId ?? null })), userId: req.user.id, status: 'PENDING', reference: input.reference ?? null },
      transaction,
    );
    await audit(req, 'journal.create', 'Journal', journal.id, { total: dr }, transaction);
    return journal;
  });
}

async function lockPending(req, id, transaction) {
  const j = await findForUpdate(Journal, { id }, { transaction });
  if (!j) throw notFound('Journal');
  if (j.status !== 'PENDING') throw conflict(`This entry is ${j.status.toLowerCase()}, not awaiting approval`, 'INVALID_STATUS');
  if (j.createdBy === req.user.id) throw forbidden('An entry must be approved by someone other than the person who prepared it');
  if (!COMPANY_WIDE_ROLES.includes(req.user.role)) {
    if (j.sourceType === 'JOURNAL') throw forbidden('Manual journals are approved by the accountant or an administrator');
    if (j.branchId !== req.user.branchId) throw forbidden('This entry belongs to another branch');
  }
  return j;
}

export async function approveEntry(req, id) {
  return sequelize.transaction(async (transaction) => {
    const j = await lockPending(req, id, transaction);
    const s = await bookSettings(transaction);
    if (s.booksClosedThrough && j.date <= s.booksClosedThrough) throw badRequest(`The books are closed up to ${s.booksClosedThrough}; reject this entry and enter it with a later date`);
    await j.update({ status: 'POSTED', approvedBy: req.user.id, approvedAt: new Date() }, { transaction });
    await audit(req, 'journal.approve', 'Journal', j.id, { journalNo: j.journalNo }, transaction);
    return j;
  });
}

export async function rejectEntry(req, id, { reason }) {
  return sequelize.transaction(async (transaction) => {
    const j = await lockPending(req, id, transaction);
    await j.update({ status: 'REJECTED', rejectedReason: reason, approvedBy: req.user.id, approvedAt: new Date() }, { transaction });
    await audit(req, 'journal.reject', 'Journal', j.id, { reason }, transaction);
    return j;
  });
}

/** Undo a posted voucher, transfer or journal with a reversing entry (nothing is ever deleted). */
export async function reverseEntry(req, id, { reason, date }) {
  return sequelize.transaction(async (transaction) => {
    const j = await findForUpdate(Journal, { id }, { transaction });
    if (!j) throw notFound('Journal');
    if (!ENTERED_TYPES.includes(j.sourceType) && j.sourceType !== 'CASH_COUNT') throw badRequest('Automatic postings are corrected by reversing the loan or savings transaction itself');
    if (j.status !== 'POSTED') throw conflict('Only posted entries can be reversed', 'INVALID_STATUS');
    if (j.reversalOfId) throw conflict('This entry is itself a reversal', 'INVALID_STATUS');
    if (await Journal.findOne({ where: { reversalOfId: j.id }, transaction })) throw conflict('This entry has already been reversed', 'ALREADY_REVERSED');
    const d = date ?? today();
    checkDate(d);
    const rev = await reverseJournal(j, { date: d, narration: `Reversal of ${j.journalNo}: ${reason}`, userId: req.user.id }, transaction);
    await rev.update({ approvedBy: req.user.id }, { transaction });
    await audit(req, 'journal.reverse', 'Journal', j.id, { reversal: rev.journalNo, reason }, transaction);
    return rev;
  });
}

export async function linesOf(journalId) {
  return JournalLine.findAll({ where: { journalId } });
}
