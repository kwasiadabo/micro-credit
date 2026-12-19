import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, CircleDollarSign, ClipboardCheck, Landmark } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Card, Hint } from '../../components/ui.jsx';

const short = (minor) => {
  const v = minor / 100;
  return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : v.toFixed(0);
};
const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
const KIND = { INTEREST: 'Interest', MATURITY: 'Maturity', EARLY_CLOSE: 'Early closing' };
const AT_MATURITY = { PAYOUT: 'Pay out', ROLLOVER_PRINCIPAL: 'Roll over principal', ROLLOVER_ALL: 'Roll over all' };

/** Investments on the main dashboard: what is held, what needs doing, the next 30 days and six months of flows. */
export default function InvestmentsOverview({ past }) {
  const { data: d } = useApi('investment-dashboard', '/investments/dashboard', undefined, { refetchInterval: 60_000 });
  if (!d) return null;
  const waiting = d.pendingApproval + d.earlyClosePending + d.changePending;
  // A company not taking investments sees nothing here.
  if (!d.fundsHeld && !waiting && !d.payouts.count && !d.trend.some((m) => m.invested || m.paidOut)) return null;
  return (
    <section className="mt-6" aria-labelledby="dash-investments">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="dash-investments" className="text-lg font-semibold text-slate-900">Funding{past && <span className="ml-2 text-xs font-normal text-slate-500">as it is now</span>}</h2>
        <Link to="/investments" className="text-xs font-medium text-brand-600 hover:underline">Open facilities</Link>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile to="/investments" icon={Landmark} label="Funds held" value={money(d.fundsHeld)} sub={`${d.running} running · ${d.investors} funder${d.investors === 1 ? '' : 's'}`} hint="Funders' money the company holds now: running facilities, plus matured or closed ones not yet paid out." />
        <Tile to="/investments/payouts" icon={CircleDollarSign} label="Payouts due" value={money(d.payouts.amount)} sub={d.payouts.overdue ? `${d.payouts.count} due · ${d.payouts.overdue} overdue (${money(d.payouts.overdueAmount)})` : `${d.payouts.count} due · none overdue`} tone={d.payouts.overdue ? 'red' : undefined} hint="Interest, maturities and early closings due to funders and not yet paid; overdue means the due date has passed. Click to pay them." />
        <Tile to="/reports/investment-maturities" icon={CalendarClock} label="Maturing in 30 days" value={money(d.maturing30.principal)} sub={`${d.maturing30.count} facility${d.maturing30.count === 1 ? '' : 's'} · cash needed ${money(d.maturing30.cash)}`} hint="Principal of running facilities maturing in the next 30 days, and the cash needed to pay them after rollovers (principal and last interest for pay-outs, last interest for principal rollovers)." />
        <Tile to="/investments" icon={ClipboardCheck} label="Waiting for approval" value={waiting} sub={`${d.pendingApproval} new · ${d.earlyClosePending} early closing · ${d.changePending} change`} tone={waiting ? 'amber' : undefined} hint="New facilities, early closings and changes of what happens at maturity waiting for a manager or administrator (not the person who captured or asked)." />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Received vs paid out (6 months)" className="lg:col-span-2" hint="New money received from funders each month (rollovers not counted) against what was paid to them: interest after tax, principal returned and early closings.">
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={d.trend} margin={{ left: -10, right: 4 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={short} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v) => money(v)} labelFormatter={monthLabel} cursor={{ fill: '#f1f5f9' }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="invested" name="Received" fill="#012891" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="paidOut" name="Paid out" fill="#16a34a" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-slate-500">This month: interest {money(d.thisMonth.interest)}, tax withheld {money(d.thisMonth.wht)}, paid to funders {money(d.thisMonth.paid)}.</p>
        </Card>
        <div className="grid gap-4">
          <Card title="Payouts due" actions={<Link to="/investments/payouts" className="text-xs font-medium text-brand-600 hover:underline">All</Link>} bodyClassName="p-0">
            <List empty="Nothing due to funders." rows={d.duePayouts.map((p) => ({ key: p.id, to: `/investments/${p.investmentId}`, title: p.investor, sub: `${KIND[p.kind]} · ${p.investmentNo}`, right: money(p.net), note: date(p.dueDate), late: p.dueDate < d.asOf }))} />
          </Card>
          <Card title="Next maturities" actions={<Link to="/reports/investment-maturities" className="text-xs font-medium text-brand-600 hover:underline">Schedule</Link>} bodyClassName="p-0">
            <List empty="Nothing matures in the next 30 days." rows={d.nextMaturities.map((i) => ({ key: i.id, to: `/investments/${i.id}`, title: i.investor, sub: `${AT_MATURITY[i.instruction]} · ${i.investmentNo}`, right: money(i.amount), note: date(i.maturityDate) }))} />
          </Card>
        </div>
      </div>
    </section>
  );
}

function Tile({ to, icon: Icon, label, value, sub, tone, hint }) {
  const box = tone === 'red' ? 'bg-rose-50 text-rose-600' : tone === 'amber' ? 'bg-amber-50 text-amber-600' : 'bg-brand-50 text-brand-600';
  return (
    <Link to={to} className="card group/hint relative flex min-w-0 items-start gap-3 px-4 py-3 transition-colors hover:border-brand-200 hover:bg-brand-50/40">
      <div className={`shrink-0 rounded-lg p-2 ${box}`}><Icon className="size-4" /></div>
      <div className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className={`truncate text-base font-semibold tabular-nums leading-tight sm:text-lg ${tone === 'red' ? 'text-rose-700' : ''}`}>{value}</p>
        <p className="line-clamp-2 text-xs text-slate-500">{sub}</p>
      </div>
      {hint && <span className="ml-auto self-start"><Hint text={hint} /></span>}
    </Link>
  );
}

function List({ rows, empty }) {
  if (!rows.length) return <p className="px-4 py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((r) => (
        <li key={r.key}>
          <Link to={r.to} className="flex items-center justify-between gap-3 px-4 py-2 text-sm hover:bg-slate-50">
            <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{r.title}</span><span className="block truncate text-xs text-slate-500">{r.sub}</span></span>
            <span className="shrink-0 text-right"><span className="block tabular-nums">{r.right}</span><span className={`block text-xs ${r.late ? 'font-medium text-rose-600' : 'text-slate-500'}`}>{r.late ? `Overdue since ${r.note}` : r.note}</span></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
