import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useList } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Card, Input, PageHeader, Pagination, Select, StatusBadge, Table, Tabs, pageStart } from '../../components/ui.jsx';
import { EntryActions } from './AccountingPage.jsx';
import { SOURCE_LABEL } from './common.jsx';

export default function JournalsPage() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'pending' ? 'pending' : 'all';
  const [params, setParams] = useState({ page: 1, q: '', from: '', to: '', sourceType: '' });
  const query = { ...params, ...(tab === 'pending' ? { status: 'PENDING' } : {}) };
  const { data, isFetching } = useList('journals', '/accounting/journals', query);
  const pending = useList('journals', '/accounting/journals', { status: 'PENDING', pageSize: 1 });
  const set = (k) => (e) => setParams((p) => ({ ...p, [k]: e.target.value, page: 1 }));

  return (
    <>
      <PageHeader title="Vouchers & journals" subtitle="Every entry in the general ledger: automatic postings from loans and collateral, and the vouchers and journals entered here." actions={<EntryActions />} />
      <Tabs
        value={tab}
        onChange={(v) => setSp(v === 'pending' ? { tab: 'pending' } : {}, { replace: true })}
        tabs={[{ value: 'all', label: 'All entries' }, { value: 'pending', label: 'Awaiting approval', count: pending.data?.meta.total }]}
      />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input placeholder="Number, details, payee or reference" value={params.q} onChange={set('q')} className="pl-9" />
          </div>
          <Input type="date" className="w-40" value={params.from} onChange={set('from')} aria-label="From" />
          <Input type="date" className="w-40" value={params.to} onChange={set('to')} aria-label="To" />
          <Select className="w-52" value={params.sourceType} onChange={set('sourceType')} placeholder="All kinds" options={Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }))} />
        </div>
        <Table
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          onRowClick={(j) => nav(`/accounting/journals/${j.id}`)}
          columns={[
            { key: 'date', label: 'Date', render: (j) => date(j.date) },
            { key: 'no', label: 'No.', render: (j) => <span className="font-mono text-xs">{j.journalNo}</span> },
            { key: 'kind', label: 'Kind', render: (j) => <span className="text-xs text-slate-600">{SOURCE_LABEL[j.sourceType] ?? j.sourceType}</span> },
            { key: 'narration', label: 'Details', primary: true, render: (j) => <span>{j.narration}{j.payee && <span className="block text-xs text-slate-500">{j.payee}</span>}</span> },
            { key: 'branch', label: 'Branch', hideOnMobile: true, render: (j) => j.branch?.name ?? 'Company' },
            { key: 'total', label: 'Amount', align: 'right', emphasis: true, render: (j) => money(j.total) },
            { key: 'status', label: 'Status', render: (j) => <StatusBadge status={j.status} /> },
            { key: 'by', label: 'By', hideOnMobile: true, render: (j) => <span className="text-xs text-slate-500">{j.creator?.name ?? 'System'}</span> },
          ]}
          empty={<p className="py-12 text-center text-sm text-slate-500">{isFetching ? 'Loading…' : tab === 'pending' ? 'Nothing is waiting for approval.' : 'No entries match these filters.'}</p>}
        />
        <Pagination meta={data?.meta} onPage={(page) => setParams((p) => ({ ...p, page }))} />
      </Card>
    </>
  );
}
