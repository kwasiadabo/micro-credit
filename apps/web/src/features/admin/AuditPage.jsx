import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronDown, Download, MapPin, MessageSquare, Monitor, Search, ShieldCheck, Users, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { dateDay } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, PageHeader, Pagination, Select, Stat, Tabs } from '../../components/ui.jsx';

/** A colour for each kind of activity, so money, sign-ins and set-up changes stand out at a glance. */
const TONE = {
  signin: 'slate', customers: 'blue', loans: 'violet', money: 'green', collateral: 'amber', funding: 'green', accounting: 'blue',
  staff: 'violet', compliance: 'red', messages: 'slate', setup: 'amber', reports: 'slate', system: 'slate',
};

const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' });
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(new Date(iso));

const EMPTY = { page: 1, q: '', userId: '', customerId: '', category: '', from: '', to: '', ids: '', outOfHours: '' };

export default function AuditPage() {
  const [search, setSearch] = useSearchParams();
  const [p, setP] = useState({ ...EMPTY, customerId: search.get('customerId') ?? '' });
  const [view, setView] = useState('entries');
  const { data, isFetching } = useList('audit', '/audit', clean(p));
  const filterParams = clean({ ...p, page: undefined });
  const { data: summary, isFetching: summing } = useApi('audit-summary', '/audit/summary', filterParams, { enabled: view === 'summary', placeholderData: (prev) => prev });
  const { data: suspicious, isFetching: scanning } = useApi('audit-suspicious', '/audit/suspicious', clean({ from: p.from, to: p.to, userId: p.userId }), { enabled: view === 'suspicious', placeholderData: (prev) => prev });
  const [finding, setFinding] = useState(null);
  const showEntries = (f) => {
    setFinding(f.title);
    setP(f.filter ? { ...EMPTY, userId: String(f.filter.userId), outOfHours: '1', from: f.filter.from, to: f.filter.to } : { ...EMPTY, ids: f.entryIds.join(',') });
    setView('entries');
  };
  const forCustomer = (id) => {
    setP((x) => ({ ...x, customerId: id ? String(id) : '', page: 1 }));
    setSearch(id ? { customerId: String(id) } : {}, { replace: true });
    setView('entries');
  };
  const forPerson = (id) => { setP((x) => ({ ...x, userId: String(id), page: 1 })); setView('entries'); };
  const forCategory = (c) => { setP((x) => ({ ...x, category: c, page: 1 })); setView('entries'); };
  const { data: filters } = useApi('audit-filters', '/audit/filters', undefined, { staleTime: 5 * 60_000 });
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  const [check, setCheck] = useState(null);
  const verify = useAction(() => api.get('/audit/verify'), { onSuccess: setCheck });
  const exportAs = useAction((format) => api.file('/audit/export', { ...filterParams, format }, { download: true }));
  const canExport = p.from && p.to;
  const filtered = p.q || p.userId || p.customerId || p.category || p.from || p.to || p.ids || p.outOfHours;
  const customer = data?.meta?.customer;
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
        subtitle="Everything staff have done in SikaDesk, in plain words: who did it, what they did, which customers it affected, the texts it sent, when, and from which device and place. Click an entry to see the full details; Summary counts them by person, activity and day."
        actions={(
          <>
            <Button variant="secondary" icon={ShieldCheck} loading={verify.isPending} onClick={() => verify.mutate()}>Check integrity</Button>
            <Button variant="secondary" icon={Download} disabled={!canExport} title={canExport ? 'Download the entries that match the filters' : 'Choose From and To first'} loading={exportAs.isPending && exportAs.variables === 'csv'} onClick={() => exportAs.mutate('csv')}>CSV</Button>
            <Button variant="secondary" icon={Download} disabled={!canExport} title={canExport ? 'Download a workbook to analyse: the entries, every text sent, every customer affected, and counts by person, activity and day' : 'Choose From and To first'} loading={exportAs.isPending && exportAs.variables === 'xlsx'} onClick={() => exportAs.mutate('xlsx')}>Excel</Button>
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
      <Tabs value={view} onChange={setView} tabs={[{ value: 'entries', label: 'Entries' }, { value: 'summary', label: 'Summary' }, { value: 'suspicious', label: 'Suspicious activity', count: suspicious?.findings.filter((f) => f.severity === 'high').length || undefined }]} />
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
          {p.customerId && (
            <span className="inline-flex items-center gap-1 self-center rounded-full bg-brand-50 py-1 pl-3 pr-1 text-xs font-medium text-brand-800 ring-1 ring-brand-200">
              Customer: {customer ? <Link className="underline" to={`/customers/${customer.id}`}>{customer.name} ({customer.customerNo})</Link> : `#${p.customerId}`}
              <button type="button" className="rounded-full p-0.5 hover:bg-brand-100" title="Show every customer" onClick={() => forCustomer(null)}><X className="size-3.5" /></button>
            </span>
          )}
          {p.outOfHours && (
            <span className="inline-flex items-center gap-1 self-center rounded-full bg-amber-50 py-1 pl-3 pr-1 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
              Outside working hours (20:00–06:00, weekends, public holidays)
              <button type="button" className="rounded-full p-0.5 hover:bg-amber-100" title="Show all hours" onClick={() => setP((x) => ({ ...x, outOfHours: '', page: 1 }))}><X className="size-3.5" /></button>
            </span>
          )}
          {p.ids && (
            <span className="inline-flex max-w-full items-center gap-1 self-center rounded-full bg-amber-50 py-1 pl-3 pr-1 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
              <span className="truncate">Entries behind: {finding ?? 'a suspicious-activity finding'}</span>
              <button type="button" className="rounded-full p-0.5 hover:bg-amber-100" title="Back to the finding" onClick={() => { setP(EMPTY); setView('suspicious'); }}><X className="size-3.5" /></button>
            </span>
          )}
          {filtered && <Button variant="ghost" onClick={() => { setP(EMPTY); setSearch({}, { replace: true }); }}>Clear</Button>}
          {view === 'entries' && data?.meta && <span className="ml-auto self-center text-xs text-slate-500">{data.meta.total.toLocaleString()} {data.meta.total === 1 ? 'entry' : 'entries'}</span>}
        </div>
        {view === 'summary' && <Summary s={summary} busy={summing} onPerson={forPerson} onCategory={forCategory} />}
        {view === 'suspicious' && <Suspicious s={suspicious} busy={scanning} onEntries={showEntries} onPerson={forPerson} onCustomer={forCustomer} />}
        {view === 'entries' && (<>
        <div className={isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          {!rows.length && <p className="p-8 text-center text-sm text-slate-500">{data ? 'Nothing matches these filters.' : 'Loading…'}</p>}
          {days.map(({ day, rows: list }) => (
            <section key={day}>
              <h3 className="sticky top-0 z-[1] border-b border-slate-100 bg-slate-50/95 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{dateDay(day)}</h3>
              <ul className="divide-y divide-slate-100">
                {list.map((a) => <Entry key={a.id} a={a} onPerson={forPerson} onCustomer={forCustomer} />)}
              </ul>
            </section>
          ))}
        </div>
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
        </>)}
      </Card>
    </>
  );
}

/** Drops empty filters so the address stays short. */
function clean(p) {
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v != null));
}

