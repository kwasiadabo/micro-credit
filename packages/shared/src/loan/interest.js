import { assertMinor, divRoundHalfUp, rateToScaled, RATE_SCALE, splitEvenly } from '../money.js';

/**
 * Interest rate basis on a credit product.
 * - PER_ANNUM:  nominal yearly rate, pro-rated to the loan's duration.
 * - PER_MONTH:  monthly rate, pro-rated to the loan's duration.
 * - PER_PERIOD: rate charged for every repayment period (e.g. 2% per week).
 * - PER_LOAN:   rate charged once for the whole loan (e.g. "20% flat").
 */
export const RATE_BASES = ['PER_ANNUM', 'PER_MONTH', 'PER_PERIOD', 'PER_LOAN'];
/**
 * FLAT:               interest on the original principal for the whole term, split evenly.
 * REDUCING:           reducing (declining) balance, equal instalments (annuity): each period's interest
 *                     is the periodic rate on the principal still owed, so later instalments carry more principal.
 * REDUCING_PRINCIPAL: reducing balance with equal principal parts: instalments start higher and fall.
 */
export const INTEREST_METHODS = ['FLAT', 'REDUCING', 'REDUCING_PRINCIPAL'];
export const INTEREST_METHOD_LABELS = { FLAT: 'Flat', REDUCING: 'Reducing balance (equal instalments)', REDUCING_PRINCIPAL: 'Reducing balance (equal principal)' };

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
 * Flat method: the total repayable (principal + interest) is split evenly first, so every instalment is the
 * same amount — 2,000 + 520 over 12 gives 210.00 each, not 209.99 from rounding principal and interest down
 * separately. Interest is split evenly and principal is the rest of each instalment. Any odd pesewas land
 * on the final instalment, so the parts always add up to the totals exactly.
 */
/** Equal flat instalments for given totals: [{ principal, interest }] per instalment. */
export function flatParts(principal, totalInterest, n) {
  const totals = splitEvenly(principal + totalInterest, n);
  const interestParts = splitEvenly(totalInterest, n);
  return { principalParts: totals.map((t, i) => t - interestParts[i]), interestParts };
}

export const flat = {
  name: 'FLAT',
  split(terms) {
    const totalInterest = flatTotalInterest(terms);
    return { totalInterest, ...flatParts(terms.principal, totalInterest, terms.instalments) };
  },
};

/**
 * Interest rate for one repayment period as a fraction (0.05 = 5%), for reducing-balance methods.
 * A per-loan rate has no period equivalent, so it can only be used with flat interest.
 */
export function periodicRate({ ratePct, rateBasis, frequency, daysInYear = 365 }) {
  const r = Number(ratePct) / 100;
  if (!Number.isFinite(r) || r < 0) throw new RangeError('Interest rate must be zero or more');
  const { num, den } = periodYearFraction(frequency, daysInYear);
  const f = Number(num) / Number(den);
  switch (rateBasis) {
    case 'PER_PERIOD':
      return r;
    case 'PER_MONTH':
      return r * 12 * f;
    case 'PER_ANNUM':
      return r * f;
    case 'PER_LOAN':
      throw new RangeError('A rate for the whole loan can only be used with flat interest; choose a rate per year, month or period');
    default:
      throw new RangeError(`Unsupported rate basis: ${rateBasis}`);
  }
}

const roundMinor = (x) => Math.round(x + Number.EPSILON * Math.sign(x)); // half away from zero (amounts are positive)

/** Interest on the balance still owed each period. `principalFor(i, balance, interest)` gives that period's principal. */
function reducingSplit(terms, principalFor) {
  assertMinor(terms.principal, 'principal');
  const n = terms.instalments;
  const i = periodicRate(terms);
  let balance = terms.principal;
  const principalParts = [];
  const interestParts = [];
  for (let k = 0; k < n; k += 1) {
    const interest = roundMinor(balance * i);
    const principal = k === n - 1 ? balance : Math.min(balance, Math.max(0, principalFor(k, balance, interest)));
    principalParts.push(principal);
    interestParts.push(interest);
    balance -= principal;
  }
  return { totalInterest: interestParts.reduce((a, b) => a + b, 0), principalParts, interestParts };
}

/** Equal instalments (annuity): A = P·i / (1 − (1 + i)^−n), rounded to the minor unit; the last one absorbs rounding. */
export const reducing = {
  name: 'REDUCING',
  split(terms) {
    const { principal: P, instalments: n } = terms;
    const i = periodicRate(terms);
    const A = i === 0 ? P / n : (P * i) / (1 - (1 + i) ** -n);
    const instalment = roundMinor(A);
    return reducingSplit(terms, (_k, _balance, interest) => instalment - interest);
  },
};

/** Equal principal parts; interest falls as the balance does. */
export const reducingPrincipal = {
  name: 'REDUCING_PRINCIPAL',
  split(terms) {
    const parts = splitEvenly(terms.principal, terms.instalments);
    return reducingSplit(terms, (k) => parts[k]);
  },
};

/** Method registry: the scheduler looks methods up here. */
export const interestMethods = { FLAT: flat, REDUCING: reducing, REDUCING_PRINCIPAL: reducingPrincipal };

export function getInterestMethod(name) {
  const m = interestMethods[name];
  if (!m) throw new RangeError(`Unsupported interest method: ${name}`);
  return m;
}
