/**
 * Money is always handled as integer minor units (e.g. pesewas for GHS).
 * Never pass floating point currency amounts between modules.
 */

export const CURRENCY_MINOR_DIGITS = { GHS: 2, NGN: 2, USD: 2, EUR: 2, GBP: 2 };

export function minorDigits(currency) {
  return CURRENCY_MINOR_DIGITS[currency] ?? 2;
}

export function assertMinor(value, label = 'amount') {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be a safe integer in minor units, got ${value}`);
  }
  return value;
}

/** Convert a major-unit decimal string or number (e.g. "150.50") to minor units. */
/**
 * An amount as people type it, made plain: "GH₵ 1,200.50", "GHS1 200.50" and "1200.50" are all "1200.50"; "120." is "120", ".5" is "0.5".
 * Only a leading currency label, spaces and thousands commas are dropped; anything else is still refused.
 */
export const cleanAmount = (v) => String(v ?? '').trim().replace(/^-?\s*(GH₵|GHS|GHC|₵|¢)\s*/i, (m) => (m.trim().startsWith('-') ? '-' : '')).replace(/[\s,]/g, '')
  .replace(/\.$/, '') // "120."
  .replace(/^(-?)\./, '$10.'); // ".5"

export function toMinor(major, currency = 'GHS') {
  const digits = minorDigits(currency);
  const str = typeof major === 'number' ? major.toFixed(digits) : cleanAmount(major);
  if (!/^-?\d+(\.\d+)?$/.test(str)) throw new TypeError(`Invalid amount: ${major}`);
  const negative = str.startsWith('-');
  const [whole, frac = ''] = str.replace('-', '').split('.');
  const padded = (frac + '0'.repeat(digits)).slice(0, digits);
  const minor = Number(whole) * 10 ** digits + Number(padded || 0);
  return negative ? -minor : minor;
}

/** Convert minor units to a major-unit decimal string, e.g. 15050 -> "150.50". */
export function toMajorString(minor, currency = 'GHS') {
  assertMinor(minor);
  const digits = minorDigits(currency);
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 10 ** digits);
  const frac = String(abs % 10 ** digits).padStart(digits, '0');
  return `${negative ? '-' : ''}${whole}${digits ? '.' + frac : ''}`;
}

export function formatMoney(minor, currency = 'GHS', locale = 'en-GH') {
  const digits = minorDigits(currency);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / 10 ** digits);
}

/**
 * Apply a rate expressed in basis points (1% = 100 bp) to a minor amount,
 * rounding half away from zero to the nearest minor unit.
 */
export function applyBasisPoints(minor, basisPoints) {
  assertMinor(minor);
  assertMinor(basisPoints, 'basisPoints');
  const raw = minor * basisPoints;
  const sign = raw < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(raw) + 5000) / 10000);
}

/** Integer division of a BigInt-able numerator/denominator rounded half-up (non-negative inputs). */
export function divRoundHalfUp(numerator, denominator) {
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  if (d <= 0n) throw new RangeError('denominator must be positive');
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const q = (abs * 2n + d) / (2n * d);
  return Number(neg ? -q : q);
}

/** Rates are carried as percentage strings/numbers with up to 6 decimals; scaled to integer micro-percent. */
export const RATE_SCALE = 1_000_000n;
export function rateToScaled(ratePct) {
  const str = typeof ratePct === 'number' ? ratePct.toFixed(6) : String(ratePct).trim();
  if (!/^\d+(\.\d+)?$/.test(str)) throw new TypeError(`Invalid rate: ${ratePct}`);
  const [whole, frac = ''] = str.split('.');
  return BigInt(whole) * RATE_SCALE + BigInt((frac + '000000').slice(0, 6));
}

/** amountMinor * ratePct / 100, rounded half-up to the minor unit. */
export function percentOf(amountMinor, ratePct) {
  assertMinor(amountMinor);
  return divRoundHalfUp(BigInt(amountMinor) * rateToScaled(ratePct), 100n * RATE_SCALE);
}

/** Split a total into n integer parts; every part is floor(total/n) and the remainder goes on the last part. */
export function splitEvenly(total, n) {
  assertMinor(total, 'total');
  if (!Number.isInteger(n) || n < 1) throw new RangeError('n must be a positive integer');
  const base = Math.floor(total / n);
  const parts = Array(n).fill(base);
  parts[n - 1] += total - base * n;
  return parts;
}

export const sum = (values) => values.reduce((a, b) => a + b, 0);
