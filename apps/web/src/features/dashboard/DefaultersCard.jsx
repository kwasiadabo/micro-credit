/**
 * The Defaulters list on the dashboard: loans past their product's default threshold, longest overdue first,
 * within the viewer's reach (the same report as Reports → Defaulters list). The ten longest overdue are shown here;
 * the full list opens as the report, or downloads as PDF or Excel.
 */
import { Link, useNavigate } from 'react-router-dom';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { portfolioOnly } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, money } from '../../lib/format.js';
import { Badge, Button, Card, Table } from '../../components/ui.jsx';

const SHOWN = 10;
const sumOf = (rows, k) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);

/** day and rows: a past day's defaulters, worked out by the dashboard; without them, today's from the Defaulters list report. */
export default function DefaultersCard({ day, rows: pastRows }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const live = useApi('dashboard-defaulters', '/reports/defaulters', { format: 'json' }, { enabled: !day });
  const isLoading = day ? !pastRows : live.isLoading;
  const rows = (day ? pastRows : live.data?.rows) ?? [];
  const mine = portfolioOnly(user);
  return (
    <Card
      className="mt-5"
      title={`${mine ? 'My defaulters' : 'Defaulters'}${day ? ` on ${date(day)}` : ''}`}
      hint="Running loans past their product's default threshold (for example 30 days late), longest overdue first: the Defaulters list report. Click a loan to open it. Follow up through the loan's Collections actions and the guarantor."
      actions={day ? null : (
        <>
          <Button size="sm" variant="ghost" icon={FileText} disabled={!rows.length} onClick={() => api.file('/reports/defaulters', { format: 'pdf' })}>PDF</Button>
          <Button size="sm" variant="ghost" icon={FileSpreadsheet} disabled={!rows.length} onClick={() => api.file('/reports/defaulters', { format: 'xlsx' }, { download: true })}>Excel</Button>
          <Link to="/reports/defaulters" className="text-xs font-medium text-brand-600 hover:underline">Full report</Link>
        </>
      )}
      bodyClassName="p-0"
    >
      <div className="grid grid-cols-3 gap-3 border-b border-slate-100 px-4 py-3">
        <div><p className="text-xs text-slate-500">Defaulters</p><p className="text-lg font-semibold tabular-nums text-rose-600">{isLoading ? '…' : rows.length}</p></div>
        <div><p className="text-xs text-slate-500">Arrears on them</p><p className="text-lg font-semibold tabular-nums">{isLoading ? '…' : money(sumOf(rows, 'arrears'))}</p></div>
        <div><p className="text-xs text-slate-500">Balance at risk</p><p className="text-lg font-semibold tabular-nums">{isLoading ? '…' : money(sumOf(rows, 'outstanding'))}</p></div>
      </div>
      <Table
        dense
        rowKey="loanNo"
        rows={isLoading ? undefined : rows.slice(0, SHOWN)}
        onRowClick={(r) => r.loanId && nav(`/loans/${r.loanId}`)}
        empty={<p className="py-8 text-center text-sm text-slate-500">{day ? `No loans were past their default threshold on ${date(day)}.` : 'No loans are past their default threshold.'}</p>}
        columns={[
          { key: 'loanNo', label: 'Loan', render: (r) => <span className="font-medium text-brand-700">{r.loanNo}</span> },
          { key: 'customer', label: 'Customer', render: (r) => <><p className="font-medium text-slate-900">{r.customer}</p><p className="text-xs text-slate-500">{r.phone}</p></> },
          ...(mine ? [] : [{ key: 'officer', label: 'Officer', render: (r) => <><p>{r.officer || '—'}</p><p className="text-xs text-slate-500">{r.branch}</p></> }]),
          { key: 'dpd', label: 'Days late', align: 'right', render: (r) => <Badge tone="red">{r.dpd}</Badge> },
          { key: 'arrears', label: 'Arrears', align: 'right', render: (r) => <span className="tabular-nums text-rose-600">{money(r.arrears)}</span> },
          { key: 'outstanding', label: 'Outstanding', align: 'right', render: (r) => <span className="tabular-nums">{money(r.outstanding)}</span> },
          { key: 'lastPayment', label: 'Last paid', render: (r) => date(r.lastPayment) },
          { key: 'guarantor', label: 'Guarantor', className: 'text-xs text-slate-600', render: (r) => r.guarantor || '—' },
        ]}
      />
      {rows.length > SHOWN && (
        <p className="border-t border-slate-100 px-4 py-2.5 text-sm text-slate-600">
          Showing the {SHOWN} longest overdue of {rows.length}.{!day && <> <Link to="/reports/defaulters" className="font-medium text-brand-700 hover:underline">See them all</Link></>}
        </p>
      )}
    </Card>
  );
}
