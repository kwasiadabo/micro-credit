import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Receipt, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { portfolioOnly } from '@mc/shared';
import { useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, dateDay, fullName, money, todayIso } from '../../lib/format.js';
import { Button, Card, Input, PageHeader, Pagination, Table, pageStart } from '../../components/ui.jsx';
import { RepayModal } from '../loans/LoanDetailPage.jsx';
import { useOpsSettings } from '../loans/LoanOps.jsx';

/**
 * Loan repayment: running loans only, within the user's reach (a loan officer sees only their own customers,
 * a branch's staff their branch). Find the customer, then Take payment: from the first due date on (the server
 * refuses it before then too); paying off a loan early is Settle early on the loan's page.
 */
/** Red when overdue, amber when due today, green when the next instalment is not yet due. */
const DUE_STYLE = {
  OVERDUE: { amount: 'text-rose-700', badge: 'bg-rose-50 text-rose-700 ring-rose-200' },
  DUE_TODAY: { amount: 'text-amber-700', badge: 'bg-amber-50 text-amber-800 ring-amber-200' },
  UPCOMING: { amount: 'text-emerald-700', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
};

function AmountDue({ due }) {
  if (!due) return '—';
  const st = DUE_STYLE[due.state];
  const label = due.state === 'OVERDUE' ? `Overdue · ${due.daysPastDue} day${due.daysPastDue === 1 ? '' : 's'}` : due.state === 'DUE_TODAY' ? 'Due today' : due.date ? `Due ${date(due.date)}` : 'Nothing due';
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className={`font-semibold tabular-nums ${st.amount}`}>{money(due.amount)}</span>
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${st.badge}`}>{label}</span>
    </div>
  );
}

export default function RepaymentPage() {
  const { user } = useAuth();
  const [p, setP] = useState({ page: 1, q: '', status: 'ACTIVE', withDue: 'true' });
  const { data, isFetching } = useList('loans', '/loans', p);
  const [loan, setLoan] = useState(null);
  const ops = useOpsSettings();
  const onlyWhenDue = ops.data?.repayments?.onlyWhenDue !== false;
  const portfolio = !!user && portfolioOnly(user);
  return (
    <>
      <PageHeader
        title="Loan repayment"
        subtitle={portfolio ? 'Your customers with a running loan. Find the customer, then take the payment.' : 'Customers with a running loan. Find the customer, then take the payment.'}
      />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Customer name, number, phone or loan no." value={p.q} onChange={(e) => setP((x) => ({ ...x, q: e.target.value, page: 1 }))} autoFocus />
          </div>
        </div>
        <Table
          startIndex={pageStart(data?.meta)}
          rows={data?.data}
          empty={isFetching ? 'Loading…' : p.q ? 'No running loan matches this search' : 'No running loans'}
          columns={[
            {
              key: 'customer',
              label: 'Customer',
              render: (l) => (
                <div>
                  <Link to={`/customers/${l.customer?.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{fullName(l.customer)}</Link>
                  <p className="text-xs text-slate-500">{l.customer?.customerNo} · {l.customer?.phone}</p>
                </div>
              ),
            },
            { key: 'loanNo', label: 'Loan', render: (l) => <Link to={`/loans/${l.id}`} className="text-brand-700 hover:underline">{l.loanNo}</Link> },
            { key: 'due', label: 'Amt due', align: 'right', render: (l) => <AmountDue due={l.due} /> },
            { key: 'totalOutstanding', label: 'Balance', align: 'right', emphasis: true, render: (l) => <span className="font-medium">{money(l.totalOutstanding)}</span> },
            {
              key: 'pay',
              label: '',
              align: 'right',
              render: (l) => (
                <span className="inline-flex items-center justify-end gap-1">
                  <Button size="sm" variant="ghost" icon={FileText} onClick={() => api.file(`/loans/${l.id}/statement`, undefined, { title: `Loan statement ${l.loanNo}` })} title={`Loan statement ${l.loanNo}: every payment and the balance`} aria-label={`Loan statement ${l.loanNo}`} />
                  {onlyWhenDue && l.due?.firstDate > todayIso()
                    ? <span className="text-xs text-slate-500">First payment {dateDay(l.due.firstDate)}</span>
                    : <Button size="sm" icon={Receipt} onClick={() => setLoan(l)}>Take payment</Button>}
                </span>
              ),
            },
          ]}
        />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
      {loan && <RepayModal open loan={loan} onClose={() => setLoan(null)} />}
    </>
  );
}
