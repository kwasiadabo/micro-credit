import { Link } from 'react-router-dom';
import { BookOpen, Calculator, FileSpreadsheet, ListOrdered, Scale as ScaleIcon, AlertTriangle, Landmark, ClipboardList, HandCoins, BarChart3, Banknote, CalendarClock, CalendarRange, CircleDollarSign, FileText, PieChart, Receipt, Scale, TrendingDown, UserCheck, Wallet } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { Loading, PageHeader } from '../../components/ui.jsx';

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
  'trial-balance': ScaleIcon, 'income-statement': Calculator, 'balance-sheet': FileSpreadsheet, 'general-ledger': BookOpen, 'day-book': ListOrdered,
};

function ReportCard({ r }) {
  const Icon = ICONS[r.key] ?? FileText;
  return (
    <Link to={`/reports/${r.key}`} className="card group flex gap-3 p-4 transition-colors hover:border-brand-200 hover:bg-brand-50/30">
      <div className={`h-fit rounded-lg p-2 ${r.key === 'defaulters' ? 'bg-rose-50 text-rose-600' : r.category === 'Accounting' ? 'bg-emerald-50 text-emerald-700' : 'bg-brand-50 text-brand-600'}`}>
        <Icon className="size-4" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900 group-hover:text-brand-700">{r.title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{r.description}</p>
      </div>
    </Link>
  );
}

/** All reports, grouped (lending, then accounting); `category` shows just one group. */
export default function ReportsPage({ category }) {
  const { data, isLoading } = useApi('reports', '/reports');
  if (isLoading) return <Loading />;
  const CATS = category === 'Accounting' ? ['Accounting', 'Tax & payroll', 'Bank of Ghana'] : ['Lending', 'Savings', 'Investments', 'Accounting', 'Tax & payroll', 'Bank of Ghana'];
  const groups = CATS.map((g) => [g, data.filter((r) => (r.category ?? 'Lending') === g)]).filter(([, rs]) => rs.length);
  return (
    <>
      <PageHeader
        title={category === 'Accounting' ? 'Financial reports' : 'Reports'}
        subtitle={category === 'Accounting' ? 'Trial balance, income statement, balance sheet, ledger statements and the day book. Each exports to PDF or Excel.' : 'Every report can be viewed on screen and exported to PDF or Excel.'}
      />
      <div className="space-y-6">
        {groups.map(([g, rs]) => (
          <section key={g}>
            {groups.length > 1 && <h2 className="mb-2 text-sm font-semibold text-slate-700">{g}</h2>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rs.map((r) => <ReportCard key={r.key} r={r} />)}</div>
          </section>
        ))}
      </div>
    </>
  );
}
