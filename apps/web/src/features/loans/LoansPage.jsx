import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Plus, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useProducts, toOptions } from '../../lib/lookups.js';

import { Button, Card, Input, PageHeader, Pagination, Select, Tabs, pageStart } from '../../components/ui.jsx';
import { LoanTable } from './LoanTable.jsx';

const TABS = [
  { value: '', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'WRITTEN_OFF', label: 'Written off' },
  { value: 'REJECTED', label: 'Rejected' },
];

/** Opens the loan statement (paid-out loans only) without leaving the list. */
const statementColumn = {
  key: 'statement',
  label: '',
  align: 'right',
  render: (l) => (l.disbursementDate ? (
    <Button
      size="sm"
      variant="ghost"
      icon={FileText}
      onClick={(e) => { e.stopPropagation(); api.file(`/loans/${l.id}/statement`, undefined, { title: `Loan statement ${l.loanNo}` }); }}
      title={`Loan statement ${l.loanNo}`}
      aria-label={`Loan statement ${l.loanNo}`}
    />
  ) : null),
};

export default function LoansPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const products = useProducts('');
  const [p, setP] = useState({ page: 1, status: 'ACTIVE', q: '', productId: '', defaulted: '' });
  const { data } = useList('loans', '/loans', p);
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target ? e.target.value : e, page: 1 }));

  return (
    <>
      <PageHeader title="Loans" subtitle="Applications, active loans and history" actions={can('loans.apply') && <Button icon={Plus} onClick={() => nav('/loans/new')}>New loan</Button>} />
      <Tabs tabs={TABS} value={p.status} onChange={set('status')} />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Loan no., customer name, number or phone" value={p.q} onChange={set('q')} />
          </div>
          <Select className="w-48" value={p.productId} onChange={set('productId')} placeholder="All products" options={toOptions(products.data)} />
          <Select className="w-40" value={p.defaulted} onChange={set('defaulted')} placeholder="Any arrears status" options={[{ value: 'true', label: 'Defaulters only' }, { value: 'false', label: 'Not defaulted' }]} />
        </div>
        <LoanTable paidOutOnly rows={data?.data} startIndex={pageStart(data?.meta)} onRowClick={(l) => nav(`/loans/${l.id}`)} extra={[statementColumn]} />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
    </>
  );
}

