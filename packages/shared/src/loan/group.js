/**
 * Group lending helpers.
 *
 * A group repayment (one amount collected at the group meeting) is split across the members' loans:
 *   1. First what each member has due by the payment date (arrears + instalments due), in proportion to
 *      those amounts when the money does not cover everything.
 *   2. Anything above the total due is spread over the members' remaining balances (prepayment), again
 *      in proportion, never more than a member still owes.
 * Amounts are integer pesewas; rounding leftovers go to the largest fractional shares (then list order),
 * so the parts always add up exactly to the amount paid.
 */

export const GROUP_ROLES = ['LEADER', 'SECRETARY', 'TREASURER', 'MEMBER'];
export const GROUP_OFFICER_ROLES = ['LEADER', 'SECRETARY', 'TREASURER']; // at most one of each per group
export const GROUP_MIN_MEMBERS = 3;
export const GROUP_MAX_MEMBERS = 50;
export const GROUP_MIN_LOAN_MEMBERS = 2;
export const MEETING_DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
export const MEETING_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'];
export const GROUP_PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE'];

/** Split `amount` in proportion to `weights`, never giving an item more than its weight. Requires amount <= sum(weights). */
export function proRata(amount, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (amount <= 0 || total <= 0) return weights.map(() => 0);
  if (amount >= total) return [...weights];
  const A = BigInt(amount);
  const T = BigInt(total);
  const parts = weights.map((w) => {
    const exact = A * BigInt(w);
    return { base: Number(exact / T), rem: exact % T };
  });
  let left = amount - parts.reduce((a, p) => a + p.base, 0);
  const order = parts.map((p, i) => i).sort((a, b) => (parts[b].rem > parts[a].rem ? 1 : parts[b].rem < parts[a].rem ? -1 : a - b));
  for (const i of order) {
    if (left <= 0) break;
    if (parts[i].base < weights[i]) {
      parts[i].base += 1;
      left -= 1;
    }
  }
  return parts.map((p) => p.base);
}

/**
 * members: [{ loanId, due, outstanding }] (pesewas). Returns [{ loanId, amount }] in the same order.
 * Throws RangeError if the amount is more than everything the members owe.
 */
export function splitGroupPayment(amount, members) {
  const outstanding = members.reduce((a, m) => a + m.outstanding, 0);
  if (!Number.isInteger(amount) || amount <= 0) throw new RangeError('Amount must be a positive whole number of pesewas');
  if (amount > outstanding) throw new RangeError(`Amount is more than the members owe in total (${(outstanding / 100).toFixed(2)})`);
  const dues = members.map((m) => Math.min(m.due, m.outstanding));
  const totalDue = dues.reduce((a, b) => a + b, 0);
  const first = proRata(Math.min(amount, totalDue), dues);
  const extra = proRata(amount - first.reduce((a, b) => a + b, 0), members.map((m, i) => m.outstanding - first[i]));
  return members.map((m, i) => ({ loanId: m.loanId, amount: first[i] + extra[i] }));
}
