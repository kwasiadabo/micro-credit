import { CalendarCheck, CalendarClock, CalendarPlus, CalendarRange, HandCoins } from 'lucide-react';
import { date } from '../lib/format.js';

/**
 * The dates every loan shows: booked (applied), paid out, first payment due, last payment due (final instalment)
 * and, once something has been paid, the last payment received.
 */
export function loanDateItems(l) {
  return [
    { key: 'applied', label: 'Applied (booked)', value: l.applicationDate, icon: CalendarPlus },
    { key: 'disbursed', label: 'Paid out', value: l.disbursementDate, icon: HandCoins, empty: 'Not yet' },
    { key: 'first', label: 'First payment due', value: l.firstRepaymentDate ?? l.requestedFirstRepaymentDate, icon: CalendarClock, empty: 'After payout' },
    { key: 'last', label: 'Last payment due', value: l.maturityDate, icon: CalendarRange, empty: 'After payout' },
    { key: 'lastPaid', label: 'Last paid', value: l.lastRepaymentDate, icon: CalendarCheck, empty: 'Nothing yet' },
  ];
}

/** A strip of the loan's dates, under the page heading. */
export default function LoanDates({ loan, className = '' }) {
  return (
    <dl className={`mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 ${className}`} aria-label="Loan dates">
      {loanDateItems(loan).map(({ key, label, value, icon: Icon, empty }) => (
        <div key={key} className="flex items-center gap-2.5 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
          <Icon className="size-4 shrink-0 text-brand-600" aria-hidden="true" />
          <div className="min-w-0">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</dt>
            <dd className={`truncate text-sm font-semibold tabular-nums ${value ? 'text-slate-900' : 'text-slate-400'}`}>{value ? date(value) : empty ?? '—'}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

/** The four key dates stacked in a table cell. */
export function LoanDatesCell({ loan: l }) {
  const rows = [
    ['Applied', l.applicationDate],
    ['Paid out', l.disbursementDate],
    ['First due', l.firstRepaymentDate ?? l.requestedFirstRepaymentDate],
    ['Last due', l.maturityDate],
  ];
  return (
    <span className="grid grid-cols-[auto_auto] gap-x-2 text-xs leading-5 whitespace-nowrap">
      {rows.map(([k, v]) => [
        <span key={`${k}-l`} className="text-slate-500">{k}</span>,
        <span key={`${k}-v`} className={`tabular-nums ${v ? 'text-slate-800' : 'text-slate-400'}`}>{v ? date(v) : '—'}</span>,
      ])}
    </span>
  );
}

/** The four key dates on one (wrapping) line, under a loan's name in narrow tables. */
export function LoanDatesLine({ loan: l }) {
  const parts = [
    ['Applied', l.applicationDate],
    ['Paid out', l.disbursementDate],
    ['First due', l.firstRepaymentDate ?? l.requestedFirstRepaymentDate],
    ['Last due', l.maturityDate],
  ];
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs font-normal text-slate-500">
      {parts.map(([k, v]) => <span key={k} className="whitespace-nowrap">{k} <span className={`tabular-nums ${v ? 'text-slate-700' : 'text-slate-400'}`}>{v ? date(v) : '—'}</span></span>)}
    </span>
  );
}
