import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Download, MapPin, Monitor, Search, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { dateDay } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, PageHeader, Pagination, Select } from '../../components/ui.jsx';

/** A colour for each kind of activity, so money, sign-ins and set-up changes stand out at a glance. */
const TONE = {
  signin: 'slate', customers: 'blue', loans: 'violet', money: 'green', collateral: 'amber', funding: 'green', accounting: 'blue',
  staff: 'violet', compliance: 'red', messages: 'slate', setup: 'amber', reports: 'slate', system: 'slate',
};

const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' });
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(new Date(iso));

export default function AuditPage() {
  const [p, setP] = useState({ page: 1, q: '', userId: '', category: '', from: '', to: '' });
  const { data, isFetching } = useList('audit', '/audit', clean(p));
  const { data: filters } = useApi('audit-filters', '/audit/filters', undefined, { staleTime: 5 * 60_000 });
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  const [check, setCheck] = useState(null);
  const verify = useAction(() => api.get('/audit/verify'), { onSuccess: setCheck });
  const exportAs = useAction((format) => api.file('/audit/export', { ...clean({ ...p, page: undefined }), format }, { download: true }));
  const canExport = p.from && p.to;
  const filtered = p.q || p.userId || p.category || p.from || p.to;
  const rows = data?.data ?? [];

  // Entries grouped by day, newest first, so a reader can follow what happened on each day.
  const days = [];
  for (const r of rows) {
    const d = dayOf(r.createdAt);
    if (days.at(-1)?.day !== d) days.push({ day: d, rows: [] });
    days.at(-1).rows.push(r);
  }

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Everything staff have done in SikaDesk, in plain words: who did it, what they did, to which customer or loan, when, and from which device and place. Click an entry to see the full details."
        actions={(
          <>
            <Button variant="secondary" icon={ShieldCheck} loading={verify.isPending} onClick={() => verify.mutate()}>Check integrity</Button>
            <Button variant="secondary" icon={Download} disabled={!canExport} title={canExport ? 'Download the entries that match the filters' : 'Choose From and To first'} loading={exportAs.isPending && exportAs.variables === 'csv'} onClick={() => exportAs.mutate('csv')}>CSV</Button>
            <Button variant="secondary" icon={Download} disabled={!canExport} title={canExport ? 'Download the entries that match the filters' : 'Choose From and To first'} loading={exportAs.isPending && exportAs.variables === 'xlsx'} onClick={() => exportAs.mutate('xlsx')}>Excel</Button>
          </>
        )}
      />
      {check && (
        <div className={`mb-4 rounded-lg border p-3 text-sm ${check.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {check.ok
            ? <>Nothing in the audit log has been changed or deleted: all {check.entries.toLocaleString()} sealed entries are exactly as they were recorded.{check.unsealed ? ` ${check.unsealed} new entries will be sealed shortly.` : ''}</>
            : <><b>Someone has changed or deleted entries in the audit log.</b> {check.problem} (chain entry {check.brokenAt?.chainNo}{check.brokenAt?.id ? `, log entry #${check.brokenAt.id}` : ''}). Entries before it are intact. Report this to the board and keep a copy of the export.</>}
        </div>
      )}
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
          <Field label="Search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input className="w-72 pl-8" value={p.q} onChange={set('q')} placeholder="Loan number, receipt, customer or staff name" />
            </div>
          </Field>
          <Field label="Person"><Select className="w-48" value={p.userId} onChange={set('userId')} placeholder="Everyone" options={(filters?.people ?? []).map((u) => ({ value: String(u.value), label: u.label }))} /></Field>
          <Field label="Activity"><Select className="w-48" value={p.category} onChange={set('category')} placeholder="All activities" options={filters?.categories ?? []} /></Field>
          <Field label="From"><Input type="date" value={p.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={p.to} onChange={set('to')} /></Field>
          {filtered && <Button variant="ghost" onClick={() => setP({ page: 1, q: '', userId: '', category: '', from: '', to: '' })}>Clear</Button>}
          {data?.meta && <span className="ml-auto self-center text-xs text-slate-500">{data.meta.total.toLocaleString()} {data.meta.total === 1 ? 'entry' : 'entries'}</span>}
        </div>
        <div className={isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          {!rows.length && <p className="p-8 text-center text-sm text-slate-500">{data ? 'Nothing matches these filters.' : 'Loading…'}</p>}
          {days.map(({ day, rows: list }) => (
            <section key={day}>
              <h3 className="sticky top-0 z-[1] border-b border-slate-100 bg-slate-50/95 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{dateDay(day)}</h3>
              <ul className="divide-y divide-slate-100">
                {list.map((a) => <Entry key={a.id} a={a} onPerson={(id) => setP((x) => ({ ...x, userId: String(id), page: 1 }))} />)}
              </ul>
            </section>
          ))}
        </div>
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
    </>
  );
}

/** Drops empty filters so the address stays short. */
function clean(p) {
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v != null));
}

