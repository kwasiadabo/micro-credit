import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Banknote, CalendarClock, ClipboardCheck, HandCoins, TrendingUp, Users, Wallet } from 'lucide-react';
import { PAR_BUCKETS, portfolioOnly } from '@mc/shared';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, money, pct } from '../../lib/format.js';
import { Card, Loading, PageHeader, Stat, ErrorBox } from '../../components/ui.jsx';
import { VendorBillBanner } from '../vendor/VendorPage.jsx';
import { PayrollBanner } from '../finance/PayrollPage.jsx';
import ManagementOverview from './ManagementOverview.jsx';

const short = (minor) => {
  const v = minor / 100;
  return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : v.toFixed(0);
};
const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });

export default function DashboardPage() {
  const { user, can } = useAuth();
  const { data, isLoading, error } = useApi('dashboard', '/dashboard');
  const today = useApi('collections', '/collections');
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;

  const parTotal = Object.values(data.parBuckets).reduce((a, b) => a + b, 0);
  const c = today.data?.totals;

  return (
    <>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}`}
        subtitle={`Portfolio position as of ${date(data.asOf)}${data.lastEodDate ? ` · last end-of-day run ${date(data.lastEodDate)}` : ' · end of day has not run yet'}`}
      />
      <VendorBillBanner />
      <PayrollBanner />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Outstanding portfolio" value={money(data.portfolio)} sub={`${data.activeLoans} active loans`} icon={Wallet} />
        <Stat label="PAR > 30 days" value={pct(data.par30Pct)} tone={data.par30Pct > 5 ? 'red' : 'green'} sub={`Arrears ${money(data.arrears)}`} icon={AlertTriangle} />
        <Link to="/collections" className="block transition-opacity hover:opacity-90">
          <Stat
            label={portfolioOnly(user) ? 'My collections today' : 'To collect today'}
            value={c ? money(c.toCollect) : '…'}
            sub={c ? `Collected ${money(c.collected)} · ${c.customers} customer${c.customers === 1 ? '' : 's'}` : undefined}
            icon={CalendarClock}
          />
        </Link>
        <Stat label="Disbursed this month" value={money(data.disbursedThisMonth)} sub={`${data.disbursedThisMonthCount} loans`} icon={Banknote} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <QuickLink to="/approvals" icon={ClipboardCheck} label="Pending approval" value={data.pendingApprovals} />
        <QuickLink to="/approvals" icon={HandCoins} label="Awaiting disbursement" value={data.awaitingDisbursement} />
        <QuickLink wide to="/arrears" icon={AlertTriangle} label={`In arrears · ${data.defaulters} defaulter${data.defaulters === 1 ? '' : 's'}`} value={money(data.arrears)} tone="red" />
        <QuickLink to="/customers" icon={Users} label="Customers" value={data.customers} />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card title="Disbursements vs collections (6 months)" className="lg:col-span-2">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={data.trend} margin={{ left: -10, right: 4 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={short} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v) => money(v)} labelFormatter={monthLabel} cursor={{ fill: '#f1f5f9' }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="disbursed" name="Disbursed" fill="#257de0" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="collected" name="Collected" fill="#f47230" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Portfolio quality" actions={<Link to="/reports/par" className="text-xs font-medium text-brand-600 hover:underline">PAR report</Link>}>
          <div className="space-y-3">
            {PAR_BUCKETS.map((b, i) => {
              const v = data.parBuckets[b.key] ?? 0;
              const share = parTotal ? (v / parTotal) * 100 : 0;
              const colors = ['bg-emerald-500', 'bg-amber-400', 'bg-orange-500', 'bg-rose-500', 'bg-rose-700'];
              return (
                <div key={b.key}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-600">{b.label}</span>
                    <span className="tabular-nums text-slate-900">
                      {money(v)} <span className="text-slate-400">· {share.toFixed(1)}%</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div className={`h-2 rounded-full ${colors[i]}`} style={{ width: `${share}%` }} />
                  </div>
                </div>
              );
            })}
            <p className="flex items-center gap-1.5 pt-1 text-xs text-slate-500">
              <TrendingUp className="size-3.5" /> Total outstanding incl. interest {money(data.totalOutstanding)}
            </p>
          </div>
        </Card>
      </div>
      {can('performance.view') && <ManagementOverview />}
    </>
  );
}

function QuickLink({ to, icon: Icon, label, value, tone, wide }) {
  return (
    <Link to={to} className={`card flex min-w-0 items-center gap-3 px-4 py-3 transition-colors hover:border-brand-200 hover:bg-brand-50/40 ${wide ? 'max-sm:col-span-2' : ''}`}>
      <div className={`shrink-0 rounded-lg p-2 ${tone === 'red' ? 'bg-rose-50 text-rose-600' : 'bg-brand-50 text-brand-600'}`}>
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-base font-semibold tabular-nums leading-tight sm:text-lg">{value}</p>
        <p className="line-clamp-2 text-xs text-slate-500">{label}</p>
      </div>
    </Link>
  );
}
