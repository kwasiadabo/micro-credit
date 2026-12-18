/**
 * Today's collections: the day's money as it comes in, against what was due, before the loan officers account for it.
 * For those who take the daily accounts; an officer's row opens them there.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ClipboardCheck, FileText, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { FEATURES, companyWide } from '@mc/shared';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, useOfficers, toOptions } from '../../lib/lookups.js';
import { date, humanize, money, pct, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Stat, Table } from '../../components/ui.jsx';
import { AccountBadge } from './DailyAccountsPage.jsx';

/** Opens the loan's statement from a row (rows without a loan, e.g. savings deposits, have none). */
const statementColumn = {
  key: 'statement',
  label: '',
  align: 'right',
  render: (r) => (r.loanId ? (
    <Button size="sm" variant="ghost" icon={FileText} onClick={(e) => { e.stopPropagation(); api.file(`/loans/${r.loanId}/statement`, undefined, { title: `Loan statement ${r.loanNo}` }); }} title={`Loan statement ${r.loanNo}`} aria-label={`Loan statement ${r.loanNo}`} />
  ) : null),
};

const METHODS = [['CASH', 'Cash'], ['MOBILE_MONEY', 'Mobile money'], ['BANK_TRANSFER', 'Bank transfer'], ['CHEQUE', 'Cheque']];
const SHOWN = 25;
const amount = (v) => (v ? money(v) : '—');
const time = (iso) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—');
const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`;
const axisMoney = (minor) => (minor >= 1e5 ? `${+(minor / 1e5).toFixed(1)}k` : `${minor / 100}`);
const Rate = ({ v }) => (v == null ? '—' : <Badge tone={v >= 90 ? 'green' : v >= 60 ? 'amber' : 'red'}>{pct(v)}</Badge>);

export default function TodayPage() {
  const { user } = useAuth();
  const wide = companyWide(user);
  const nav = useNavigate();
  const branches = useBranches();
  const [f, setF] = useState({ date: todayIso(), branchId: '', officerId: '' });
  const officers = useOfficers(f.branchId || undefined);
  const isToday = f.date === todayIso();
  const { data, isLoading, error } = useApi('collection-accounts', '/collections/today', { date: f.date || undefined, branchId: f.branchId || undefined, officerId: f.officerId || undefined }, { refetchInterval: isToday ? 60_000 : false });
  const t = data?.totals;
  return (
    <>
      <PageHeader
        title="Today's collections"
        subtitle={`Money received ${isToday ? 'so far today' : `on ${date(f.date)}`}, before the loan officers account for it.`}
        actions={<Button icon={ClipboardCheck} onClick={() => nav(`/collections/accounts?date=${f.date}`)}>Daily accounts</Button>}
      />
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Day"><Input type="date" max={todayIso()} value={f.date} onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} /></Field>
          {wide && <Field label="Branch"><Select className="w-44" value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value, officerId: '' })} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
          <Field label="Loan officer"><Select className="w-48" value={f.officerId} onChange={(e) => setF({ ...f, officerId: e.target.value })} placeholder="All officers" options={toOptions(officers.data)} /></Field>
          {f.officerId && <p className="pb-2 text-sm text-slate-500">What this officer entered, and what their customers paid to anyone else.</p>}
        </div>
      </Card>
      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Collected" value={money(t.collected)} tone="green" sub={`${t.payments} payment${t.payments === 1 ? '' : 's'} from ${t.customers} customer${t.customers === 1 ? '' : 's'}`} />
            <Stat label="Paid of what was due" value={t.rate == null ? 'Nothing due' : pct(t.rate)} sub={t.due ? `${money(t.paidOfDue)} of ${money(t.due)}` : undefined} hint="Instalments due that day plus arrears brought forward, and how much of that is paid. Money paid ahead is not counted here." />
            <Stat label="Customers paid" value={`${t.customersPaid} of ${t.customersDue}`} sub={`${money(t.remaining)} still to collect`} hint="Of the customers with something due, how many have paid anything." />
            <Stat label="Yet to account" value={money(t.waitingAmount)} tone={t.waiting ? 'red' : undefined} sub={`${t.waiting} loan officer${t.waiting === 1 ? '' : 's'}`} hint="What loan officers have recorded and not yet accounted for, including money that came in after their account was taken." />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Through the day" className="lg:col-span-2" hint="Money received in each hour, by the time it was entered.">
              <div className="h-72">
                <ResponsiveContainer>
                  <BarChart data={data.hours} margin={{ left: -6, right: 4 }}>
                    <CartesianGrid vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="hour" tickFormatter={hourLabel} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={axisMoney} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v, _n, p) => [`${money(v)} (${p.payload.payments} payment${p.payload.payments === 1 ? '' : 's'})`, 'Collected']} labelFormatter={(h) => `${hourLabel(h)}–${hourLabel(h + 1)}`} cursor={{ fill: '#f1f5f9' }} />
                    <Bar dataKey="amount" name="Collected" fill="#257de0" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {data.otherDay > 0 && <p className="mt-2 text-xs text-slate-500">{money(data.otherDay)} dated this day was entered on another day and is not in the chart.</p>}
            </Card>
            <Card title="Where it came from">
              <div className="space-y-4">
                <Split title="How it was paid" total={t.collected} parts={METHODS.map(([m, label]) => [label, t.methods[m]])} />
                <Split title="What it was for" total={t.collected} parts={[['Loans', t.loans], FEATURES.susu && ['Susu', t.susu], ['Collateral', t.savings]].filter(Boolean)} />
                <Split title="Who took it" total={t.collected} parts={[['Loan officers', t.byOfficers], ['Office staff', t.byOffice]]} />
              </div>
            </Card>
          </div>

          <Card title="By loan officer" bodyClassName="p-0" hint="Click an officer to take their account. Due and paid cover all their customers; total is what the officer entered and hands over.">
            <Table
              dense
              rowKey="officerId"
              rows={data.officers}
              onRowClick={(r) => nav(`/collections/accounts?officer=${r.officerId}&date=${data.date}`)}
              empty={<p className="py-8 text-center text-sm text-slate-500">No loan officers to show.</p>}
              columns={[
                { key: 'officer', label: 'Officer', primary: true, render: (r) => <><span className="font-medium text-slate-900">{r.officer}</span>{wide && <span className="block text-xs font-normal text-slate-500">{r.branch}</span>}</> },
                { key: 'due', label: 'Due', align: 'right', render: (r) => amount(r.due) },
                { key: 'rate', label: 'Paid', align: 'right', render: (r) => <Rate v={r.rate} /> },
                { key: 'customers', label: 'Customers', align: 'right', render: (r) => (r.customersDue ? `${r.customersPaid} of ${r.customersDue}` : '—') },
                { key: 'cash', label: 'Cash', align: 'right', render: (r) => amount(r.methods.CASH) },
                { key: 'momo', label: 'Mobile money', align: 'right', render: (r) => amount(r.methods.MOBILE_MONEY) },
                { key: 'other', label: 'Bank & cheque', align: 'right', render: (r) => amount(r.methods.BANK_TRANSFER + r.methods.CHEQUE) },
                { key: 'recorded', label: 'Total', align: 'right', emphasis: true, render: (r) => <><span className="font-semibold">{money(r.recorded)}</span>{r.receipts > 0 && <span className="block text-xs font-normal text-slate-500">{r.receipts} payment{r.receipts === 1 ? '' : 's'}{r.lastAt && `, last ${time(r.lastAt)}`}</span>}</> },
                { key: 'status', label: 'Account', render: (r) => <AccountBadge status={r.status} /> },
              ]}
            />
          </Card>

          {wide && data.branches.length > 1 && (
            <Card title="By branch" bodyClassName="p-0">
              <Table
                dense
                rowKey="branch"
                rows={data.branches}
                columns={[
                  { key: 'branch', label: 'Branch', primary: true },
                  { key: 'due', label: 'Due', align: 'right', render: (r) => amount(r.due) },
                  { key: 'rate', label: 'Paid', align: 'right', render: (r) => <Rate v={r.rate} /> },
                  { key: 'remaining', label: 'Still to collect', align: 'right', render: (r) => amount(r.remaining) },
                  { key: 'payments', label: 'Payments', align: 'right', render: (r) => r.payments || '—' },
                  { key: 'collected', label: 'Collected', align: 'right', emphasis: true, render: (r) => <span className="font-semibold">{money(r.collected)}</span> },
                ]}
              />
            </Card>
          )}

          <Payments key={`${data.date}-${f.branchId}-${f.officerId}`} rows={data.payments} />

          <Card title="Still to collect" bodyClassName="p-0" actions={<Link to="/collections" className="text-xs font-medium text-brand-600 hover:underline">Full list</Link>}>
            <Table
              dense
              rowKey="loanId"
              rows={data.unpaid}
              onRowClick={(r) => nav(`/loans/${r.loanId}`)}
              empty={<p className="py-8 text-center text-sm text-slate-500">Nothing left to collect.</p>}
              columns={[
                { key: 'customer', label: 'Customer', primary: true, render: (r) => <><span className="font-medium text-slate-900">{r.customer}</span><span className="block text-xs font-normal text-slate-500">{r.phone}</span></> },
                { key: 'loanNo', label: 'Loan', render: (r) => <span className="font-mono text-xs">{r.loanNo}</span> },
                { key: 'officer', label: 'Officer' },
                { key: 'dueToday', label: 'Due', align: 'right', render: (r) => amount(r.dueToday) },
                { key: 'arrears', label: 'Arrears b/f', align: 'right', render: (r) => (r.arrears ? <span className="text-rose-600">{money(r.arrears)} <span className="text-xs">({r.daysPastDue}d)</span></span> : '—') },
                { key: 'remaining', label: 'Still to pay', align: 'right', emphasis: true, render: (r) => <span className="font-semibold">{money(r.remaining)}</span> },
                statementColumn,
              ]}
            />
            {data.unpaidCount > data.unpaid.length && <p className="border-t border-slate-100 px-4 py-2.5 text-sm text-slate-600">The {data.unpaid.length} largest of {data.unpaidCount}.</p>}
          </Card>
        </div>
      )}
    </>
  );
}

function Split({ title, total, parts }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-slate-500">{title}</p>
      <dl className="space-y-1">
        {parts.map(([label, v]) => (
          <div key={label} className="flex justify-between text-sm">
            <dt className="text-slate-600">{label}</dt>
            <dd className="tabular-nums text-slate-900">{amount(v)}{v > 0 && <span className="text-slate-500"> · {Math.round((v / total) * 100)}%</span>}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Total of a list of payments, and how many. */
const sumOf = (list) => list.reduce((a, r) => a + r.amount, 0);

function Payments({ rows }) {
  const [f, setF] = useState({ by: '', method: '', q: '', branch: '' });
  const [all, setAll] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const staff = [...new Map(rows.map((r) => [r.recordedById, r.recordedBy ?? 'Not known'])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const q = f.q.trim().toLowerCase();
  // By branch: what each branch received (before the other filters), largest first.
  const byBranch = [...rows.reduce((m, r) => {
    const k = r.branch ?? '—';
    const b = m.get(k) ?? { branch: k, total: 0, count: 0 };
    b.total += r.amount;
    b.count += 1;
    return m.set(k, b);
  }, new Map()).values()].sort((a, b) => b.total - a.total);
  const list = rows.filter((r) => (!f.branch || (r.branch ?? '—') === f.branch) && (!f.by || String(r.recordedById) === f.by) && (!f.method || r.method === f.method) && (!q || [r.customer, r.loanNo, r.receiptNo, r.reference].some((v) => v?.toLowerCase().includes(q))));
  const filtered = f.branch || f.by || f.method || q;
  const total = sumOf(list);
  return (
    <Card
      title="Payments"
      bodyClassName="p-0"
      actions={<span className="text-sm text-slate-600">{list.length} payment{list.length === 1 ? '' : 's'}{filtered ? ` of ${rows.length}` : ''} · <span className="font-semibold tabular-nums text-slate-900">{money(total)}</span></span>}
    >
      {byBranch.length > 1 && (
        <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3">
          <span className="self-center text-xs font-medium text-slate-500">By branch</span>
          {byBranch.map((b) => (
            <button
              key={b.branch}
              type="button"
              onClick={() => setF({ ...f, branch: f.branch === b.branch ? '' : b.branch })}
              className={`rounded-lg px-3 py-1.5 text-left text-sm ring-1 ${f.branch === b.branch ? 'bg-brand-50 ring-brand-300' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}
              title={f.branch === b.branch ? 'Show every branch' : `Show only ${b.branch}`}
            >
              <span className="block text-xs text-slate-500">{b.branch} · {b.count} payment{b.count === 1 ? '' : 's'}</span>
              <span className="font-semibold tabular-nums text-slate-900">{money(b.total)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="filter-bar flex flex-wrap items-end gap-3 border-b border-slate-100 px-4 py-3">
        {byBranch.length > 1 && <Field label="Branch"><Select className="w-44" value={f.branch} onChange={set('branch')} placeholder="All branches" options={byBranch.map((b) => ({ value: b.branch, label: b.branch }))} /></Field>}
        <Field label="Entered by"><Select className="w-48" value={f.by} onChange={set('by')} placeholder="Everyone" options={staff.map(([value, label]) => ({ value: String(value), label }))} /></Field>
        <Field label="Method"><Select className="w-40" value={f.method} onChange={set('method')} placeholder="All methods" options={METHODS.map(([value, label]) => ({ value, label }))} /></Field>
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <Input className="pl-9" placeholder="Customer, loan, receipt or reference" value={f.q} onChange={set('q')} />
        </div>
      </div>
      <Table
        dense
        rowKey="key"
        rows={all ? list : list.slice(0, SHOWN)}
        empty={<p className="py-8 text-center text-sm text-slate-500">{rows.length ? 'No payments match.' : 'No payments yet.'}</p>}
        columns={[
          { key: 'time', label: 'Time', render: (r) => time(r.recordedAt) },
          { key: 'customer', label: 'Customer', primary: true, render: (r) => (r.customerId ? <Link to={`/customers/${r.customerId}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{r.customer}</Link> : r.customer) },
          { key: 'for', label: 'For', render: (r) => (r.loanId ? <><Link to={`/loans/${r.loanId}`} className="font-mono text-xs text-brand-600 hover:underline">{r.loanNo}</Link>{r.kind === 'RECOVERY' && <span className="text-xs text-slate-500"> recovery</span>}</> : humanize(r.kind)) },
          { key: 'receiptNo', label: 'Receipt / account', render: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
          { key: 'method', label: 'Method', render: (r) => <span className="text-xs">{humanize(r.method)}{r.reference && <span className="block text-slate-500">{r.reference}</span>}</span> },
          byBranch.length > 1 && { key: 'branch', label: 'Branch', render: (r) => <span className="text-xs">{r.branch ?? '—'}</span> },
          { key: 'by', label: 'Entered by', render: (r) => <span className="text-xs">{r.recordedBy ?? '—'}{!r.byOfficer && <span className="block text-slate-500">Office</span>}</span> },
          { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => <span className="font-semibold">{money(r.amount)}</span> },
          statementColumn,
        ].filter(Boolean)}
      />
      {list.length > 0 && (
        <div className="flex items-center justify-between border-t-2 border-slate-200 bg-slate-50 px-4 py-2.5 text-sm">
          <span className="font-medium text-slate-700">Total{f.branch ? `, ${f.branch}` : ''}{filtered ? ' (filtered)' : ''}: {list.length} payment{list.length === 1 ? '' : 's'}{!all && list.length > SHOWN ? `, ${SHOWN} shown` : ''}</span>
          <span className="font-semibold tabular-nums text-slate-900">{money(total)}</span>
        </div>
      )}
      {list.length > SHOWN && <div className="border-t border-slate-100 px-4 py-2.5"><Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</Button></div>}
    </Card>
  );
}
