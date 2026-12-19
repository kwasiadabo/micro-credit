import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Banknote, CalendarClock, ChevronLeft, ChevronRight, ClipboardCheck, HandCoins, History, TrendingUp, Users, Wallet } from 'lucide-react';
import { PAR_BUCKETS, addDays, portfolioOnly } from '@mc/shared';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, money, pct, todayIso } from '../../lib/format.js';
import { Button, Card, Hint, Input, Loading, PageHeader, Spinner, Stat, ErrorBox, cx } from '../../components/ui.jsx';
import { CountUp, GrowBar, Rise } from '../../components/motion.jsx';
import { VendorDueCard } from '../vendor/VendorPage.jsx';
import { PayrollBanner } from '../finance/PayrollPage.jsx';
import ManagementOverview from './ManagementOverview.jsx';
import InvestmentsOverview from './InvestmentsOverview.jsx';
import DefaultersCard from './DefaultersCard.jsx';
import { AccountsBanner, MyAccountsBanner } from '../collections/DailyAccountsPage.jsx';

const short = (minor) => {
  const v = minor / 100;
  return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : v.toFixed(0);
};
const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });

export default function DashboardPage() {
  const { can } = useAuth();
  // Running the system only (IT administrator): no customer or money figures.
  if (!can('business.view')) return <SystemHome />;
  return <BusinessDashboard />;
}

function SystemHome() {
  const { user, can } = useAuth();
  const links = [['/admin/users', 'Users', 'users.manage'], ['/admin/roles', 'Roles', 'roles.manage'], ['/admin/branches', 'Branches', 'branches.manage'], ['/admin/backups', 'Backups', 'backups.manage'], ['/admin/eod', 'End of day', 'eod.run'], ['/admin/audit', 'Audit log', 'audit.view']].filter(([, , p]) => can(p));
  return (
    <>
      <PageHeader title={`Welcome, ${user.name.split(' ')[0]}`} subtitle="Your role runs the system. Customer and money records are not part of it." />
      <div className="grid gap-3 sm:grid-cols-3">
        {links.map(([to, label]) => <Link key={to} to={to} className="rounded-xl bg-white p-4 font-semibold text-brand-700 ring-1 ring-slate-200 hover:ring-brand-300">{label}</Link>)}
      </div>
    </>
  );
}

