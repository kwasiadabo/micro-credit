/**
 * Today's collections: the day's money as it comes in, against what was due, before the loan officers account for it.
 * For those who take the daily accounts; an officer's row opens them there.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ClipboardCheck, FileText, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { FEATURES, companyWide } from '@mc/shared';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, useOfficers, toOptions } from '../../lib/lookups.js';
import { date, humanize, money, pct, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Stat, Table, cx } from '../../components/ui.jsx';
import { CountUp, GrowBar, LiveDot } from '../../components/motion.jsx';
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
const rateBar = (v) => (v >= 90 ? 'bg-emerald-500' : v >= 60 ? 'bg-amber-400' : 'bg-rose-500');
/** The hour (Accra, which is GMT) a payment was entered. */
const hourOf = (iso) => (iso ? new Date(iso).getUTCHours() : null);
const plural = (n, w) => `${w}${n === 1 ? '' : 's'}`;

export default function TodayPage() {
  const { user } = useAuth();
  const wide = companyWide(user);
  const nav = useNavigate();
  const branches = useBranches();
  const [f, setF] = useState({ date: todayIso(), branchId: '', officerId: '' });
  const officers = useOfficers(f.branchId || undefined);
  const isToday = f.date === todayIso();
  const [pick, setPick] = useState({ hour: null, method: '' }); // set from the chart or the method split; filters Payments
  const { data, isLoading, error, isFetching, refetch, dataUpdatedAt } = useApi('collection-accounts', '/collections/today', { date: f.date || undefined, branchId: f.branchId || undefined, officerId: f.officerId || undefined }, { refetchInterval: isToday ? 60_000 : false });
  const t = data?.totals;
  const nowHour = isToday ? new Date().getUTCHours() : null;
  const choose = (next) => {
    setPick((p) => ({ ...p, ...next }));
    requestAnimationFrame(() => document.getElementById('payments')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const scope = (next) => { setF(next); setPick({ hour: null, method: '' }); };
  return (
    <>
      <PageHeader
        title="Today's collections"
        subtitle={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">{`Money received ${isToday ? 'so far today' : `on ${date(f.date)}`}, before the loan officers account for it.`}{isToday && dataUpdatedAt > 0 && <LiveDot label={`Live · updated ${time(new Date(dataUpdatedAt).toISOString())}`} />}</span>}
        actions={<><Button variant="secondary" icon={RefreshCw} onClick={() => refetch()} disabled={isFetching} className={isFetching ? '[&_svg]:animate-spin' : undefined}>Refresh</Button><Button icon={ClipboardCheck} onClick={() => nav(`/collections/accounts?date=${f.date}`)}>Daily accounts</Button></>}
      />
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Day"><Input type="date" max={todayIso()} value={f.date} onChange={(e) => e.target.value && scope({ ...f, date: e.target.value })} /></Field>
          {wide && <Field label="Branch"><Select className="w-44" value={f.branchId} onChange={(e) => scope({ ...f, branchId: e.target.value, officerId: '' })} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
          <Field label="Loan officer"><Select className="w-48" value={f.officerId} onChange={(e) => scope({ ...f, officerId: e.target.value })} placeholder="All officers" options={toOptions(officers.data)} /></Field>
          {f.officerId && <p className="pb-2 text-sm text-slate-500">What this officer entered, and what their customers paid to anyone else.</p>}
        </div>
      </Card>
      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat className="rise lift" label="Collected" value={<CountUp value={t.collected} format={money} />} tone="green" sub={<><CountUp value={t.payments} /> {plural(t.payments, 'payment')} from <CountUp value={t.customers} /> {plural(t.customers, 'customer')}</>} />
            <Stat className="rise lift" style={{ animationDelay: '60ms' }} label="Paid of what was due" value={t.rate == null ? 'Nothing due' : <CountUp value={t.rate} format={pct} decimals={2} />} sub={t.due ? <><CountUp value={t.paidOfDue} format={money} /> of {money(t.due)}</> : undefined} hint="Instalments due that day plus arrears brought forward, and how much of that is paid. Money paid ahead is not counted here. The bar fills as the money comes in.">
              {t.rate != null && <GrowBar className="mt-2 h-1.5" barClassName={rateBar(t.rate)} share={t.rate} />}
            </Stat>
            <Stat className="rise lift" style={{ animationDelay: '120ms' }} label="Customers paid" value={<><CountUp value={t.customersPaid} /> of {t.customersDue}</>} sub={<><CountUp value={t.remaining} format={money} /> still to collect</>} hint="Of the customers with something due, how many have paid anything.">
              {t.customersDue > 0 && <GrowBar className="mt-2 h-1.5" barClassName="bg-brand-600" share={(t.customersPaid / t.customersDue) * 100} />}
            </Stat>
            <Stat className="rise lift" style={{ animationDelay: '180ms' }} label="Yet to account" value={<CountUp value={t.waitingAmount} format={money} />} tone={t.waiting ? 'red' : undefined} sub={<><CountUp value={t.waiting} /> {plural(t.waiting, 'loan officer')}</>} hint="What loan officers have recorded and not yet accounted for, including money that came in after their account was taken." />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Through the day" className="rise lg:col-span-2" style={{ animationDelay: '240ms' }} hint="Money received in each hour, by the time it was entered. Click an hour to list its payments below; click it again to show them all." actions={pick.hour != null && <Button size="sm" variant="ghost" icon={X} onClick={() => setPick({ ...pick, hour: null })}>{hourLabel(pick.hour)}–{hourLabel(pick.hour + 1)}</Button>}>
              <div className="h-72">
                <ResponsiveContainer>
                  <BarChart data={data.hours} margin={{ left: -6, right: 4 }} className="cursor-pointer" onClick={(s) => { const h = data.hours[s?.activeTooltipIndex]?.hour; if (h != null) choose({ hour: pick.hour === h ? null : h }); }}>
                    <CartesianGrid vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="hour" tickFormatter={hourLabel} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={axisMoney} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v, _n, p) => [`${money(v)} (${p.payload.payments} payment${p.payload.payments === 1 ? '' : 's'})`, 'Collected']} labelFormatter={(h) => `${hourLabel(h)}–${hourLabel(h + 1)}`} cursor={{ fill: '#f1f5f9' }} />
                    <Bar dataKey="amount" name="Collected" radius={[4, 4, 0, 0]} maxBarSize={32} animationDuration={800} animationEasing="ease-out">
                      {data.hours.map((h) => <Cell key={h.hour} fill={h.hour === nowHour ? '#0e3d7e' : '#257de0'} fillOpacity={pick.hour == null || pick.hour === h.hour ? 1 : 0.3} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {nowHour != null && <p className="mt-2 text-xs text-slate-500">The darker bar is the hour now.</p>}
              {data.otherDay > 0 && <p className="mt-2 text-xs text-slate-500">{money(data.otherDay)} dated this day was entered on another day and is not in the chart.</p>}
            </Card>
            <Card title="Where it came from" className="rise" style={{ animationDelay: '300ms' }} hint="Click a payment method to list only those payments below.">
              <div className="space-y-4">
                <Split title="How it was paid" total={t.collected} parts={METHODS.map(([m, label]) => [label, t.methods[m], m])} picked={pick.method} onPick={(m) => choose({ method: pick.method === m ? '' : m })} />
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
                { key: 'rate', label: 'Paid', align: 'right', render: (r) => <span className="inline-flex items-center gap-2">{r.rate != null && <GrowBar className="hidden h-1.5 w-16 sm:block" barClassName={rateBar(r.rate)} share={r.rate} />}<Rate v={r.rate} /></span> },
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

          <Payments key={`${data.date}-${f.branchId}-${f.officerId}`} rows={data.payments} hour={pick.hour} method={pick.method} onPick={(next) => setPick({ ...pick, ...next })} />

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

/** Parts of the day's total, each with a bar. With onPick, a part with money can be clicked (the third item of a part is its value). */
function Split({ title, total, parts, picked, onPick }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-slate-500">{title}</p>
      <dl className="space-y-1.5">
        {parts.map(([label, v, value], i) => {
          const share = total ? (v / total) * 100 : 0;
          const body = (
            <>
              <div className="flex justify-between text-sm">
                <dt className={cx('text-slate-600', picked === value && value && 'font-medium text-brand-700')}>{label}</dt>
                <dd className="tabular-nums text-slate-900">{v ? <CountUp value={v} format={money} /> : '—'}{v > 0 && <span className="text-slate-500"> · {Math.round(share)}%</span>}</dd>
              </div>
              <GrowBar className="mt-1 h-1" barClassName={picked === value && value ? 'bg-brand-700' : 'bg-brand-400'} share={share} delay={i * 80} />
            </>
          );
          return onPick && v > 0 ? (
            <button key={label} type="button" aria-pressed={picked === value} onClick={() => onPick(value)} className={cx('-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-1 text-left transition hover:bg-slate-50', picked === value && 'bg-brand-50 hover:bg-brand-50', picked && picked !== value && 'opacity-50')}>{body}</button>
          ) : (
            <div key={label} className={cx('py-1', onPick && picked && 'opacity-50')}>{body}</div>
          );
        })}
      </dl>
    </div>
  );
}

/** Total of a list of payments, and how many. */
const sumOf = (list) => list.reduce((a, r) => a + r.amount, 0);

function Payments({ rows, hour, method, onPick }) {
  const [f, setF] = useState({ by: '', q: '', branch: '' });
  const [all, setAll] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // Payments that arrive on a refresh flash once; the first list shown does not.
  const seen = useRef(null);
  const [fresh, setFresh] = useState(() => new Set());
  useEffect(() => {
    const keys = rows.map((r) => r.key);
    if (seen.current) {
      const added = keys.filter((k) => !seen.current.has(k));
      if (added.length) setFresh(new Set(added));
    }
    seen.current = new Set(keys);
  }, [rows]);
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
  const list = rows.filter((r) => (!f.branch || (r.branch ?? '—') === f.branch) && (!f.by || String(r.recordedById) === f.by) && (!method || r.method === method) && (hour == null || hourOf(r.recordedAt) === hour) && (!q || [r.customer, r.loanNo, r.receiptNo, r.reference].some((v) => v?.toLowerCase().includes(q))));
  const filtered = f.branch || f.by || method || hour != null || q;
  const total = sumOf(list);
  return (
    <Card
      id="payments"
      className="scroll-mt-4"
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
        <Field label="Method"><Select className="w-40" value={method} onChange={(e) => onPick({ method: e.target.value })} placeholder="All methods" options={METHODS.map(([value, label]) => ({ value, label }))} /></Field>
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <Input className="pl-9" placeholder="Customer, loan, receipt or reference" value={f.q} onChange={set('q')} />
        </div>
        {hour != null && <Button size="sm" variant="secondary" icon={X} onClick={() => onPick({ hour: null })} title="Show every hour">{hourLabel(hour)}–{hourLabel(hour + 1)}</Button>}
      </div>
      <Table
        dense
        rowKey="key"
        rowClassName={(r) => fresh.has(r.key) && 'flash-in'}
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
