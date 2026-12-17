import { useState } from 'react';
import { Download, MapPin, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useList } from '../../lib/hooks.js';
import { dateTime } from '../../lib/format.js';
import { Button, Card, Field, Input, PageHeader, Pagination, Select, Table, pageStart } from '../../components/ui.jsx';

const ENTITIES = ['Loan', 'Customer', 'CreditProduct', 'Account', 'User', 'Branch', 'Holiday', 'Setting', 'EodRun', 'Report', 'Case', 'ApprovalRequest', 'MonitoringAlert', 'BureauSubmission'];

export default function AuditPage() {
  const [p, setP] = useState({ page: 1, q: '', entityType: '', from: '', to: '' });
  const { data } = useList('audit', '/audit', p);
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  const [check, setCheck] = useState(null);
  const verify = useAction(() => api.get('/audit/verify'), { onSuccess: setCheck });
  const exportAs = useAction((format) => api.file('/audit/export', { from: p.from, to: p.to, format, ...(p.entityType && { entityType: p.entityType }) }, { download: true }));
  const canExport = p.from && p.to;
  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Every change and financial action: who did it, when, on which device and where. Location is recorded when the user allows it in their browser; click it to open the map."
        actions={(
          <>
            <Button variant="secondary" icon={ShieldCheck} loading={verify.isPending} onClick={() => verify.mutate()}>Check integrity</Button>
            <Button variant="secondary" icon={Download} disabled={!canExport} title={canExport ? '' : 'Choose From and To first'} loading={exportAs.isPending && exportAs.variables === 'csv'} onClick={() => exportAs.mutate('csv')}>CSV</Button>
            <Button variant="secondary" icon={Download} disabled={!canExport} title={canExport ? '' : 'Choose From and To first'} loading={exportAs.isPending && exportAs.variables === 'xlsx'} onClick={() => exportAs.mutate('xlsx')}>Excel</Button>
          </>
        )}
      />
      {check && (
        <div className={`mb-4 rounded-lg border p-3 text-sm ${check.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {check.ok
            ? <>The audit trail is intact: all {check.entries.toLocaleString()} sealed entries match their hashes and none is missing.{check.unsealed ? ` ${check.unsealed} new entries are waiting to be sealed.` : ''}</>
            : <><b>The audit trail has been tampered with.</b> {check.problem} (chain entry {check.brokenAt?.chainNo}{check.brokenAt?.id ? `, log entry #${check.brokenAt.id}` : ''}). Entries before it are intact. Report this to the board and keep a copy of the export.</>}
        </div>
      )}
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
            { key: 'details', label: 'Details', className: 'max-w-md truncate text-xs text-slate-500', render: (a) => <Details d={a.details} /> },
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

/** An edit's before and after values as "field: old → new"; anything else as it was recorded. */
function Details({ d }) {
  if (!d) return '';
  if (d.changes && typeof d.changes === 'object') {
    const keys = Object.keys(d.changes);
    if (!keys.length) return <span className="text-slate-400">No change</span>;
    const text = keys.map((k) => `${k}: ${d.changes[k].from ?? '—'} → ${d.changes[k].to ?? '—'}`).join('; ');
    return <span title={text}>{text}</span>;
  }
  return <span title={JSON.stringify(d)}>{JSON.stringify(d)}</span>;
}
