import { upfrontDue, displayDate, displayDay, formatMoney } from '@mc/shared';

export const money = (minor) => (minor == null ? '—' : formatMoney(Number(minor)));
export const moneyPlain = (minor) => (minor == null ? '' : (Number(minor) / 100).toFixed(2));
export const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(2)}%`);
/** House date format everywhere: "2nd Nov. 26". */
export const date = (iso) => (iso ? displayDate(iso) : '—');
/** With the day of the week, for payment schedules: "Mon 2nd Nov. 26". */
export const dateDay = (iso) => (iso ? displayDay(iso) : '—');
export const dateTime = (iso) =>
  iso ? `${displayDate(iso)}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })}` : '—';
export const fullName = (c) => (c ? [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ') : '');
export const humanize = (s) => (s ? s.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '');
// The kind of a text message, in words (a few kinds read badly when only humanized).
const SMS_KIND = { REVERSAL: 'Payment reversed', REVIEW: 'Morning review', DUE_REMINDER: 'Payment due reminder' };
export const smsKind = (e) => SMS_KIND[e] ?? humanize(e);
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(new Date());

const GRACE_WORD = { DAYS: ['day', 'days'], WEEKS: ['week', 'weeks'], MONTHS: ['month', 'months'] };
/** "No grace", "2 weeks", "1 month". */
export const graceText = (length, unit = 'DAYS') => {
  const n = Number(length) || 0;
  return n === 0 ? 'No grace' : `${n} ${GRACE_WORD[unit ?? 'DAYS'][n === 1 ? 0 : 1]}`;
};

/** "5% flat per month" / "24% reducing balance per annum". */
export const rateText = (ratePct, rateBasis, method = 'FLAT') =>
  ratePct == null ? '—' : `${Number(ratePct)}% ${method && method !== 'FLAT' ? 'reducing balance' : 'flat'} ${humanize(rateBasis).toLowerCase()}`;

/** What an application must pay before approval, from the company settings and the chosen product. */
export const upfrontFor = (principal, settings, product) =>
  upfrontDue(principal, { registrationFee: settings?.registrationFee ?? 0, collateralPct: String(product?.collateralPct ?? 0) });

/** Payment date with the time it was recorded: "4th Dec. 26, 14:32" (or "… (recorded …)" when entered later). */
export { displayPaidAt as paidAt } from '@mc/shared';
