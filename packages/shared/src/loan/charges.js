import { percentOf, splitEvenly, sum } from '../money.js';

/**
 * Product charge definitions:
 *   { code, name, calcType: 'FIXED' | 'PERCENT', amount (minor, FIXED), ratePct (PERCENT), timing }
 * timing:
 *   UPFRONT_DEDUCTED  taken from the disbursed amount (net cash to customer is lower)
 *   UPFRONT_PAID      paid by the customer separately at disbursement
 *   CAPITALISED       added to the loan and spread evenly over the instalments
 *   PER_INSTALMENT    charged on every instalment (FIXED per instalment, or PERCENT of that
 *                     instalment's principal + interest)
 */
export const CHARGE_TIMINGS = ['UPFRONT_DEDUCTED', 'UPFRONT_PAID', 'CAPITALISED', 'PER_INSTALMENT'];
export const CHARGE_CALC_TYPES = ['FIXED', 'PERCENT'];

/**
 * A product's optional processing fee: a % of the principal or a fixed sum, always taken out of the amount
 * disbursed. Kept as an ordinary product charge with this code, so loans, the ledger and reports treat it
 * like any other deducted charge.
 */
export const PROCESSING_FEE = Object.freeze({ code: 'PROC', name: 'Processing fee', timing: 'UPFRONT_DEDUCTED' });
export const isProcessingFee = (c) => String(c?.code ?? '').toUpperCase() === PROCESSING_FEE.code;

function chargeAmount(charge, base) {
  if (charge.calcType === 'FIXED') return Number(charge.amount ?? 0);
  if (charge.calcType === 'PERCENT') return percentOf(base, charge.ratePct ?? 0);
  throw new RangeError(`Unsupported charge calc type: ${charge.calcType}`);
}

/**
 * Work out every charge for a loan.
 * Returns { upfrontDeducted, upfrontPaid, capitalised, perInstalment: number[], lines, total }.
 * `lines` lists each charge with its total so it can be posted to the ledger and shown on reports.
 */
export function computeCharges({ principal, charges = [], principalParts, interestParts }) {
  const n = principalParts.length;
  const perInstalment = Array(n).fill(0);
  const lines = [];
  let upfrontDeducted = 0;
  let upfrontPaid = 0;
  let capitalised = 0;

  for (const charge of charges) {
    if (charge.timing === 'PER_INSTALMENT') {
      const amounts = principalParts.map((p, i) => chargeAmount(charge, p + interestParts[i]));
      amounts.forEach((a, i) => (perInstalment[i] += a));
      lines.push({ ...pick(charge), total: sum(amounts) });
      continue;
    }
    const amount = chargeAmount(charge, principal);
    lines.push({ ...pick(charge), total: amount });
    if (charge.timing === 'UPFRONT_DEDUCTED') upfrontDeducted += amount;
    else if (charge.timing === 'UPFRONT_PAID') upfrontPaid += amount;
    else if (charge.timing === 'CAPITALISED') capitalised += amount;
    else throw new RangeError(`Unsupported charge timing: ${charge.timing}`);
  }

  if (capitalised > 0) splitEvenly(capitalised, n).forEach((a, i) => (perInstalment[i] += a));
  if (upfrontDeducted >= principal) throw new RangeError('Deducted charges cannot equal or exceed the principal');

  return { upfrontDeducted, upfrontPaid, capitalised, perInstalment, lines, total: sum(lines.map((l) => l.total)) };
}

function pick(c) {
  return { code: c.code, name: c.name, timing: c.timing, calcType: c.calcType };
}
