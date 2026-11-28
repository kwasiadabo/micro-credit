import { Link } from 'react-router-dom';
import { AlertTriangle, Landmark, ClipboardList, HandCoins, BarChart3, Banknote, CalendarClock, CalendarRange, CircleDollarSign, FileText, PieChart, Receipt, Scale, TrendingDown, UserCheck, Wallet } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { Loading, PageHeader } from '../../components/ui.jsx';

const ICONS = {
  'payment-schedule': CalendarRange, defaulters: AlertTriangle, par: PieChart, arrears: TrendingDown, disbursements: Banknote,
  cheques: Landmark,
  'collection-sheet': ClipboardList,
  'officer-portfolio': UserCheck,
  'officer-collections': HandCoins,
  collections: Receipt, 'expected-vs-actual': Scale, portfolio: Wallet, income: CircleDollarSign,
  'upcoming-dues': CalendarClock, maturing: BarChart3, 'written-off': FileText, 'loan-statement': FileText,
};

export default function ReportsPage() {
  const { data, isLoading } = useApi('reports', '/reports');
  if (isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Reports" subtitle="Every report can be viewed on screen and exported to PDF or Excel." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.map((r) => {
          const Icon = ICONS[r.key] ?? FileText;
          return (
            <Link key={r.key} to={`/reports/${r.key}`} className="card group flex gap-3 p-4 transition-colors hover:border-brand-200 hover:bg-brand-50/30">
              <div className={`h-fit rounded-lg p-2 ${r.key === 'defaulters' ? 'bg-rose-50 text-rose-600' : 'bg-brand-50 text-brand-600'}`}>
                <Icon className="size-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 group-hover:text-brand-700">{r.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{r.description}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}
