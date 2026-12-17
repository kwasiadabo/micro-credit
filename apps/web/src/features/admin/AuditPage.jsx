import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { useList } from '../../lib/hooks.js';
import { dateTime } from '../../lib/format.js';
import { Card, Field, Input, PageHeader, Pagination, Select, Table, pageStart } from '../../components/ui.jsx';

const ENTITIES = ['Loan', 'Customer', 'CreditProduct', 'Account', 'User', 'Branch', 'Holiday', 'Setting', 'EodRun', 'Report', 'Case', 'ApprovalRequest', 'MonitoringAlert', 'BureauSubmission'];

export default function AuditPage() {
  const [p, setP] = useState({ page: 1, q: '', entityType: '', from: '', to: '' });
  const { data } = useList('audit', '/audit', p);
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every change and financial action: who did it, when, on which device and where. Location is recorded when the user allows it in their browser; click it to open the map." />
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
            { key: 'device', label: 'Device', className: 'max-w-56 text-xs text-slate-600', render: (a) => <span title={a.userAgent ?? ''}>{a.device ?? '—'}<span className="block text-slate-400">{a.ip}</span></span> },
            {
              key: 'location', label: 'Location', className: 'text-xs',
              render: (a) => (a.latitude != null
                ? <a className="inline-flex items-center gap-1 text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${a.latitude},${a.longitude}`}><MapPin className="size-3.5" />{Number(a.latitude).toFixed(4)}, {Number(a.longitude).toFixed(4)}{a.locationAccuracy != null && <span className="text-slate-500 no-underline">±{a.locationAccuracy >= 1000 ? `${(a.locationAccuracy / 1000).toFixed(1)} km` : `${a.locationAccuracy} m`}</span>}</a>
                : <span className="text-slate-400">{a.userId ? 'Not shared' : '—'}</span>),
            },
          ]}
        />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
    </>
  );
}
