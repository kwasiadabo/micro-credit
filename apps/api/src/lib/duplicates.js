/**
 * A second payment that looks like one just recorded: the same amount to the same loan or account within a few
 * minutes, or a MoMo / bank / cheque reference already used. It is refused (409 POSSIBLE_DUPLICATE) with the earlier
 * one's details, unless the person confirms it is a separate payment (`confirmDuplicate: true` in the request).
 *
 * The idempotency key (middleware/idempotency.js) stops the same save arriving twice; this stops the same money being
 * entered twice by hand, e.g. from a screen that hadn't refreshed.
 */
import { Op } from 'sequelize';
import { conflict } from './errors.js';

export const DUPLICATE_WINDOW_MINUTES = 10;

const ghs = (minor) => `GH¢${(minor / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const time = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' });

/**
 * @param model      the table of payments (needs createdAt)
 * @param where      what makes it "the same target" (e.g. { loanId })
 * @param amount     pesewas
 * @param reference  MoMo / bank / cheque reference, if any (cash has none)
 * @param what       e.g. 'a repayment', for the message
 * @param label      (row) => the earlier one's receipt or number, for the message
 */
export async function guardDuplicate({ model, where, amount, reference = null, method = null, confirm = false, what = 'a payment', label = (r) => r.receiptNo, transaction }) {
  if (confirm) return;
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MINUTES * 60_000);
  const same = await model.findOne({ where: { ...where, amount, createdAt: { [Op.gte]: since } }, order: [['id', 'DESC']], transaction });
  if (same) {
    throw conflict(
      `${ghs(amount)} was already recorded as ${what} at ${time(same.createdAt)} (${label(same)}). If this is a separate payment, confirm to record it as well.`,
      'POSSIBLE_DUPLICATE',
      { earlier: { id: same.id, ref: label(same), at: same.createdAt, amount } },
    );
  }
  const ref = reference?.trim();
  if (ref && method !== 'CASH') {
    const used = await model.findOne({ where: { ...where, reference: ref }, order: [['id', 'DESC']], transaction });
    if (used) {
      throw conflict(
        `The reference ${ref} was already used for ${what} (${label(used)}, ${ghs(used.amount)}). If this is a separate payment, confirm to record it as well.`,
        'POSSIBLE_DUPLICATE',
        { earlier: { id: used.id, ref: label(used), at: used.createdAt, amount: used.amount } },
      );
    }
  }
}
