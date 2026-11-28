import { badRequest } from '../../lib/errors.js';
import { AccountTransaction } from '../../models/index.js';

/**
 * Post one immutable ledger entry and update the account balance.
 * The account row must already be locked by the caller (findForUpdate) inside `transaction`.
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
  if (account.type === 'SAVINGS' && balanceAfter < 0) throw badRequest('Insufficient savings balance');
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
