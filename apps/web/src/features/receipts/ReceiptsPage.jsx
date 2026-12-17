import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, Search } from 'lucide-react';
import { PAYMENT_METHODS, companyWide } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useList } from '../../lib/hooks.js';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { humanize, money, paidAt, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, PageHeader, Pagination, Select, Table, pageStart } from '../../components/ui.jsx';

export const RECEIPT_KIND = {
  REPAYMENT: { label: 'Repayment', tone: 'blue' },
  UPFRONT: { label: 'Fee & collateral', tone: 'amber' },
  GROUP: { label: 'Group payment', tone: 'green' },
  RECOVERY: { label: 'Recovery', tone: 'slate' },
};

const view = (r) => api.file(r.pdf, undefined, { title: `Receipt ${r.receiptNo}` });
const save = (r) => api.file(r.pdf, undefined, { download: true });

/** Every receipt issued — repayments, fees & collateral, group payments — to find, view, print or download again. */
export default function ReceiptsPage() {
  const { user } = useAuth();
  const branches = useBranches();
  const [p, setP] = useState({ page: 1, q: '', kind: '', method: '', branchId: '', from: '', to: '' });
  const { data, isFetching } = useList('receipts', '/receipts', p);
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  // One day: From and To both set to it (clearing it clears both). Shown while From and To are the same day.
  const day = p.from && p.from === p.to ? p.from : '';
  const setDay = (e) => setP((x) => ({ ...x, from: e.target.value, to: e.target.value, page: 1 }));
  const meta = data?.meta;
  return (
    <>
      <PageHeader title="Receipts" subtitle="Every receipt issued. Search by receipt number, customer, group, loan or phone; open one to print or download it." />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" type="search" aria-label="Search receipts" placeholder="Receipt no., customer, loan or phone" value={p.q} onChange={set('q')} />
          </div>
          <Field label="Type"><Select className="w-40" value={p.kind} onChange={set('kind')} placeholder="All" options={Object.entries(RECEIPT_KIND).map(([value, k]) => ({ value, label: k.label }))} /></Field>
          <Field label="Method"><Select className="w-40" value={p.method} onChange={set('method')} placeholder="Any" options={PAYMENT_METHODS.map((m) => ({ value: m, label: humanize(m) }))} /></Field>
          {companyWide(user) && <Field label="Branch"><Select className="w-44" value={p.branchId} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
          <Field label="Day"><Input type="date" max={todayIso()} value={day} onChange={setDay} /></Field>
          <Field label="From"><Input type="date" value={p.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={p.to} onChange={set('to')} /></Field>
        </div>
        {meta && (
          <p className="border-b border-slate-100 px-4 py-2 text-sm text-slate-600" aria-live="polite">
            <b className="tabular-nums">{meta.total.toLocaleString()}</b> receipt{meta.total === 1 ? '' : 's'} · <b className="tabular-nums">{money(meta.totalAmount)}</b> received{isFetching ? ' …' : ''}
            <span className="text-slate-400"> (reversed receipts are listed but not counted)</span>
          </p>
        )}
        <Table
          rows={data?.data}
          rowKey="receiptNo"
          startIndex={pageStart(meta)}
          onRowClick={view}
          columns={[
            { key: 'receiptNo', label: 'Receipt', primary: true, render: (r) => <span className="font-mono text-xs font-medium">{r.receiptNo}</span> },
            { key: 'date', label: 'Date & time', render: (r) => paidAt(r.date, r.createdAt) },
            { key: 'kind', label: 'Type', render: (r) => <Badge tone={RECEIPT_KIND[r.kind]?.tone}>{RECEIPT_KIND[r.kind]?.label ?? r.kind}</Badge> },
            { key: 'payer', label: 'Paid by', render: (r) => <span><span className="font-medium">{r.payer}</span> <span className="text-xs text-slate-500">{r.payerNo}</span></span> },
            {
              key: 'loan', label: 'Loan',
              render: (r) => <Link onClick={(e) => e.stopPropagation()} className="font-mono text-xs text-brand-600 hover:underline" to={r.groupLoanId ? `/group-loans/${r.groupLoanId}` : `/loans/${r.loanId}`}>{r.loanNo}</Link>,
            },
            { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => <span className={r.reversed ? 'text-slate-400 line-through' : 'font-medium tabular-nums'}>{money(r.amount)}</span> },
            { key: 'method', label: 'Method', render: (r) => humanize(r.method) },
            { key: 'by', label: 'Received by', render: (r) => r.receivedBy ?? '—' },
            { key: 'st', label: '', render: (r) => (r.reversed ? <Badge tone="red">Reversed</Badge> : null) },
            {
              key: 'a', label: '', align: 'right',
              render: (r) => (
                <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
                  <Button size="sm" variant="ghost" icon={Eye} onClick={() => view(r)}>View</Button>
                  <Button size="sm" variant="ghost" icon={Download} onClick={() => save(r)} aria-label={`Download ${r.receiptNo}`} />
                </span>
              ),
            },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No receipts match.</p>}
        />
        <Pagination meta={meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
    </>
  );
}
