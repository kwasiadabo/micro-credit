import { percentOf } from '../money.js';
import { addDays, daysBetween } from './calendar.js';
import { componentOutstanding } from './allocation.js';

/**
 * Late-payment penalty rule on a credit product:
 *   { mode: 'NONE' | 'FIXED_ONCE' | 'PERCENT_ONCE' | 'PERCENT_DAILY' | 'PERCENT_MONTHLY',
 *     amount (minor, FIXED_ONCE), ratePct, graceDays, capPct (optional, % of instalment due) }
 *
 * The penalty base is the instalment's unpaid principal + interest + charges.
 * A penalty starts once an instalment is still unpaid after dueDate + graceDays.
 */
export const PENALTY_MODES = ['NONE', 'FIXED_ONCE', 'PERCENT_ONCE', 'PERCENT_DAILY', 'PERCENT_MONTHLY'];

export function penaltyBase(inst) {
  return componentOutstanding(inst, 'PRINCIPAL') + componentOutstanding(inst, 'INTEREST') + componentOutstanding(inst, 'CHARGES');
}

/**
 * Penalty to add to an instalment for the run ending on `asOf`.
 * `inst.penaltyLastDate` is the last date already accrued (null if never) — this makes the end-of-day
 * job idempotent: running it twice for the same date adds nothing the second time.
 * Returns { amount, lastDate }.
 */
export function accruePenalty(inst, rule, asOf) {
  const none = { amount: 0, lastDate: inst.penaltyLastDate ?? null };
  if (!rule || rule.mode === 'NONE') return none;
  const base = penaltyBase(inst);
  if (base === 0) return none;

  const startsAfter = addDays(inst.dueDate, rule.graceDays ?? 0); // first penalised day is the day after this
  if (asOf <= startsAfter) return none;

  let amount = 0;
  switch (rule.mode) {
    case 'FIXED_ONCE':
      if (inst.penaltyLastDate) return none;
      amount = Number(rule.amount ?? 0);
      break;
    case 'PERCENT_ONCE':
      if (inst.penaltyLastDate) return none;
      amount = percentOf(base, rule.ratePct ?? 0);
      break;
    case 'PERCENT_DAILY': {
      const from = inst.penaltyLastDate && inst.penaltyLastDate > startsAfter ? inst.penaltyLastDate : startsAfter;
      const days = daysBetween(from, asOf);
      if (days <= 0) return none;
      amount = percentOf(base, rule.ratePct ?? 0) * days;
      break;
    }
    case 'PERCENT_MONTHLY': {
      // One charge for each started 30-day block of lateness.
      const blocksDue = Math.ceil(daysBetween(startsAfter, asOf) / 30);
      const blocksDone = inst.penaltyLastDate ? Math.ceil(Math.max(0, daysBetween(startsAfter, inst.penaltyLastDate)) / 30) : 0;
      if (blocksDue <= blocksDone) return none;
      amount = percentOf(base, rule.ratePct ?? 0) * (blocksDue - blocksDone);
      break;
    }
    default:
      throw new RangeError(`Unsupported penalty mode: ${rule.mode}`);
  }

  if (rule.capPct != null && Number(rule.capPct) > 0) {
    const cap = percentOf(inst.principalDue + inst.interestDue + inst.chargesDue, rule.capPct);
    amount = Math.max(0, Math.min(amount, cap - (inst.penaltyDue ?? 0)));
  }
  return { amount, lastDate: asOf };
}