/** One thing a person did: the sentence first, and the details, device and place when opened. */
function Entry({ a: listed, onPerson, onCustomer }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const { data: full, isFetching: loadingAll } = useApi('audit-entry', `/audit/${listed.id}`, undefined, { enabled: all, staleTime: 60_000 });
  const a = all && full ? full : listed;
  const more = a.customerCount > a.customers.length || a.messageCount > a.messages.length;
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
          {!open && (a.customers.length > 0 || a.messageCount > 0) && (
            <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-600">
              {a.customers.length > 0 && <span className="inline-flex items-center gap-1"><Users className="size-3.5 text-slate-400" />{a.customers.slice(0, 3).map((c) => c.name).join(', ')}{a.customerCount > 3 ? ` and ${(a.customerCount - 3).toLocaleString()} more` : ''}</span>}
              {a.messageCount > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5 text-slate-400" />{a.messageCount === 1 && a.messages[0]?.phone ? `Text to ${a.messages[0].phone}` : `${a.messageCount.toLocaleString()} texts`}</span>}
            </span>
          )}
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
          {a.customers.length > 0 && (
            <div className="max-w-3xl">
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Customers affected{a.customerCount > 1 ? ` (${a.customerCount.toLocaleString()})` : ''}</h4>
              <ul className="flex flex-wrap gap-1.5">
                {a.customers.map((c) => (
                  <li key={c.id} className="inline-flex items-center gap-2 rounded-full bg-white py-1 pl-3 pr-2 text-xs ring-1 ring-slate-200">
                    <Link className="font-medium text-brand-700 underline" to={c.link}>{c.name}</Link>
                    <span className="text-slate-500">{c.customerNo}{c.phone ? ` · ${c.phone}` : ''}</span>
                    <button type="button" className="text-slate-600 underline hover:text-brand-700" onClick={() => onCustomer(c.id)} title={`Everything done to ${c.name}`}>All activity</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(a.messages.length > 0 || a.broadcast || a.testPhone) && (
            <div className="max-w-4xl">
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Texts sent{a.messageCount > 1 ? ` (${a.messageCount.toLocaleString()})` : ''}</h4>
              {a.messages.length === 0 && a.broadcast && <p className="rounded-lg border border-slate-100 bg-slate-50/60 p-3 text-slate-800">“{a.broadcast.message}” <span className="text-slate-500">to {a.broadcast.recipients.toLocaleString()} {a.broadcast.recipients === 1 ? 'person' : 'people'} (the individual texts are no longer kept)</span></p>}
              {a.messages.length === 0 && a.testPhone && <p className="text-slate-700">Test text to {a.testPhone}</p>}
              {a.messages.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-slate-100">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-1.5 font-medium">Number</th><th className="px-3 py-1.5 font-medium">To</th><th className="px-3 py-1.5 font-medium">Message</th><th className="px-3 py-1.5 font-medium">Status</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {a.messages.map((m) => (
                        <tr key={m.id} className="align-top">
                          <td className="whitespace-nowrap px-3 py-1.5 font-mono">{m.phone ?? '—'}</td>
                          <td className="px-3 py-1.5">{m.customerId ? <Link className="text-brand-700 underline" to={`/customers/${m.customerId}`}>{m.to ?? `Customer #${m.customerId}`}</Link> : <span className="text-slate-500">{m.to ?? 'Not a customer'}</span>}<span className="block text-slate-400">{m.kind}</span></td>
                          <td className="px-3 py-1.5 text-slate-800">{m.message || <span className="text-slate-400">—</span>}</td>
                          <td className="whitespace-nowrap px-3 py-1.5"><span className={/Failed|Not/.test(m.status) ? 'text-rose-700' : /Delivered|Sent/.test(m.status) ? 'text-emerald-700' : 'text-slate-600'}>{m.status}</span>{m.error && <span className="block max-w-[14rem] whitespace-normal text-slate-500">{m.error}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          {more && !all && <Button size="sm" variant="secondary" onClick={() => setAll(true)}>Show all {a.messageCount > a.messages.length ? `${a.messageCount.toLocaleString()} texts` : `${a.customerCount.toLocaleString()} customers`}</Button>}
          {all && loadingAll && <p className="text-xs text-slate-500">Loading…</p>}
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

/** The entries that match the filters, counted: who did most, which activities, which days. */
function Summary({ s, busy, onPerson, onCategory }) {
  if (!s) return <p className="p-8 text-center text-sm text-slate-500">Loading…</p>;
  if (!s.entries) return <p className="p-8 text-center text-sm text-slate-500">Nothing matches these filters.</p>;
  const busiest = [...s.byDay].sort((a, b) => b.entries - a.entries)[0];
  const maxPerson = Math.max(...s.byPerson.map((x) => x.entries));
  const maxCat = Math.max(...s.byCategory.map((x) => x.entries));
  const maxDay = Math.max(...s.byDay.map((x) => x.entries));
  const label = Object.fromEntries(s.categories.map((c) => [c.value, c.label]));
  const bar = (n, max, tone = 'bg-brand-600') => <span className="block h-2 rounded-full bg-slate-100"><span className={`block h-2 rounded-full ${tone}`} style={{ width: `${Math.max(2, (n / max) * 100)}%` }} /></span>;
  return (
    <div className={`space-y-6 p-4 ${busy ? 'opacity-60' : ''}`}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Entries" value={s.entries.toLocaleString()} />
        <Stat label="People" value={s.people.toLocaleString()} sub="staff who did something" />
        <Stat label="Days" value={s.byDay.length.toLocaleString()} sub={s.byDay.length ? `${dateDay(s.byDay[0].day)} to ${dateDay(s.byDay.at(-1).day)}` : undefined} />
        <Stat label="Busiest day" value={busiest ? dateDay(busiest.day) : '—'} sub={busiest ? `${busiest.entries.toLocaleString()} entries by ${busiest.people} ${busiest.people === 1 ? 'person' : 'people'}` : undefined} />
      </div>

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-800">By person</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1 pr-3 font-medium">Person</th><th className="py-1 pr-3 font-medium">Entries</th><th className="w-1/4 py-1 pr-3" /><th className="py-1 font-medium">Mostly</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {s.byPerson.map((x) => (
                <tr key={x.userId ?? x.who}>
                  <td className="py-1.5 pr-3">{x.userId ? <button type="button" className="font-medium text-brand-700 underline" onClick={() => onPerson(x.userId)}>{x.who}</button> : <span className="text-slate-600">{x.who}</span>}{x.role && <span className="text-slate-500"> · {x.role}</span>}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{x.entries.toLocaleString()}</td>
                  <td className="py-1.5 pr-3">{bar(x.entries, maxPerson)}</td>
                  <td className="py-1.5 text-xs text-slate-600">{Object.entries(x.byCategory).sort((p, q) => q[1] - p[1]).slice(0, 3).map(([k, n]) => `${label[k] ?? k} ${n.toLocaleString()}`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-800">By activity group</h3>
          <ul className="space-y-1.5">
            {[...s.byCategory].sort((p, q) => q.entries - p.entries).map((g) => (
              <li key={g.category} className="grid grid-cols-[10rem_1fr_4rem] items-center gap-3 text-sm">
                <button type="button" className="truncate text-left text-brand-700 underline" onClick={() => onCategory(g.category)}>{g.label}</button>
                {bar(g.entries, maxCat, 'bg-emerald-600')}
                <span className="text-right tabular-nums text-slate-700">{g.entries.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-800">Most common activities</h3>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1 pr-3 font-medium">Activity</th><th className="py-1 pr-3 text-right font-medium">Entries</th><th className="py-1 text-right font-medium">People</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {s.byActivity.slice(0, 15).map((x) => (
                <tr key={x.action}><td className="py-1.5 pr-3">{x.name}<span className="block text-xs text-slate-500">{x.categoryLabel}</span></td><td className="py-1.5 pr-3 text-right tabular-nums">{x.entries.toLocaleString()}</td><td className="py-1.5 text-right tabular-nums">{x.people}</td></tr>
              ))}
            </tbody>
          </table>
          {s.byActivity.length > 15 && <p className="mt-1 text-xs text-slate-500">and {s.byActivity.length - 15} more kinds of activity: download Excel for them all.</p>}
        </section>
      </div>

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-800">By day</h3>
        <div className="flex h-32 items-end gap-px overflow-x-auto border-b border-slate-200">
          {s.byDay.slice(-120).map((d) => (
            <span key={d.day} className="min-w-[6px] max-w-8 flex-1 rounded-t bg-brand-500 hover:bg-brand-700" style={{ height: `${Math.max(3, (d.entries / maxDay) * 100)}%` }} title={`${dateDay(d.day)}: ${d.entries.toLocaleString()} entries by ${d.people} ${d.people === 1 ? 'person' : 'people'}`} />
          ))}
        </div>
        <p className="mt-1 flex justify-between text-xs text-slate-500"><span>{dateDay(s.byDay.slice(-120)[0].day)}</span><span>{s.byDay.length > 120 ? 'last 120 days with activity · ' : ''}point at a bar for its count</span><span>{dateDay(s.byDay.at(-1).day)}</span></p>
      </section>
    </div>
  );
}

const LEVEL = {
  high: { label: 'Look at first', tone: 'red', ring: 'border-rose-200 bg-rose-50/40' },
  medium: { label: 'Worth checking', tone: 'amber', ring: 'border-amber-200 bg-amber-50/30' },
  low: { label: 'For the record', tone: 'slate', ring: 'border-slate-200' },
};

/** Patterns worth a closer look, each with what was seen, why it matters and what to check. */
function Suspicious({ s, busy, onEntries, onPerson, onCustomer }) {
  const [level, setLevel] = useState('');
  if (!s) return <p className="p-8 text-center text-sm text-slate-500">Looking through the audit log…</p>;
  const list = s.findings.filter((f) => !level || f.severity === level);
  const count = (l) => s.findings.filter((f) => f.severity === l).length;
  return (
    <div className={`space-y-5 p-4 ${busy ? 'opacity-60' : ''}`}>
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
        <p><b>Suggestions to look into, not proof of wrongdoing.</b> SikaDesk looked through {s.checked.toLocaleString()} entries from {dateDay(s.from)} to {dateDay(s.to)} for patterns often seen in fraud or misuse: repeated failed sign-ins, anything done from 20:00 to 06:00, on a Saturday, Sunday or public holiday, many reversals, payments reversed soon after they were taken, texts switched off before money moved, phone numbers changed before a payout, many downloads, write-offs and waivers, changes to who can do what, sign-ins from far-apart places, and a broken audit seal. Most findings have an innocent explanation: check with the person before drawing conclusions.</p>
        <p className="mt-1 text-xs text-slate-500">Choose From and To above for another period (up to a year), or a Person to look at one member of staff.</p>
      </div>

      {s.people.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-800">People with the most findings</h3>
          <ul className="flex flex-wrap gap-2">
            {s.people.slice(0, 8).map((x) => (
              <li key={x.userId} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <button type="button" className="font-medium text-brand-700 underline" onClick={() => onPerson(x.userId)}>{x.who}</button>
                <span className="ml-2 text-xs text-slate-500">{[x.high && `${x.high} to look at first`, x.medium && `${x.medium} worth checking`, x.low && `${x.low} for the record`].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {[['', `All (${s.findings.length})`], ['high', `Look at first (${count('high')})`], ['medium', `Worth checking (${count('medium')})`], ['low', `For the record (${count('low')})`]].map(([v, l]) => (
          <button key={v || 'all'} type="button" onClick={() => setLevel(v)} className={`rounded-full px-3 py-1 ring-1 ${level === v ? 'bg-brand-700 text-white ring-brand-700' : 'text-slate-700 ring-slate-200 hover:bg-slate-50'}`}>{l}</button>
        ))}
      </div>

      {!list.length && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{s.findings.length ? 'Nothing at this level.' : 'Nothing suspicious found in this period.'}</p>}
      <ul className="space-y-3">
        {list.map((f) => (
          <li key={f.id} className={`rounded-lg border p-3 ${LEVEL[f.severity].ring}`}>
            <div className="flex flex-wrap items-start gap-2">
              <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${f.severity === 'high' ? 'text-rose-600' : f.severity === 'medium' ? 'text-amber-600' : 'text-slate-400'}`} />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{f.title}</p>
                {f.detail && <p className="mt-0.5 text-sm text-slate-700">{f.detail}</p>}
                <p className="mt-1.5 text-sm text-slate-600"><b className="font-medium text-slate-700">Why it matters:</b> {f.why}</p>
                <p className="text-sm text-slate-600"><b className="font-medium text-slate-700">What to check:</b> {f.check}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <button type="button" className="font-medium text-brand-700 underline" onClick={() => onEntries(f)}>See the {f.entries === 1 ? 'entry' : `${f.entries} entries`}</button>
                  {f.userId && <button type="button" className="text-brand-700 underline" onClick={() => onPerson(f.userId)}>Everything {f.who} did</button>}
                  {f.customerId && <button type="button" className="text-brand-700 underline" onClick={() => onCustomer(f.customerId)}>Everything done to this customer</button>}
                  {f.day && <span className="text-slate-500">{dateDay(f.day)}</span>}
                </div>
              </div>
              <Badge tone={LEVEL[f.severity].tone} className="shrink-0">{LEVEL[f.severity].label}</Badge>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
