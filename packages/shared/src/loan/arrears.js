import { daysBetween } from './calendar.js';
import { componentOutstanding, instalmentOutstanding } from './allocation.js';

export const PAR_BUCKETS = [
  { key: 'CURRENT', label: 'Current', min: 0, max: 0 },
  { key: 'PAR_1_30', label: '1–30 days', min: 1, max: 30 },
  { key: 'PAR_31_60', label: '31–60 days', min: 31, max: 60 },
  { key: 'PAR_61_90', label: '61–90 days', min: 61, max: 90 },
  { key: 'PAR_90_PLUS', label: 'Over 90 days', min: 91, max: Infinity },
];

export function parBucket(dpd) {
  return PAR_BUCKETS.find((b) => dpd >= b.min && dpd <= b.max).key;
}

/** Arrears ageing for collections: the PAR buckets with over 90 days split into 91–180 and over 180. */
export const AGEING_BUCKETS = [
  { key: 'PAR_1_30', label: '1–30 days', min: 1, max: 30 },
  { key: 'PAR_31_60', label: '31–60 days', min: 31, max: 60 },
  { key: 'PAR_61_90', label: '61–90 days', min: 61, max: 90 },
  { key: 'PAR_91_180', label: '91–180 days', min: 91, max: 180 },
  { key: 'PAR_180_PLUS', label: 'Over 180 days', min: 181, max: Infinity },
];
export function ageingBucket(dpd) {
  return dpd > 0 ? AGEING_BUCKETS.find((b) => dpd >= b.min && dpd <= b.max).key : 'CURRENT';
}

/**
 * Bank of Ghana loan classes, keyed like the PAR buckets so provision rates apply to them. `starts`: the first
 * day past due of each class (Accounting settings; default OLEM 1, substandard 31, doubtful 61, loss 91).
 */
export const DEFAULT_CLASSIFICATION_DAYS = Object.freeze({ PAR_1_30: 1, PAR_31_60: 31, PAR_61_90: 61, PAR_90_PLUS: 91 });
export const CLASS_NAMES = { CURRENT: 'Current', PAR_1_30: 'OLEM', PAR_31_60: 'Substandard', PAR_61_90: 'Doubtful', PAR_90_PLUS: 'Loss' };
export function classifyDpd(dpd, starts = DEFAULT_CLASSIFICATION_DAYS) {
  const s = { ...DEFAULT_CLASSIFICATION_DAYS, ...(starts ?? {}) };
  if (dpd >= s.PAR_90_PLUS) return 'PAR_90_PLUS';
  if (dpd >= s.PAR_61_90) return 'PAR_61_90';
  if (dpd >= s.PAR_31_60) return 'PAR_31_60';
  if (dpd >= s.PAR_1_30) return 'PAR_1_30';
  return 'CURRENT';
}
/** The classes with their day ranges, e.g. "Substandard (31–60 days)". */
export function loanClasses(starts = DEFAULT_CLASSIFICATION_DAYS) {
  const s = { ...DEFAULT_CLASSIFICATION_DAYS, ...(starts ?? {}) };
  const keys = ['PAR_1_30', 'PAR_31_60', 'PAR_61_90', 'PAR_90_PLUS'];
  const range = (k, i) => (i === keys.length - 1 ? `over ${s[k] - 1} days` : `${s[k]}–${s[keys[i + 1]] - 1} days`);
  return [{ key: 'CURRENT', label: s.PAR_1_30 > 1 ? `Current (under ${s.PAR_1_30} days)` : 'Current (0 days)', from: 0 }, ...keys.map((k, i) => ({ key: k, label: `${CLASS_NAMES[k]} (${range(k, i)})`, from: s[k] }))];
}

export const isDefaulter = (dpd, threshold) => dpd >= threshold && dpd > 0;

/**
 * Arrears and outstanding position of a loan as of a date.
 * An instalment is in arrears when its due date is before `asOf` and it is not fully paid.
 * Days past due (DPD) is counted from the oldest unpaid due date.
 */
export function loanPosition(instalments, asOf) {
  const pos = {
    daysPastDue: 0,
    oldestArrearsDate: null,
    overdueInstalments: 0,
    arrears: { principal: 0, interest: 0, charges: 0, penalty: 0, total: 0 },
    outstanding: { principal: 0, interest: 0, charges: 0, penalty: 0, total: 0 },
    paid: { principal: 0, interest: 0, charges: 0, penalty: 0, total: 0 },
    nextDue: null,
  };
  const sorted = [...instalments].sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));

  for (const inst of sorted) {
    const o = {
      principal: componentOutstanding(inst, 'PRINCIPAL'),
      interest: componentOutstanding(inst, 'INTEREST'),
      charges: componentOutstanding(inst, 'CHARGES'),
      penalty: componentOutstanding(inst, 'PENALTY'),
    };
    const total = instalmentOutstanding(inst);
    for (const k of ['principal', 'interest', 'charges', 'penalty']) pos.outstanding[k] += o[k];
    pos.outstanding.total += total;
    pos.paid.principal += inst.principalPaid ?? 0;
    pos.paid.interest += inst.interestPaid ?? 0;
    pos.paid.charges += inst.chargesPaid ?? 0;
    pos.paid.penalty += inst.penaltyPaid ?? 0;

    if (total > 0 && inst.dueDate < asOf) {
      pos.overdueInstalments += 1;
      if (!pos.oldestArrearsDate) pos.oldestArrearsDate = inst.dueDate;
      for (const k of ['principal', 'interest', 'charges', 'penalty']) pos.arrears[k] += o[k];
      pos.arrears.total += total;
    } else if (total > 0 && !pos.nextDue) {
      pos.nextDue = { instalmentNo: inst.instalmentNo, dueDate: inst.dueDate, amount: total };
    }
  }
  pos.paid.total = pos.paid.principal + pos.paid.interest + pos.paid.charges + pos.paid.penalty;
  pos.daysPastDue = pos.oldestArrearsDate ? daysBetween(pos.oldestArrearsDate, asOf) : 0;
  pos.parBucket = parBucket(pos.daysPastDue);
  return pos;
}
