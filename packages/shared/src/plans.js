/**
 * SikaDesk price bands (Variable-X Solutions). A company pays one monthly fee set by its active loans (loans with a
 * balance outstanding) on the last day of the month, with a number of texts included. Texts above that are billed
 * on top (see the vendor bill). Over 1,500 active loans is Enterprise: a price agreed with the company, at least
 * ENTERPRISE_MIN_FEE.
 *
 * A company moves up a band only after 3 months in a row above its band's limit, so one busy month costs nothing
 * extra; it moves down at once. In other words the band charged is the lowest of the last 3 months' bands.
 */
export const PLAN_BANDS = [
  { code: 'B150', upTo: 150, fee: 45_000, texts: 1_200, label: 'Up to 150 active loans' },
  { code: 'B300', upTo: 300, fee: 60_000, texts: 2_500, label: '151 – 300 active loans' },
  { code: 'B499', upTo: 499, fee: 72_500, texts: 4_000, label: '301 – 499 active loans' },
  { code: 'B749', upTo: 749, fee: 95_000, texts: 6_000, label: '500 – 749 active loans' },
  { code: 'B1000', upTo: 1_000, fee: 120_000, texts: 8_000, label: '750 – 1,000 active loans' },
  { code: 'B1500', upTo: 1_500, fee: 145_000, texts: 12_000, label: '1,001 – 1,500 active loans' },
];
export const ENTERPRISE_MIN_FEE = 180_000;
export const ENTERPRISE_BAND = { code: 'ENT', upTo: null, fee: ENTERPRISE_MIN_FEE, texts: 12_000, label: 'Over 1,500 active loans (Enterprise)' };
/** Months in a row above a band's limit before the next band is charged. */
export const PLAN_MONTHS_TO_MOVE_UP = 3;

/** The band for a number of active loans. */
export function bandFor(activeLoans) {
  const n = Math.max(0, Number(activeLoans) || 0);
  return PLAN_BANDS.find((b) => n <= b.upTo) ?? ENTERPRISE_BAND;
}

const rank = (b) => (b.code === 'ENT' ? PLAN_BANDS.length : PLAN_BANDS.findIndex((x) => x.code === b.code));

/**
 * The band charged for a month from the active loans at the end of that month and the months before it (most recent
 * first; missing months are skipped): the lowest band of the last PLAN_MONTHS_TO_MOVE_UP months.
 */
export function chargedBand(counts) {
  const known = counts.slice(0, PLAN_MONTHS_TO_MOVE_UP).filter((c) => c != null);
  if (!known.length) return bandFor(0);
  return known.map(bandFor).reduce((lo, b) => (rank(b) < rank(lo) ? b : lo));
}

/**
 * The month's plan fee (pesewas): the band's fee, or the price agreed with the company (`agreedFee`, required in
 * spirit for Enterprise, never below ENTERPRISE_MIN_FEE there), less any discount (`discountPct`, e.g. 30 for a
 * founding customer).
 */
export function planFee(band, { agreedFee = null, discountPct = 0 } = {}) {
  let fee = agreedFee != null ? Number(agreedFee) : band.fee;
  if (band.code === 'ENT') fee = Math.max(fee, ENTERPRISE_MIN_FEE);
  const pct = Math.min(Math.max(Number(discountPct) || 0, 0), 100);
  const discount = Math.round((fee * pct) / 100);
  return { listFee: fee, discount, fee: fee - discount };
}
