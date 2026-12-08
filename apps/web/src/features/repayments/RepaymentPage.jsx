import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt, Search } from 'lucide-react';
import { portfolioOnly } from '@mc/shared';
import { useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, fullName, money } from '../../lib/format.js';
import { Button, Card, Input, PageHeader, Pagination, Table, pageStart } from '../../components/ui.jsx';
import { RepayModal } from '../loans/LoanDetailPage.jsx';

/**
 * Loan repayment: running loans only, within the user's reach (a loan officer sees only their own customers,
 * a branch's staff their branch). Find the customer, then Take payment.
 */
export default function RepaymentPage() {
  const { user } = useAuth();
  const [p, setP] = useState({ page: 1, q: '', status: 'ACTIVE' });
  const { data, isFetching } = useList('loans', '/loans', p);
  const [loan, setLoan] = useState(null);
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
            { key: 'nextDueDate', label: 'Next due', render: (l) => (l.nextDueDate ? date(l.nextDueDate) : '—') },
            { key: 'arrearsAmount', label: 'Overdue', align: 'right', render: (l) => (l.arrearsAmount > 0 ? <span className="font-medium text-rose-700">{money(l.arrearsAmount)}</span> : money(0)) },
            { key: 'daysPastDue', label: 'Days late', align: 'right', render: (l) => l.daysPastDue || '—' },
            { key: 'totalOutstanding', label: 'Balance', align: 'right', emphasis: true, render: (l) => <span className="font-medium">{money(l.totalOutstanding)}</span> },
            { key: 'pay', label: '', align: 'right', render: (l) => <Button size="sm" icon={Receipt} onClick={() => setLoan(l)}>Take payment</Button> },
          ]}
        />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
      {loan && <RepayModal open loan={loan} onClose={() => setLoan(null)} />}
    </>
  );
}
