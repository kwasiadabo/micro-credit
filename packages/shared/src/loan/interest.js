import { assertMinor, divRoundHalfUp, rateToScaled, RATE_SCALE, splitEvenly } from '../money.js';

/**
 * Interest rate basis on a credit product.
 * - PER_ANNUM:  nominal yearly rate, pro-rated to the loan's duration.
 * - PER_MONTH:  monthly rate, pro-rated to the loan's duration.
 * - PER_PERIOD: rate charged for every repayment period (e.g. 2% per week).
 * - PER_LOAN:   rate charged once for the whole loan (e.g. "20% flat").
 */
export const RATE_BASES = ['PER_ANNUM', 'PER_MONTH', 'PER_PERIOD', 'PER_LOAN'];
export const INTEREST_METHODS = ['FLAT'];

/**
 * Length of one repayment period expressed as a fraction of a year { num, den }.
 * Daily loans count each instalment as one calendar day of a `daysInYear`-day year.
 */
export function periodYearFraction(frequency, daysInYear = 365) {
  switch (frequency) {
    case 'DAILY':
      return { num: 1n, den: BigInt(daysInYear) };
    case 'WEEKLY':
      return { num: 7n, den: BigInt(daysInYear) };
    case 'BIWEEKLY':
      return { num: 14n, den: BigInt(daysInYear) };
    case 'MONTHLY':
      return { num: 1n, den: 12n };
    default:
      throw new RangeError(`Unsupported frequency: ${frequency}`);
  }
}

/** Total flat interest = principal x rate x duration, rounded half-up to the minor unit. */
export function flatTotalInterest({ principal, ratePct, rateBasis, frequency, instalments, daysInYear = 365 }) {
  assertMinor(principal, 'principal');
  const P = BigInt(principal);
  const r = rateToScaled(ratePct);
  const n = BigInt(instalments);
  const base = 100n * RATE_SCALE;
  switch (rateBasis) {
    case 'PER_LOAN':
      return divRoundHalfUp(P * r, base);
    case 'PER_PERIOD':
      return divRoundHalfUp(P * r * n, base);
    case 'PER_ANNUM': {
      const { num, den } = periodYearFraction(frequency, daysInYear);
      return divRoundHalfUp(P * r * n * num, base * den);
    }
    case 'PER_MONTH': {
      const { num, den } = periodYearFraction(frequency, daysInYear);
      return divRoundHalfUp(P * r * n * num * 12n, base * den);
    }
    default:
      throw new RangeError(`Unsupported rate basis: ${rateBasis}`);
  }
}

/**
 * Flat method: principal and interest are each split evenly across instalments; the rounding
 * remainder lands on the final instalment so the parts always add up to the totals exactly.
 */
export const flat = {
  name: 'FLAT',
  split(terms) {
    const totalInterest = flatTotalInterest(terms);
    return {
      totalInterest,
      principalParts: splitEvenly(terms.principal, terms.instalments),
      interestParts: splitEvenly(totalInterest, terms.instalments),
    };
  },
};

/** Method registry — add reducing-balance methods here without touching the scheduler. */
export const interestMethods = { FLAT: flat };

export function getInterestMethod(name) {
  const m = interestMethods[name];
  if (!m) throw new RangeError(`Unsupported interest method: ${name}`);
  return m;
}
