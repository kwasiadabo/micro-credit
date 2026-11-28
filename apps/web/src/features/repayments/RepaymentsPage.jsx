import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileDown, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useList } from '../../lib/hooks.js';
import { date, fullName, humanize, money } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, PageHeader, Pagination, Table, pageStart } from '../../components/ui.jsx';

export default function RepaymentsPage() {
  const [p, setP] = useState({ page: 1, q: '', from: '', to: '' });
  const { data } = useList('repayments', '/repayments', p);
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  return (
    <>
      <PageHeader title="Repayments" subtitle="All repayments received, newest first" />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Receipt number" value={p.q} onChange={set('q')} />
          </div>
          <Field label="From"><Input type="date" value={p.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={p.to} onChange={set('to')} /></Field>
        </div>
        <Table
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          columns={[
            { key: 'receiptNo', label: 'Receipt', render: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
            { key: 'paymentDate', label: 'Date', render: (r) => date(r.paymentDate) },
            { key: 'loan', label: 'Loan', render: (r) => <Link className="font-mono text-xs text-brand-600 hover:underline" to={`/loans/${r.loan.id}`}>{r.loan.loanNo}</Link> },
            { key: 'customer', label: 'Customer', primary: true, render: (r) => <span className="font-medium">{fullName(r.loan.customer)}</span> },
            { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => <span className={r.reversed ? 'text-slate-400 line-through' : 'font-medium'}>{money(r.amount)}</span> },
            { key: 'split', label: 'Principal / interest / other', mobileLabel: 'Princ. / int. / other', align: 'right', render: (r) => <span className="text-xs text-slate-500">{money(r.principalPaid)} / {money(r.interestPaid)} / {money(r.chargesPaid + r.penaltyPaid)}</span> },
            { key: 'method', label: 'Method', render: (r) => humanize(r.method) },
            { key: 'by', label: 'Received by', render: (r) => r.receiver?.name },
            { key: 'st', label: '', render: (r) => (r.reversed ? <Badge tone="red">Reversed</Badge> : null) },
            { key: 'a', label: '', align: 'right', render: (r) => <Button size="sm" variant="ghost" icon={FileDown} onClick={() => api.file(`/repayments/${r.id}/receipt`)}>Receipt</Button> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No repayments in this range.</p>}
        />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
    </>
  );
}