/** One thing a person did: the sentence first, and the details, device and place when opened. */
function Entry({ a, onPerson }) {
  const [open, setOpen] = useState(false);
  const lead = `${a.who}${a.whoRole ? ` (${a.whoRole})` : ''}`;
  const rest = a.summary.startsWith(lead) ? a.summary.slice(lead.length) : ` ${a.summary}`;
  const failed = /login_failed|locked/.test(a.action);
  return (
    <li className={failed ? 'bg-rose-50/40' : undefined}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-slate-50">
        <span className="w-12 shrink-0 pt-0.5 font-mono text-xs text-slate-500">{time(a.createdAt)}</span>
        <span className="min-w-0 flex-1 text-sm text-slate-700">
          <b className="font-semibold text-slate-900">{a.who}</b>
          {a.whoRole && <span className="text-slate-500"> ({a.whoRole})</span>}
          {rest}
          {!open && a.lines.length > 0 && <span className="mt-0.5 block truncate text-xs text-slate-500">{a.lines.slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(' · ')}</span>}
        </span>
        <Badge tone={TONE[a.category] ?? 'slate'} className="hidden shrink-0 sm:inline-flex">{a.categoryLabel}</Badge>
        <ChevronDown className={`mt-0.5 size-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4 pl-[4.75rem] text-sm">
          {a.lines.length > 0 && (
            <dl className="grid max-w-3xl grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1 rounded-lg border border-slate-100 bg-slate-50/60 p-3">
              {a.lines.map(([k, v], i) => (
                <div key={i} className="contents">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="break-words text-slate-800">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
            {a.record?.link && <Link className="font-medium text-brand-700 underline" to={a.record.link}>Open {a.record.label}</Link>}
            {a.userId && <button type="button" className="text-brand-700 underline" onClick={() => onPerson(a.userId)}>Everything {a.who} did</button>}
            <span className="inline-flex items-center gap-1" title={a.userAgent ?? ''}><Monitor className="size-3.5" />{a.device ?? 'Device not recorded'}</span>
            {a.latitude != null
              ? <a className="inline-flex items-center gap-1 text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${a.latitude},${a.longitude}`}><MapPin className="size-3.5" />See where on the map{a.locationAccuracy != null && <span className="text-slate-500 no-underline">(within {a.locationAccuracy >= 1000 ? `${(a.locationAccuracy / 1000).toFixed(1)} km` : `${a.locationAccuracy} m`})</span>}</a>
              : <span className="inline-flex items-center gap-1 text-slate-400"><MapPin className="size-3.5" />{a.userId ? 'Location not shared' : 'No location'}</span>}
          </div>
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer select-none">Technical details (for IT and auditors)</summary>
            <div className="mt-1 space-y-0.5 font-mono">
              <div>Entry #{a.id} · action {a.action} · record {a.entityType}{a.entityId != null ? ` #${a.entityId}` : ''}{a.ip ? ` · IP ${a.ip}` : ''}</div>
              {a.details && <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-slate-50 p-2">{JSON.stringify(a.details, null, 2)}</pre>}
            </div>
          </details>
        </div>
      )}
    </li>
  );
}