function BusinessDashboard() {
  const { user, can } = useAuth();
  // The day shown: today unless one is chosen (kept in the address, so Back and a shared link keep it).
  const [params, setParams] = useSearchParams();
  const now = todayIso();
  const day = params.get('date') && params.get('date') < now ? params.get('date') : now;
  const past = day < now;
  const setDay = (d) => setParams(d && d < now ? { date: d } : {}, { replace: true });
  const keep = { placeholderData: (prev) => prev };
  const { data, isLoading, isFetching, error } = useApi('dashboard', '/dashboard', past ? { date: day } : undefined, keep);
  const today = useApi('collections', '/collections', past ? { date: day } : undefined, keep);
  if (isLoading) return <Loading />;
  if (error && !data) return <ErrorBox error={error} />;
  const monthName = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });

  const parTotal = Object.values(data.parBuckets).reduce((a, b) => a + b, 0);
  const c = today.data?.totals;
  const collectedShare = c?.toCollect ? Math.min(100, (c.collected / c.toCollect) * 100) : null;

  return (
    <>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}`}
        subtitle={past ? `As it stood at the end of ${date(day)}` : `Portfolio position as of ${date(data.asOf)}${data.lastEodDate ? ` · last end-of-day run ${date(data.lastEodDate)}` : ' · end of day has not run yet'}`}
        actions={<DayPicker day={day} now={now} onChange={setDay} busy={isFetching || today.isFetching} />}
      />
      {error && <div className="mb-3"><ErrorBox error={error} /></div>}
      {past && (
        <div className="rise mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <History className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">Showing <b>{date(day)}</b>: loans, arrears and collections as they stood at the end of that day. Unpaid penalties are left out of that day's arrears. Alerts and funding are as they are now.</span>
          <button type="button" onClick={() => setDay(null)} className="font-medium text-amber-900 underline hover:no-underline">Back to today</button>
        </div>
      )}
      <VendorDueCard />
      <PayrollBanner />
      <AccountsBanner />
      <MyAccountsBanner />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat className="rise lift" style={{ animationDelay: '0ms' }} label="Outstanding portfolio" value={<CountUp value={data.portfolio} format={money} />} sub={<><CountUp value={data.activeLoans} /> active loans</>} icon={Wallet} hint="Principal still owed on all running loans (interest not included), with the number of active loans. This is the money the company has out with customers." />
        <Stat className="rise lift" style={{ animationDelay: '60ms' }} label="PAR > 30 days" value={<CountUp value={data.par30Pct} format={pct} decimals={2} />} tone={data.par30Pct > 5 ? 'red' : 'green'} sub={`Arrears ${money(data.arrears)}`} icon={AlertTriangle} hint="Portfolio at risk: the share of outstanding principal on loans more than 30 days late. Green at 5% or less, red above 5%. Below it: total arrears (overdue principal, interest, charges and penalties)." />
        <Link to="/collections" className="rise block" style={{ animationDelay: '120ms' }}>
          <Stat
            className="lift h-full"
            label={past ? `To collect on ${date(day)}` : portfolioOnly(user) ? 'My collections today' : 'To collect today'}
            value={c ? <CountUp value={c.toCollect} format={money} /> : '…'}
            sub={c ? `Collected ${money(c.collected)} · ${c.customers} customer${c.customers === 1 ? '' : 's'}` : undefined}
            icon={CalendarClock}
            hint="What customers should pay today: instalments due today plus arrears carried from earlier. Below it: how much has been collected today and how many customers owe. The bar fills as the day's money comes in. Click to open Collections."
          >
            {collectedShare != null && <GrowBar className="mt-2 h-1.5" barClassName="bg-emerald-500" share={collectedShare} title={`${Math.round(collectedShare)}% collected`} />}
          </Stat>
        </Link>
        <Stat className="rise lift" style={{ animationDelay: '180ms' }} label={past ? `Disbursed in ${monthName}` : 'Disbursed this month'} value={<CountUp value={data.disbursedThisMonth} format={money} />} sub={<><CountUp value={data.disbursedThisMonthCount} /> loans{past && ` by ${date(day)}`}</>} icon={Banknote} hint="Principal paid out to customers since the 1st of this month, and the number of loans." />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <QuickLink i={4} to="/approvals" icon={ClipboardCheck} label="Pending approval" value={<CountUp value={data.pendingApprovals} />} hint="Loan applications waiting for a decision. Click to open Approvals & disbursement." />
        <QuickLink i={5} to="/approvals" icon={HandCoins} label="Awaiting disbursement" value={<CountUp value={data.awaitingDisbursement} />} hint="Loans approved but not yet paid out to the customer." />
        <QuickLink i={6} wide to="/arrears" icon={AlertTriangle} label={`In arrears · ${data.defaulters} defaulter${data.defaulters === 1 ? '' : 's'}`} value={<CountUp value={data.arrears} format={money} />} tone="red" hint="Everything overdue on running loans now, and how many loans have reached their product's default threshold (e.g. 30 days late). Click to open the Arrears list." />
        <QuickLink i={7} to="/customers" icon={Users} label="Customers" value={<CountUp value={data.customers} />} hint="Customers registered within your reach (your portfolio, your branch or the whole company). Click to open Customers." />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <TrendCard trend={data.trend} />
        <Card className="rise" style={{ animationDelay: '360ms' }} title="Portfolio quality" hint="Principal outstanding split by days late: Current, 1–30, 31–60, 61–90 and over 90 days, with each one's share. A healthy book has nearly everything in Current. Below: the total still owed including interest." actions={<Link to="/reports/par" className="text-xs font-medium text-brand-600 hover:underline">PAR report</Link>}>
          <div className="space-y-3">
            <ParBuckets buckets={data.parBuckets} total={parTotal} />
            <p className="flex items-center gap-1.5 pt-1 text-xs text-slate-500">
              <TrendingUp className="size-3.5" /> Total outstanding incl. interest {money(data.totalOutstanding)}
            </p>
          </div>
        </Card>
      </div>
      {can('reports.view') && <DefaultersCard day={past ? day : null} rows={past ? data.defaultersList : undefined} />}
      {can('investments.view') && <InvestmentsOverview past={past} />}
      {can('performance.view') && <ManagementOverview day={past ? day : null} />}
    </>
  );
}

/** Choose the day the dashboard shows: the arrows step a day, the box picks any day up to today. */
function DayPicker({ day, now, onChange, busy }) {
  return (
    <div className="flex items-center gap-1.5">
      {busy && <Spinner className="size-4" />}
      <Button variant="secondary" size="sm" icon={ChevronLeft} onClick={() => onChange(addDays(day, -1))} aria-label="Previous day" title="Previous day" />
      <Input type="date" aria-label="Day shown" className="w-40 py-1.5" max={now} value={day} onChange={(e) => e.target.value && onChange(e.target.value)} />
      <Button variant="secondary" size="sm" icon={ChevronRight} onClick={() => onChange(addDays(day, 1))} disabled={day >= now} aria-label="Next day" title="Next day" />
      {day < now && <Button size="sm" onClick={() => onChange(null)}>Today</Button>}
    </div>
  );
}

function QuickLink({ to, icon: Icon, label, value, tone, wide, hint, i = 0 }) {
  return (
    <Link to={to} style={{ animationDelay: `${i * 60}ms` }} className={`card rise lift group/hint relative flex min-w-0 items-center gap-3 px-4 py-3 hover:border-brand-200 hover:bg-brand-50/40 ${wide ? 'max-sm:col-span-2' : ''}`}>
      <div className={`shrink-0 rounded-lg p-2 ${tone === 'red' ? 'bg-rose-50 text-rose-600' : 'bg-brand-50 text-brand-600'}`}>
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-base font-semibold tabular-nums leading-tight sm:text-lg">{value}</p>
        <p className="line-clamp-2 text-xs text-slate-500">{label}</p>
      </div>
      {hint && <span className="ml-auto self-start"><Hint text={hint} /></span>}
    </Link>
  );
}

const SERIES = [['disbursed', 'Disbursed', '#257de0'], ['collected', 'Collected', '#f47230']];

/** Six months of lending against collections. Click a series in the key to hide or show it; point at a month to compare. */
function TrendCard({ trend }) {
  const [hidden, setHidden] = useState({});
  const [active, setActive] = useState(null);
  const m = active == null ? trend[trend.length - 1] : trend[active];
  const net = m ? m.disbursed - m.collected : 0;
  return (
    <Card className="rise lg:col-span-2" style={{ animationDelay: '300ms' }} title="Disbursements vs collections (6 months)" hint="For each of the last six months: principal paid out (blue) and repayments received (orange). Collections steadily below disbursements means the book is growing; a sudden drop in collections is an early warning. Click Disbursed or Collected to hide or show it; point at a month for its figures.">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="group" aria-label="Series">
          {SERIES.map(([key, label, color]) => (
            <button
              key={key}
              type="button"
              aria-pressed={!hidden[key]}
              onClick={() => setHidden((h) => ({ ...h, [key]: !h[key] }))}
              className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition', hidden[key] ? 'text-slate-400 ring-slate-200' : 'bg-slate-50 text-slate-700 ring-slate-300 hover:bg-slate-100')}
            >
              <span className="size-2 rounded-full transition" style={{ background: hidden[key] ? '#cbd5e1' : color }} />
              {label}
            </button>
          ))}
        </div>
        {m && (
          <p className="text-xs text-slate-500">
            <span className="font-medium text-slate-700">{new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</span>
            {' · '}out <CountUp value={m.disbursed} format={money} />, in <CountUp value={m.collected} format={money} />
            {' · '}{net === 0 ? <span>no change in the book</span> : <span className={net > 0 ? 'text-brand-700' : 'text-emerald-700'}>{net > 0 ? 'book grew' : 'book shrank'} by <CountUp value={Math.abs(net)} format={money} /></span>}
          </p>
        )}
      </div>
      <div className="h-64">
        <ResponsiveContainer>
          <BarChart data={trend} margin={{ left: -10, right: 4 }} onMouseMove={(s) => s?.activeTooltipIndex != null && setActive(Number(s.activeTooltipIndex))} onMouseLeave={() => setActive(null)}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={short} domain={[0, (max) => Math.max(max, 100000)]} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <Tooltip formatter={(v) => money(v)} labelFormatter={monthLabel} cursor={{ fill: '#f1f5f9' }} />
            {SERIES.map(([key, label, color]) => !hidden[key] && (
              <Bar key={key} dataKey={key} name={label} fill={color} radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={800} animationEasing="ease-out">
                {trend.map((_, i) => <Cell key={i} fillOpacity={active == null || active === i ? 1 : 0.35} />)}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

const PAR_COLORS = ['bg-emerald-500', 'bg-amber-400', 'bg-orange-500', 'bg-rose-500', 'bg-rose-700'];

/** Principal by days late. Bars grow in one after another; pointing at one brings it forward. */
function ParBuckets({ buckets, total }) {
  const [hover, setHover] = useState(null);
  return PAR_BUCKETS.map((b, i) => {
    const v = buckets[b.key] ?? 0;
    const share = total ? (v / total) * 100 : 0;
    return (
      <div
        key={b.key}
        onMouseEnter={() => setHover(b.key)}
        onMouseLeave={() => setHover(null)}
        className={cx('-mx-2 rounded-lg px-2 py-1 transition', hover === b.key ? 'bg-slate-50' : hover ? 'opacity-50' : '')}
      >
        <div className="mb-1 flex justify-between text-xs">
          <span className={cx('text-slate-600', hover === b.key && 'font-medium text-slate-900')}>{b.label}</span>
          <span className="tabular-nums text-slate-900">
            <CountUp value={v} format={money} /> <span className="text-slate-400">· <CountUp value={share} decimals={1} format={(x) => `${x.toFixed(1)}%`} /></span>
          </span>
        </div>
        <GrowBar share={share} barClassName={PAR_COLORS[i]} className={hover === b.key ? 'h-3' : 'h-2'} delay={i * 90} />
      </div>
    );
  });
}
