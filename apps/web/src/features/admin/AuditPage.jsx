import { useState } from 'react';
import { useList } from '../../lib/hooks.js';
import { dateTime } from '../../lib/format.js';
import { Card, Field, Input, PageHeader, Pagination, Select, Table, pageStart } from '../../components/ui.jsx';

const ENTITIES = ['Loan', 'Customer', 'CreditProduct', 'Account', 'User', 'Branch', 'Holiday', 'Setting', 'EodRun'];

export default function AuditPage() {
  const [p, setP] = useState({ page: 1, q: '', entityType: '', from: '', to: '' });
  const { data } = useList('audit', '/audit', p);
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every change and financial action, with who did it and when" />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
          <Field label="Action contains"><Input value={p.q} onChange={set('q')} placeholder="e.g. repayment" /></Field>
          <Field label="Record type"><Select className="w-40" value={p.entityType} onChange={set('entityType')} placeholder="Any" options={ENTITIES.map((e) => ({ value: e, label: e }))} /></Field>
          <Field label="From"><Input type="date" value={p.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={p.to} onChange={set('to')} /></Field>
        </div>
        <Table
          dense
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          columns={[
            { key: 'createdAt', label: 'When', render: (a) => dateTime(a.createdAt) },
            { key: 'user', label: 'User', render: (a) => a.user?.name ?? 'System' },
            { key: 'action', label: 'Action', render: (a) => <span className="font-mono text-xs">{a.action}</span> },
            { key: 'entity', label: 'Record', render: (a) => `${a.entityType} #${a.entityId ?? ''}` },
            { key: 'details', label: 'Details', className: 'max-w-md truncate text-xs text-slate-500', render: (a) => (a.details ? JSON.stringify(a.details) : '') },
            { key: 'ip', label: 'IP', render: (a) => <span className="text-xs text-slate-400">{a.ip}</span> },
          ]}
        />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
    </>
  );
}
