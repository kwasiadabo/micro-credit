import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, Calculator, FileSpreadsheet, ListOrdered, Scale as ScaleIcon, AlertTriangle, Landmark, Search, X, ClipboardList, HandCoins, BarChart3, Banknote, CalendarClock, CalendarRange, CircleDollarSign, FileText, PieChart, Receipt, Scale, TrendingDown, UserCheck, Wallet } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { Input, Loading, PageHeader, cx } from '../../components/ui.jsx';

const ICONS = {
  'payment-schedule': CalendarRange, defaulters: AlertTriangle, par: PieChart, arrears: TrendingDown, disbursements: Banknote,
  cheques: Landmark,
  'cash-collateral': Wallet,
  'customer-balances': Wallet,
  'customer-loan-balances': HandCoins,
  'customer-statement': FileText,
  'customer-loan-payments': Receipt,
  'collection-sheet': ClipboardList,
  'officer-portfolio': UserCheck,
  'officer-collections': HandCoins,
  collections: Receipt, 'expected-vs-actual': Scale, portfolio: Wallet, income: CircleDollarSign,
  'upcoming-dues': CalendarClock, maturing: BarChart3, 'written-off': FileText, 'loan-statement': FileText,
  'trial-balance': ScaleIcon, 'income-statement': Calculator, 'balance-sheet': FileSpreadsheet, 'cash-flow': FileSpreadsheet, 'sector-concentration': FileSpreadsheet, 'aml-activity': FileSpreadsheet, 'general-ledger': BookOpen, 'day-book': ListOrdered,
};

function ReportCard({ r }) {
  const Icon = ICONS[r.key] ?? FileText;
  return (
    <Link to={`/reports/${r.key}`} className="card group flex gap-3 p-4 transition-colors hover:border-brand-200 hover:bg-brand-50/30">
      <div className={`h-fit rounded-lg p-2 ${r.key === 'defaulters' ? 'bg-rose-50 text-rose-600' : r.category === 'Accounting' ? 'bg-emerald-50 text-emerald-700' : r.category === 'Expenses' ? 'bg-amber-50 text-amber-700' : 'bg-brand-50 text-brand-600'}`}>
        <Icon className="size-4" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900 group-hover:text-brand-700">{r.title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{r.description}</p>
      </div>
    </Link>
  );
}

/** Every word typed must appear in the report's name: "loan bal" finds "Customer loan balances". */
const matches = (r, q) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => r.title.toLowerCase().includes(w));

/**
 * All reports, grouped (lending, savings, investments, then accounting); `category` shows just the accounting
 * groups. Pick a group to see only it, and type part of a report's name to find it. Both stay in the address.
 */
export default function ReportsPage({ category }) {
  const { data, isLoading } = useApi('reports', '/reports');
  const [sp, setSp] = useSearchParams();
  // Held here and copied to the address, so quick changes (a group, then typing) never undo each other.
  // Remembered for the session, so "← Reports" on a report comes back to the same view.
  const memoryKey = `reports-view-${category ?? 'all'}`;
  const [view, setView] = useState(() => {
    if (sp.has('q') || sp.has('group')) return { q: sp.get('q') ?? '', group: sp.get('group') ?? '' };
    try { return { q: '', group: '', ...JSON.parse(sessionStorage.getItem(memoryKey) ?? '{}') }; } catch { return { q: '', group: '' }; }
  });
  const { q, group: pick } = view;
  const setParam = (k, v) => setView((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    setSp(Object.fromEntries(Object.entries(view).filter(([, v]) => v)), { replace: true });
    try { sessionStorage.setItem(memoryKey, JSON.stringify(view)); } catch { /* private mode: not remembered */ }
  }, [view, setSp, memoryKey]);
  if (isLoading) return <Loading />;
  const CATS = category === 'Accounting' ? ['Accounting', 'Expenses', 'Tax & payroll', 'Bank of Ghana'] : ['Lending', 'Savings', 'Investments', 'Expenses', 'Accounting', 'Tax & payroll', 'Bank of Ghana'];
  const all = CATS.map((g) => [g, data.filter((r) => (r.category ?? 'Lending') === g)]).filter(([, rs]) => rs.length);
  const groups = all.filter(([g]) => !pick || g === pick).map(([g, rs]) => [g, rs.filter((r) => matches(r, q))]).filter(([, rs]) => rs.length);
  const found = groups.reduce((t, [, rs]) => t + rs.length, 0);
  return (
    <>
      <PageHeader
        title={category === 'Accounting' ? 'Financial reports' : 'Reports'}
        subtitle={category === 'Accounting' ? 'Trial balance, income statement, balance sheet, ledger statements and the day book. Each exports to PDF or Excel.' : 'Every report can be viewed on screen and exported to PDF or Excel.'}
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <Input className="pr-9 pl-9" placeholder="Find a report by name" value={q} onChange={(e) => setParam('q', e.target.value)} aria-label="Find a report by name" />
          {q && <button type="button" className="absolute top-2 right-2 rounded p-1 text-slate-400 hover:text-slate-600" onClick={() => setParam('q', '')} aria-label="Clear search"><X className="size-4" /></button>}
        </div>
        {all.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Report group">
            {[['', 'All', data.filter((r) => CATS.includes(r.category ?? 'Lending')).length], ...all.map(([g, rs]) => [g, g, rs.length])].map(([value, label, n]) => (
              <button
                key={label}
                type="button"
                aria-pressed={pick === value}
                onClick={() => setParam('group', value)}
                className={cx('rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors', pick === value ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}
              >
                {label} <span className={pick === value ? 'text-brand-100' : 'text-slate-400'}>{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {!found && <p className="py-10 text-center text-sm text-slate-500">No report{pick ? ` in ${pick}` : ''} is called “{q}”. <button type="button" className="text-brand-700 hover:underline" onClick={() => setView({ q: '', group: '' })}>Show all reports</button></p>}
      <div className="space-y-6">
        {groups.map(([g, rs]) => (
          <section key={g}>
            {(groups.length > 1 || pick) && <h2 className="mb-2 text-sm font-semibold text-slate-700">{g}</h2>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rs.map((r) => <ReportCard key={r.key} r={r} />)}</div>
          </section>
        ))}
      </div>
    </>
  );
}
