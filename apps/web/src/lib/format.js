import { displayDate, formatMoney } from '@mc/shared';

export const money = (minor) => (minor == null ? '—' : formatMoney(Number(minor)));
export const moneyPlain = (minor) => (minor == null ? '' : (Number(minor) / 100).toFixed(2));
export const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(2)}%`);
/** House date format everywhere: "2nd Nov. 26". */
export const date = (iso) => (iso ? displayDate(iso) : '—');
export const dateTime = (iso) =>
  iso ? `${displayDate(iso)}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })}` : '—';
export const fullName = (c) => (c ? [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ') : '');
export const humanize = (s) => (s ? s.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '');
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(new Date());

const GRACE_WORD = { DAYS: ['day', 'days'], WEEKS: ['week', 'weeks'], MONTHS: ['month', 'months'] };
/** "No grace", "2 weeks", "1 month". */
export const graceText = (length, unit = 'DAYS') => {
  const n = Number(length) || 0;
  return n === 0 ? 'No grace' : `${n} ${GRACE_WORD[unit ?? 'DAYS'][n === 1 ? 0 : 1]}`;
};
