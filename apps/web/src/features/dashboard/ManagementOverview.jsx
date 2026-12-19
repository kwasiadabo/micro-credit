import { companyWide } from '@mc/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, toOptions } from '../../lib/lookups.js';
import { date, money, pct } from '../../lib/format.js';
import { Badge, Card, ErrorBox, Hint, Loading, Select, Table, cx } from '../../components/ui.jsx';
import { GrowBar } from '../../components/motion.jsx';

// Validated with the dataviz palette checker (blue/orange categorical pair; one-hue ordinal ramp).
const SERIES = { collected: '#257de0', expected: '#f47230' };
const BUCKET_RAMP = ['#84b9f3', '#338ced', '#1b64be', '#0e3d7e'];
const PERIODS = [
  { value: 'month', label: 'This month', past: 'Month to date' },
  { value: 'last-month', label: 'Last month', past: 'Month before' },
  { value: 'quarter', label: 'This quarter', past: 'Quarter to date' },
  { value: 'year', label: 'This year', past: 'Year to date' },
];
const COMPARE = { month: 'same days last month', 'last-month': 'the month before', quarter: 'same span last quarter', year: 'same span last year' };

const short = (minor) => {
  const v = minor / 100;
  return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : v.toFixed(0);
};

function Delta({ value, goodWhenUp = true }) {
  if (value == null) return <span className="text-xs text-slate-400">no prior data</span>;
  const up = value > 0;
  const flat = value === 0;
  const good = flat ? null : up === goodWhenUp;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cx('inline-flex items-center gap-0.5 text-xs font-medium', good == null ? 'text-slate-500' : good ? 'text-emerald-700' : 'text-rose-700')}>
      <Icon className="size-3.5" aria-hidden="true" />
      {up ? '+' : ''}
      {value}%
    </span>
  );
}

function Kpi({ label, value, sub, delta, tone, hint }) {
  return (
    <div className={cx('card rise lift p-4', hint && 'group/hint relative')}>
      <p className="flex items-center gap-1 text-xs font-medium text-slate-500">{label}{hint && <Hint text={hint} />}</p>
      <p className={cx('mt-1.5 text-xl font-semibold tabular-nums tracking-tight', tone === 'red' ? 'text-rose-600' : 'text-slate-900')}>{value}</p>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
        {delta}
        {sub && <span>{sub}</span>}
      </div>
    </div>
  );
}

function RateBadge({ v }) {
  if (v == null) return <span className="text-slate-400">—</span>;
  return <Badge tone={v >= 90 ? 'green' : v >= 70 ? 'amber' : 'red'}>{pct(v)}</Badge>;
}

/** Horizontal share bars (single hue; the label + value carry identity, never colour alone). */
function ShareBars({ rows, valueKey = 'amount', format = money, color = SERIES.collected, extra }) {
  const max = Math.max(1, ...rows.map((r) => r[valueKey]));
  if (!rows.length) return <p className="text-sm text-slate-500">Nothing in this period.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={r.name ?? r.key}>
          <div className="mb-1 flex justify-between gap-3 text-xs">
            <span className="truncate text-slate-700">{r.name ?? r.label}</span>
            <span className="shrink-0 tabular-nums text-slate-900">{format(r[valueKey])}{extra?.(r)}</span>
          </div>
          <GrowBar share={(r[valueKey] / max) * 100} color={Array.isArray(color) ? color[i] : color} delay={i * 70} />
        </li>
      ))}
    </ul>
  );
}

function SectionTitle({ children, link }) {
  return (
    <div className="mt-8 mb-3 flex items-baseline justify-between">
      <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">{children}</h2>
      {link}
    </div>
  );
}

