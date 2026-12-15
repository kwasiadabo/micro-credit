import { LoanDatesCell } from '../../components/LoanDates.jsx';
import { date, fullName, money } from '../../lib/format.js';
import { Badge, StatusBadge, Table } from '../../components/ui.jsx';

/**
 * The date column: `paidOutOnly` shows only when the loan was paid out (the Loans page), `appliedOnly` only when it
 * was applied for (Approvals & disbursement); otherwise all key dates.
 */
export function LoanTable({ rows, onRowClick, extra = [], startIndex = 0, paidOutOnly = false, appliedOnly = false }) {
  return (
    <Table
      onRowClick={onRowClick}
      rows={rows}
      startIndex={startIndex}
      columns={[
        { key: 'loanNo', label: 'Loan', render: (l) => <span className="font-mono text-xs">{l.loanNo}</span> },
        { key: 'customer', label: 'Customer', primary: true, render: (l) => <span className="font-medium">{fullName(l.customer)}</span> },
        { key: 'product', label: 'Product', render: (l) => l.product?.code },
        { key: 'principal', label: 'Principal', align: 'right', render: (l) => money(l.principal) },
        { key: 'terms', label: 'Terms', render: (l) => `${l.instalments} × ${l.frequency.toLowerCase()}` },
        { key: 'out', label: 'Outstanding', align: 'right', emphasis: true, render: (l) => (['ACTIVE', 'CLOSED'].includes(l.status) ? money(l.totalOutstanding) : '—') },
        { key: 'arr', label: 'Arrears', align: 'right', render: (l) => (l.arrearsAmount ? <span className="text-rose-600">{money(l.arrearsAmount)}</span> : '—') },
        { key: 'dpd', label: 'Days late', align: 'right', render: (l) => (l.daysPastDue ? <span className={l.daysPastDue > 30 ? 'font-semibold text-rose-600' : 'text-amber-700'}>{l.daysPastDue}</span> : '—') },
        appliedOnly
          ? { key: 'applied', label: 'Applied', render: (l) => <span className="tabular-nums">{date(l.applicationDate)}</span> }
          : paidOutOnly
          ? { key: 'paidOut', label: 'Paid out', render: (l) => (l.disbursementDate ? <span className="tabular-nums">{date(l.disbursementDate)}</span> : <span className="text-slate-400">Not yet</span>) }
          : { key: 'dates', label: 'Dates', render: (l) => <LoanDatesCell loan={l} /> },
        { key: 'next', label: 'Next due', render: (l) => date(l.nextDueDate) },
        { key: 'officer', label: 'Officer', render: (l) => l.officer?.name ?? '—' },
        { key: 'status', label: 'Status', render: (l) => <span className="flex gap-1"><StatusBadge status={l.status} />{l.isDefaulted && l.status === 'ACTIVE' && <Badge tone="red">Defaulter</Badge>}</span> },
        ...extra,
      ]}
      empty={<p className="py-10 text-center text-sm text-slate-500">No loans match these filters.</p>}
    />
  );
}
