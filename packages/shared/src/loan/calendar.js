/**
 * Business-day calendar. All dates are ISO "YYYY-MM-DD" strings handled in UTC so that the
 * server time zone can never move a due date.
 *
 * calendar = {
 *   weekendDays: [0, 6],                 // 0 = Sunday … 6 = Saturday
 *   holidays: [{ date: '2026-12-25', recurring: true }, …],
 *   shiftRule: 'NEXT' | 'PREVIOUS',      // how a non-business due date is moved
 * }
 */

export const FREQUENCIES = ['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'];
export const DEFAULT_CALENDAR = Object.freeze({ weekendDays: [0, 6], holidays: [], shiftRule: 'NEXT' });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function parseDate(iso) {
  if (iso instanceof Date) return new Date(Date.UTC(iso.getUTCFullYear(), iso.getUTCMonth(), iso.getUTCDate()));
  if (typeof iso !== 'string' || !ISO.test(iso.slice(0, 10))) throw new TypeError(`Invalid date: ${iso}`);
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) throw new TypeError(`Invalid date: ${iso}`);
  return dt;
}

export const formatDate = (dt) => dt.toISOString().slice(0, 10);
export const toIso = (value) => formatDate(parseDate(value));

export function addDays(iso, days) {
  return formatDate(new Date(parseDate(iso).getTime() + days * DAY_MS));
}

/** Add calendar months, clamping to the last day of the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso, months) {
  const d = parseDate(iso);
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return formatDate(target);
}

/** Whole calendar days from a to b (b - a). */
export function daysBetween(a, b) {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / DAY_MS);
}

export const compareDates = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function normalise(calendar = DEFAULT_CALENDAR) {
  if (calendar._index) return calendar;
  const fixed = new Set();
  const recurring = new Set();
  for (const h of calendar.holidays ?? []) {
    const iso = toIso(h.date ?? h);
    if (h.recurring) recurring.add(iso.slice(5));
    else fixed.add(iso);
  }
  return {
    weekendDays: calendar.weekendDays ?? DEFAULT_CALENDAR.weekendDays,
    shiftRule: calendar.shiftRule ?? 'NEXT',
    _index: { fixed, recurring },
  };
}

export function isHoliday(iso, calendar) {
  const cal = normalise(calendar);
  const d = toIso(iso);
  return cal._index.fixed.has(d) || cal._index.recurring.has(d.slice(5));
}

export function isBusinessDay(iso, calendar) {
  const cal = normalise(calendar);
  const weekday = parseDate(iso).getUTCDay();
  return !cal.weekendDays.includes(weekday) && !isHoliday(iso, cal);
}

function step(iso, direction, calendar) {
  const cal = normalise(calendar);
  if (cal.weekendDays.length >= 7) throw new Error('Calendar has no working days');
  let d = toIso(iso);
  for (let guard = 0; guard < 400; guard += 1) {
    if (isBusinessDay(d, cal)) return d;
    d = addDays(d, direction);
  }
  throw new Error('No business day found within 400 days');
}

/** The date itself if it is a business day, otherwise the next one. */
export const nextBusinessDay = (iso, calendar) => step(iso, 1, calendar);
/** The date itself if it is a business day, otherwise the previous one. */
export const previousBusinessDay = (iso, calendar) => step(iso, -1, calendar);

/** Move n business days forward (n >= 0). addBusinessDays(d, 0) === nextBusinessDay(d). */
export function addBusinessDays(iso, n, calendar) {
  const cal = normalise(calendar);
  let d = nextBusinessDay(iso, cal);
  for (let i = 0; i < n; i += 1) d = nextBusinessDay(addDays(d, 1), cal);
  return d;
}

/** Count business days in the half-open range (from, to]. */
export function businessDaysBetween(from, to, calendar) {
  const cal = normalise(calendar);
  let count = 0;
  for (let d = addDays(from, 1); d <= toIso(to); d = addDays(d, 1)) if (isBusinessDay(d, cal)) count += 1;
  return count;
}

/** Nominal (unadjusted) date of period k (k = 0 is the anchor) for a non-daily frequency. */
export function nominalDate(anchor, frequency, k) {
  switch (frequency) {
    case 'WEEKLY':
      return addDays(anchor, 7 * k);
    case 'BIWEEKLY':
      return addDays(anchor, 14 * k);
    case 'MONTHLY':
      return addMonths(anchor, k);
    default:
      throw new RangeError(`Unsupported frequency: ${frequency}`);
  }
}

export const GRACE_UNITS = ['DAYS', 'WEEKS', 'MONTHS'];
export const GRACE_LIMITS = { DAYS: 365, WEEKS: 52, MONTHS: 12 };