/** day: the day the period ends on (default today); the book, arrears and defaulters are as they stood then. */
export default function ManagementOverview({ day }) {
  const { user } = useAuth();
  const branches = useBranches();
  const [period, setPeriod] = useState('month');
  const [branchId, setBranchId] = useState('');
  const { data: d, isLoading, error } = useApi('overview', '/dashboard/overview', { period, branchId: branchId || undefined, date: day || undefined }, { placeholderData: (prev) => prev });
  const seeAll = companyWide(user);

  return (
    <section className="mt-8 border-t border-slate-200 pt-6" aria-labelledby="mgmt-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="mgmt-title" className="text-lg font-semibold tracking-tight">Management overview</h2>
          {d && <p className="text-sm text-slate-500">{date(d.from)} – {date(d.to)} · changes compared with {COMPARE[period]}{d.past && ' · officers, arrears and defaulters as they stood on the last day'}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {seeAll && <Select className="w-44 py-1.5" value={branchId} onChange={(e) => setBranchId(e.target.value)} placeholder="All branches" options={toOptions(branches.data)} aria-label="Branch" />}
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPeriod(p.value)}
                aria-pressed={period === p.value}
                className={cx('rounded-md px-3 py-1.5 text-xs font-medium transition', period === p.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700')}
              >
                {day ? p.past : p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <div className="mt-4"><ErrorBox error={error} /></div>}
      {isLoading || !d ? (
        <Loading />
      ) : (
        <>
          {/* Loans given */}
          <SectionTitle link={<Link to="/reports/disbursements" className="text-xs font-medium text-brand-600 hover:underline">Disbursements report</Link>}>Loans given</SectionTitle>
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="grid grid-cols-2 gap-3 lg:col-span-2">
              <Kpi label="Loans disbursed" hint="How many loans were paid out in the chosen period. The arrow compares with the same span before it; “was” gives the earlier figure." value={d.loansGiven.count} delta={<Delta value={d.loansGiven.countChange} />} sub={`was ${d.loansGiven.prevCount}`} />
              <Kpi label="Amount disbursed" hint="Principal paid out in the chosen period, compared with the same span before it." value={money(d.loansGiven.amount)} delta={<Delta value={d.loansGiven.amountChange} />} sub={`was ${money(d.loansGiven.prevAmount)}`} />
              <Kpi label="Average loan size" hint="Amount disbursed divided by the number of loans. Net paid out is what customers actually received after any fees deducted at payout." value={money(d.loansGiven.avg)} sub={`Net paid out ${money(d.loansGiven.net)}`} />
              <Kpi label="In the pipeline" hint="Applications waiting for approval plus approved loans waiting to be paid out, as of now." value={d.loansGiven.pending + d.loansGiven.awaitingDisbursement} sub={`${d.loansGiven.pending} to approve · ${d.loansGiven.awaitingDisbursement} to disburse`} />
            </div>
            <Card title="By product" hint="Where the period's lending went, largest first, with the number of loans for each product (and each branch for head office).">
              <ShareBars rows={d.loansGiven.byProduct} extra={(r) => <span className="text-slate-400"> · {r.count}</span>} />
              {seeAll && !branchId && d.loansGiven.byBranch.length > 1 && (
                <div className="mt-5 border-t border-slate-100 pt-4">
                  <p className="mb-2 text-xs font-medium text-slate-500">By branch</p>
                  <ShareBars rows={d.loansGiven.byBranch} extra={(r) => <span className="text-slate-400"> · {r.count}</span>} />
                </div>
              )}
            </Card>
          </div>

          {/* Collections */}
          <SectionTitle link={<Link to="/reports/officer-collections" className="text-xs font-medium text-brand-600 hover:underline">Collection performance report</Link>}>Collections</SectionTitle>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="Collection rate" hint="Of the instalments that fell due in the period (principal, interest and charges), the share paid by the end of the period. Red below 70%." value={pct(d.collections.rate)} sub={`${money(d.collections.collectedOnDue)} of ${money(d.collections.expected)} due`} tone={d.collections.rate < 70 ? 'red' : undefined} />
            <Kpi label="Paid on time" hint="Share of instalments due in the period that were paid in full on or before their due date." value={pct(d.collections.onTimeRate)} sub="of instalments due" />
            <Kpi label="Cash collected" hint="All repayments received in the period, whatever they paid for: this period's instalments, old arrears, penalties and payments in advance." value={money(d.collections.cash)} delta={<Delta value={d.collections.cashChange} />} sub={`was ${money(d.collections.prevCash)}`} />
            <Kpi label="Shortfall" hint="Due in the period but not paid: the amount due minus what was collected on it." value={money(d.collections.shortfall)} tone={d.collections.shortfall ? 'red' : undefined} sub="due but not paid" />
            <Kpi label="Arrears recovered" hint="Money received in the period that cleared instalments from earlier periods." value={money(d.collections.arrearsRecovered)} sub="from earlier periods" />
          </div>
          <Card title={`Expected vs collected, ${d.collections.granularity === 'month' ? 'by month' : 'by day'}`} className="mt-3" hint="Day by day (month by month for a quarter or year): the orange line is what fell due, the blue bars what was received. Bars under the line are days of shortfall.">
            <div className="h-64">
              <ResponsiveContainer>
                <ComposedChart data={d.collections.series} margin={{ left: -6, right: 8, top: 4 }} barCategoryGap="20%">
                  <CartesianGrid vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tickFormatter={(v) => (v.length === 7 ? new Date(`${v}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) : String(Number(v.slice(8))))}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={8}
                  />
                  <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={48} />
                  <Tooltip formatter={(v, n) => [money(v), n]} labelFormatter={(v) => (v.length === 7 ? date(`${v}-01`).replace(/^\S+ /, '') : date(v))} cursor={{ fill: '#f1f5f9' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="collected" name="Collected" fill={SERIES.collected} radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={800} />
                  <Line dataKey="expected" name="Due (instalments)" stroke={SERIES.expected} strokeWidth={2} dot={d.collections.series.length <= 12 ? { r: 4, strokeWidth: 2, fill: '#fff' } : false} activeDot={{ r: 5 }} type="monotone" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Officers */}
          <SectionTitle link={<Link to="/reports/officer-portfolio" className="text-xs font-medium text-brand-600 hover:underline">Portfolio performance report</Link>}>Loan officer performance</SectionTitle>
          <Card bodyClassName="p-0" title="Officers" hint="Each officer's running loans and principal still owed, what they disbursed and collected in the period, their collection rate (green 90%+, amber 70–89%, red below 70%), share paid on time, arrears now, PAR over 30 days (bold red above 10%) and loans past the default threshold.">
            <Table
              rowKey="officer"
              rows={d.officers}
              columns={[
                { key: 'officer', label: 'Officer', render: (o) => <span className="font-medium">{o.officer}</span> },
                { key: 'activeLoans', label: 'Active loans', align: 'right' },
                {
                  key: 'portfolio',
                  label: 'Principal o/s',
                  align: 'right',
                  emphasis: true,
                  render: (o) => {
                    const max = Math.max(1, ...d.officers.map((x) => x.portfolio));
                    return (
                      <div className="flex items-center justify-end gap-2">
                        <GrowBar className="hidden h-1.5 w-20 sm:block" share={(o.portfolio / max) * 100} color={SERIES.collected} />
                        {money(o.portfolio)}
                      </div>
                    );
                  },
                },
                { key: 'disbursed', label: 'Given this period', align: 'right', render: (o) => <span>{money(o.disbursed)} <span className="text-xs text-slate-400">({o.disbursedCount})</span></span> },
                { key: 'collected', label: 'Collected', align: 'right', render: (o) => money(o.collected) },
                { key: 'collectionRate', label: 'Collection rate', align: 'right', render: (o) => <RateBadge v={o.collectionRate} /> },
                { key: 'onTimeRate', label: 'On time', align: 'right', render: (o) => (o.onTimeRate == null ? '—' : pct(o.onTimeRate)) },
                { key: 'arrears', label: 'Arrears', align: 'right', render: (o) => (o.arrears ? <span className="text-rose-600">{money(o.arrears)}</span> : '—') },
                { key: 'par30', label: 'PAR>30', align: 'right', render: (o) => <span className={o.par30 > 10 ? 'font-semibold text-rose-600' : ''}>{pct(o.par30)}</span> },
                { key: 'defaulters', label: 'Defaulters', align: 'right', render: (o) => o.defaulters || '—' },
              ]}
              empty={<p className="py-8 text-center text-sm text-slate-500">No officer activity yet.</p>}
            />
          </Card>

          {/* Arrears & defaulters */}
          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <Card title="Arrears" hint="Everything overdue now, how many loans, and overdue principal as a share of the portfolio. The bars split arrears by days late; Largest arrears lists the five loans owing the most (click one to open it)." actions={<Link to="/arrears" className="text-xs font-medium text-brand-600 hover:underline">Arrears list</Link>}>
              <div className="mb-4 grid grid-cols-3 gap-3">
                <div><p className="text-xs text-slate-500">Total arrears</p><p className="text-lg font-semibold tabular-nums text-rose-600">{money(d.arrears.amount)}</p></div>
                <div><p className="text-xs text-slate-500">Loans</p><p className="text-lg font-semibold tabular-nums">{d.arrears.loans}</p></div>
                <div><p className="text-xs text-slate-500">Principal in arrears</p><p className="text-lg font-semibold tabular-nums">{pct(d.arrears.shareOfPortfolio)}</p><p className="text-[11px] text-slate-400">of portfolio</p></div>
              </div>
              <ShareBars rows={d.arrears.buckets} valueKey="arrears" color={BUCKET_RAMP} extra={(r) => <span className="text-slate-400"> · {r.loans} loan{r.loans === 1 ? '' : 's'}</span>} />
              <TopList title="Largest arrears" rows={d.arrears.top} />
            </Card>
            <Card title="Defaulters" hint="Loans past their product's default threshold, the full balance still owed on them, and how many became defaulters in the period. Longest overdue lists the five behind the longest." actions={<Link to="/reports/defaulters" className="text-xs font-medium text-brand-600 hover:underline">Defaulters list</Link>}>
              <div className="mb-4 grid grid-cols-3 gap-3">
                <div><p className="text-xs text-slate-500">Defaulters</p><p className="text-lg font-semibold tabular-nums text-rose-600">{d.defaulters.count}</p></div>
                <div><p className="text-xs text-slate-500">Balance at risk</p><p className="text-lg font-semibold tabular-nums">{money(d.defaulters.outstanding)}</p></div>
                <div><p className="text-xs text-slate-500">New this period</p><p className="text-lg font-semibold tabular-nums">{d.defaulters.newInPeriod}</p></div>
              </div>
              <TopList title="Longest overdue" rows={d.defaulters.top} />
            </Card>
          </div>
        </>
      )}
    </section>
  );
}

function TopList({ title, rows }) {
  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <p className="mb-2 text-xs font-medium text-slate-500">{title}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">None.</p>
      ) : (
        <ol className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <li key={r.loanId} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-4 text-right text-xs text-slate-400">{i + 1}</span>
              <Link to={`/loans/${r.loanId}`} className="min-w-0 flex-1 truncate hover:text-brand-700 hover:underline">
                <span className="font-medium">{r.customer}</span> <span className="text-xs text-slate-400">{r.loanNo} · {r.officer}</span>
              </Link>
              <Badge tone={r.daysPastDue > 60 ? 'red' : 'amber'}>{r.daysPastDue}d</Badge>
              <span className="w-24 text-right tabular-nums text-rose-600">{money(r.arrears)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
