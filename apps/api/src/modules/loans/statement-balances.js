/**
 * Balances for loan statements: what was still owed straight after each payment.
 *
 * The loan accounts are replayed entry by entry (a debit adds to what is owed, a credit takes it off), leaving out a
 * reversed payment and its reversal, which carry the same payment's id. So a statement, which doesn't list reversed
 * payments, shows balances that follow from the payments it does list. Late penalties and other charges count from
 * the day they were posted.
 */
import { AccountTransaction, Repayment } from '../../models/index.js';

/**
 * @param accountIds the loan accounts (one for a loan, one per member for a group loan)
 * @returns Map repaymentId -> { seq, total } where `total` is the sum owed on all the accounts after that payment,
 *          and `seq` its place in posting order (to sort payments posted on the same day).
 */
export async function balancesAfterPayments(accountIds, transaction) {
  const ids = accountIds.filter(Boolean);
  if (!ids.length) return new Map();
  const txns = await AccountTransaction.findAll({ where: { accountId: ids }, attributes: ['id', 'accountId', 'repaymentId', 'direction', 'amount'], order: [['id', 'ASC']], raw: true, transaction });
  const paymentIds = [...new Set(txns.map((t) => t.repaymentId).filter(Boolean))];
  const reversed = new Set(paymentIds.length ? (await Repayment.findAll({ where: { id: paymentIds, reversed: true }, attributes: ['id'], raw: true, transaction })).map((r) => r.id) : []);
  const owed = new Map();
  let total = 0;
  const after = new Map();
  txns.forEach((t, seq) => {
    if (t.repaymentId && reversed.has(t.repaymentId)) return;
    const change = (t.direction === 'DEBIT' ? 1 : -1) * Number(t.amount);
    owed.set(t.accountId, (owed.get(t.accountId) ?? 0) + change);
    total += change;
    if (t.repaymentId && t.direction === 'CREDIT') after.set(t.repaymentId, { seq, total });
  });
  return after;
}