/** The date the grace period ends (grace runs from the disbursement date; months follow the calendar). */
export function graceEndDate(disbursementDate, length = 0, unit = 'DAYS') {
  const n = Number(length) || 0;
  if (!GRACE_UNITS.includes(unit)) throw new RangeError(`Unsupported grace unit: ${unit}`);
  if (n < 0 || n > GRACE_LIMITS[unit]) throw new RangeError(`Grace period must be between 0 and ${GRACE_LIMITS[unit]} ${unit.toLowerCase()}`);
  if (unit === 'MONTHS') return addMonths(disbursementDate, n);
  return addDays(disbursementDate, unit === 'WEEKS' ? 7 * n : n);
}

/**
 * Automatic first payment date: repayments start after the grace period, so the first instalment falls
 * one repayment period after the grace ends (daily loans: the next business day after it ends), then
 * moved off weekends/holidays like every other due date. Grace is interest-free.
 */
export function firstPaymentDate(disbursementDate, { graceLength = 0, graceUnit = 'DAYS', frequency, calendar } = {}) {
  return generateDueDates(defaultFirstDueDate(graceEndDate(disbursementDate, graceLength, graceUnit), frequency, calendar), frequency, 1, calendar)[0];
}

/** Default first due date: one period after the start date (start = the date the grace period ends). */
export function defaultFirstDueDate(start, frequency, calendar) {
  if (frequency === 'DAILY') return addBusinessDays(addDays(start, 1), 0, calendar);
  return nominalDate(start, frequency, 1);
}

/**
 * Generate n due dates.
 * - DAILY: consecutive business days starting at the first business day on/after `firstDue`.
 * - WEEKLY/BIWEEKLY/MONTHLY: every nominal date is computed from the anchor (never from the previous
 *   shifted date, so shifts never accumulate) and then moved off weekends/holidays per shiftRule.
 * Dates are strictly increasing: if a PREVIOUS shift would collide with or precede the prior date,
 * the date is moved forward instead.
 */
export function generateDueDates(firstDue, frequency, n, calendar) {
  if (!FREQUENCIES.includes(frequency)) throw new RangeError(`Unsupported frequency: ${frequency}`);
  if (!Number.isInteger(n) || n < 1) throw new RangeError('Number of instalments must be a positive integer');
  const cal = normalise(calendar);
  const dates = [];
  if (frequency === 'DAILY') {
    let d = nextBusinessDay(firstDue, cal);
    dates.push(d);
    for (let i = 1; i < n; i += 1) {
      d = nextBusinessDay(addDays(d, 1), cal);
      dates.push(d);
    }
    return dates;
  }
  for (let k = 0; k < n; k += 1) {
    const nominal = nominalDate(firstDue, frequency, k);
    let d = cal.shiftRule === 'PREVIOUS' ? previousBusinessDay(nominal, cal) : nextBusinessDay(nominal, cal);
    const prev = dates[dates.length - 1];
    if (prev && d <= prev) d = nextBusinessDay(addDays(prev, 1), cal);
    dates.push(d);
  }
  return dates;
}

const MONTHS_SHORT = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];
const ordinal = (n) => {
  const v = n % 100;
  return n + (v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
};

/**
 * House display format for dates: "2nd Nov. 26" (ordinal day, abbreviated month, 2-digit year).
 * May is written in full because it has no abbreviation. Accepts ISO dates or timestamps;
 * timestamps are shown in the lender's time zone (Africa/Accra = UTC).
 */
export function displayDate(value) {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(String(value).length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${ordinal(d.getUTCDate())} ${MONTHS_SHORT[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
}

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A date with its day of the week, for payment schedules: "Mon 2nd Nov. 26". */
export function displayDay(value) {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(String(value).length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${WEEKDAYS_SHORT[d.getUTCDay()]} ${displayDate(d)}`;
}

/** "14:32" — time of day in the lender's time zone (Africa/Accra = UTC). */
export function displayTime(value) {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/**
 * When a payment was made: its date and the time it was recorded — "4th Dec. 26, 14:32". A payment recorded on a
 * later day than it is dated (entered afterwards) says so: "29th Aug. 26 (recorded 4th Dec. 26, 14:32)".
 * Without a recorded time (older fee payments) just the date.
 */
export function displayPaidAt(paymentDate, recordedAt) {
  if (!recordedAt) return displayDate(paymentDate);
  const rec = recordedAt instanceof Date ? recordedAt : new Date(recordedAt);
  if (Number.isNaN(rec.getTime())) return displayDate(paymentDate);
  const day = String(paymentDate ?? '').slice(0, 10);
  return rec.toISOString().slice(0, 10) === day || !day ? `${displayDate(day || rec)}, ${displayTime(rec)}` : `${displayDate(day)} (recorded ${displayDate(rec)}, ${displayTime(rec)})`;
}

/** "2nd Nov." — day and month only (recurring holidays). */
export const displayDayMonth = (value) => displayDate(value).split(' ').slice(0, 2).join(' ');
