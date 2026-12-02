import { Op } from 'sequelize';
import { badRequest } from '../../lib/errors.js';
import { AccountTransaction, Loan } from '../../models/index.js';

/** Savings locked as collateral for the customer's loans (see shared loan/upfront.js). */
export async function collateralHeld(customerId, transaction, { exceptLoanId } = {}) {
  const where = { customerId, collateralHeld: { [Op.gt]: 0 }, ...(exceptLoanId && { id: { [Op.ne]: exceptLoanId } }) };
  return (await Loan.sum('collateralHeld', { where, transaction })) || 0;
}

const fmt = (m) => (m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Post one immutable ledger entry and update the account balance.
 * The account row must already be locked by the caller (findForUpdate) inside `transaction`.
 *
 * Savings held as loan collateral cannot be debited except by an entry marked `fromCollateral`.
 *
 * Balance convention (always shown as a positive "natural" balance):
 *   LOAN account    — amount the customer owes. DEBIT increases, CREDIT decreases.
 *   SAVINGS account — amount held for the customer. CREDIT increases, DEBIT decreases.
 */
export async function post(account, entry, transaction) {
  const { type, direction, amount } = entry;
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(`Ledger amount must be positive, got ${amount}`);
  const sign = account.type === 'LOAN' ? (direction === 'DEBIT' ? 1 : -1) : direction === 'CREDIT' ? 1 : -1;
  const balanceAfter = account.balance + sign * amount;
  if ((account.type === 'SAVINGS' || account.type === 'SUSU') && balanceAfter < 0) throw badRequest('Insufficient savings balance');
  // Collateral is locked: only an entry that applies the collateral itself (`fromCollateral`) may dip into it.
  if (account.type === 'SAVINGS' && sign < 0 && !entry.fromCollateral) {
    const held = await collateralHeld(account.customerId, transaction);
    if (held > 0 && balanceAfter < held) {
      throw badRequest(`Only ${fmt(Math.max(0, account.balance - held))} is available: ${fmt(held)} of this savings balance is held as loan collateral`, { held, available: Math.max(0, account.balance - held) });
    }
  }
  const txn = await AccountTransaction.create(
    {
      accountId: account.id,
      loanId: entry.loanId ?? null,
      repaymentId: entry.repaymentId ?? null,
      txnDate: entry.txnDate,
      type,
      direction,
      amount,
      balanceAfter,
      reference: entry.reference ?? null,
      narration: entry.narration ?? null,
      reversalOfId: entry.reversalOfId ?? null,
      postedBy: entry.userId ?? null,
    },
    { transaction },
  );
  account.balance = balanceAfter;
  await account.save({ transaction, fields: ['balance'] });
  return txn;
}
