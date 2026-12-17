/**
 * Complaints & requests: customer complaints, credit bureau disputes, data protection requests and data breaches.
 * Anyone who serves customers logs a case; a manager (breaches: compliance) owns it, works it and resolves it,
 * recording when and how the customer was told. The monthly report counts them for the regulator.
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileDown, FileSpreadsheet, Plus } from 'lucide-react';
import { CASE_CATEGORIES, CASE_CHANNELS, CASE_KIND_LABELS, CASE_KINDS, BUREAU_LABELS, BUREAUS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime, fullName, humanize, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, Tabs, Textarea } from '../../components/ui.jsx';
import { CustomerPicker } from '../loans/NewLoanPage.jsx';

const TAB_LABEL = { COMPLAINT: 'Complaints', BUREAU_DISPUTE: 'Bureau disputes', DATA_REQUEST: 'Data requests', DATA_BREACH: 'Data breaches' };
const opts = (list) => list.map((v) => ({ value: v, label: humanize(v) }));
const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

export default function CasesPage() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'COMPLAINT';
  const [newOpen, setNewOpen] = useState(false);
  const reports = can('cases.manage') || can('compliance.view');
  const tabs = [...CASE_KINDS.map((k) => ({ value: k, label: TAB_LABEL[k] })), ...(reports ? [{ value: 'report', label: 'Monthly report' }] : [])];
  return (
    <>
      <PageHeader
        title="Complaints & requests"
        subtitle="Complaints, credit bureau disputes, data protection requests and data breaches: each with an owner, a deadline and the outcome told to the customer."
        actions={can('cases.record') && <Button icon={Plus} onClick={() => setNewOpen(true)}>Log a case</Button>}
      />
      <Tabs value={tab} onChange={(t) => setSp(t === 'COMPLAINT' ? {} : { tab: t }, { replace: true })} tabs={tabs} />
      {tab === 'report' ? <MonthlyReport /> : <CaseList kind={tab} />}
      {newOpen && <NewCaseModal kind={CASE_KINDS.includes(tab) ? tab : 'COMPLAINT'} onClose={() => setNewOpen(false)} />}
    </>
  );
}

function CaseList({ kind, customerId }) {
  const [status, setStatus] = useState('ACTIVE');
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [open, setOpen] = useState(null);
  const { data, isLoading } = useApi('cases', '/cases', { kind, status: status || undefined, q: q || undefined, mine: mine ? 'true' : undefined, customerId });
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        <Input className="min-w-48 flex-1" placeholder="Case number or subject" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'ACTIVE', label: 'Open' }, { value: 'RESOLVED', label: 'Resolved' }, { value: 'CLOSED', label: 'Closed' }, { value: '', label: 'All' }]} />
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="size-4" checked={mine} onChange={(e) => setMine(e.target.checked)} />Mine</label>
      </div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data}
          onRowClick={(c) => setOpen(c.id)}
          columns={[
            { key: 'no', label: 'Case', render: (c) => <span className="font-mono text-xs">{c.caseNo}<span className="block font-sans text-slate-500">{date(c.receivedDate)}</span></span> },
            { key: 'subject', label: 'Subject', primary: true, render: (c) => <span>{c.subject}<span className="block text-xs text-slate-500">{humanize(c.category)} · {humanize(c.channel)}</span></span> },
            { key: 'customer', label: 'Customer', render: (c) => (c.customer ? <span className="text-sm">{fullName(c.customer)}<span className="block text-xs text-slate-500">{c.customer.customerNo}</span></span> : '—') },
            { key: 'owner', label: 'Owner', render: (c) => c.assignee?.name ?? <span className="text-xs text-amber-700">Not assigned</span> },
            { key: 'due', label: 'Due', render: (c) => <span className={c.overdue ? 'font-medium text-rose-700' : ''}>{date(c.dueDate)}{c.overdue && <span className="block text-xs">Overdue</span>}</span> },
            { key: 'status', label: 'Status', render: (c) => <StatusBadge status={c.status} /> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No {TAB_LABEL[kind]?.toLowerCase() ?? 'cases'} here.</p>}
        />
      )}
      {open && <CaseModal id={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

/** A customer's cases, on the customer page. */
export function CustomerCasesCard({ customer: c }) {
  const { can } = useAuth();
  const { data } = useApi('cases', '/cases', { customerId: c.id }, { enabled: can('cases.record') || can('cases.manage') });
  const [open, setOpen] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  if (!can('cases.record') && !can('cases.manage')) return null;
  const active = (data ?? []).filter((x) => ['OPEN', 'IN_PROGRESS'].includes(x.status));
  return (
    <Card title="Complaints & requests" actions={can('cases.record') && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setNewOpen(true)}>Log</Button>}>
      {!data?.length ? <p className="text-sm text-slate-500">None.</p> : (
        <ul className="space-y-1.5">
          {data.slice(0, 6).map((x) => (
            <li key={x.id}>
              <button type="button" className="flex w-full items-start justify-between gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-slate-50" onClick={() => setOpen(x.id)}>
                <span>{x.subject}<span className="block text-xs text-slate-500">{x.caseNo} · {x.kindLabel} · {date(x.receivedDate)}</span></span>
                <StatusBadge status={x.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {active.length > 0 && <p className="mt-2 text-xs text-amber-800">{active.length} still open.</p>}
      {data?.length > 6 && <Link to="/cases" className="mt-2 block text-xs text-brand-700">All cases</Link>}
      {open && <CaseModal id={open} onClose={() => setOpen(null)} />}
      {newOpen && <NewCaseModal kind="COMPLAINT" customer={c} onClose={() => setNewOpen(false)} />}
    </Card>
  );
}

function NewCaseModal({ kind: initialKind, customer: fixedCustomer, onClose }) {
  const { can } = useAuth();
  const [kind, setKind] = useState(initialKind);
  const [customer, setCustomer] = useState(fixedCustomer ?? null);
  const [f, setF] = useState({ category: CASE_CATEGORIES[initialKind][0], channel: 'WALK_IN', subject: '', details: '', receivedDate: todayIso(), loanId: '', assignedTo: '', bureau: 'XDS', bureauReference: '', recordsAffected: '' });
  const detail = useApi('customer', `/customers/${customer?.id}`, undefined, { enabled: !!customer?.id });
  const staff = useApi('users', '/users', { active: 'true' }, { enabled: can('cases.manage') });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => api.post('/cases', {
    kind,
    category: f.category,
    channel: f.channel,
    subject: f.subject,
    details: f.details,
    customerId: customer?.id ?? null,
    loanId: f.loanId ? Number(f.loanId) : null,
    receivedDate: f.receivedDate,
    assignedTo: f.assignedTo ? Number(f.assignedTo) : null,
    extra: kind === 'BUREAU_DISPUTE' ? { bureau: f.bureau, bureauReference: f.bureauReference || null } : kind === 'DATA_BREACH' ? { recordsAffected: f.recordsAffected === '' ? null : Number(f.recordsAffected) } : undefined,
  }), { success: (c) => `Case ${c.caseNo} logged: due ${date(c.dueDate)}`, invalidate: ['cases'], onSuccess: onClose });
  const needsCustomer = kind !== 'DATA_BREACH';
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Log a case"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={(needsCustomer && !customer) || f.subject.trim().length < 3 || f.details.trim().length < 10} onClick={() => save.mutate()}>Log case</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kind"><Select value={kind} onChange={(e) => { setKind(e.target.value); setF({ ...f, category: CASE_CATEGORIES[e.target.value][0] }); }} options={CASE_KINDS.map((k) => ({ value: k, label: CASE_KIND_LABELS[k] }))} /></Field>
        <Field label="Category"><Select value={f.category} onChange={set('category')} options={opts(CASE_CATEGORIES[kind])} /></Field>
        {needsCustomer && (
          <Field label="Customer *" className="sm:col-span-2">{fixedCustomer ? <p className="text-sm font-medium">{fullName(fixedCustomer)} <span className="text-xs text-slate-500">{fixedCustomer.customerNo}</span></p> : <CustomerPicker value={customer} onChange={setCustomer} autoFocus={false} />}</Field>
        )}
        {needsCustomer && detail.data?.loans?.length > 0 && (
          <Field label="Loan (if it is about one)"><Select value={f.loanId} onChange={set('loanId')} placeholder="None" options={detail.data.loans.map((l) => ({ value: l.id, label: `${l.loanNo} · ${humanize(l.status)}` }))} /></Field>
        )}
        <Field label="Received by"><Select value={f.channel} onChange={set('channel')} options={opts(CASE_CHANNELS)} /></Field>
        <Field label="Received on"><Input type="date" max={todayIso()} value={f.receivedDate} onChange={set('receivedDate')} /></Field>
        {kind === 'BUREAU_DISPUTE' && (
          <>
            <Field label="Bureau"><Select value={f.bureau} onChange={set('bureau')} options={BUREAUS.map((b) => ({ value: b, label: BUREAU_LABELS[b] }))} /></Field>
            <Field label="Bureau reference"><Input value={f.bureauReference} onChange={set('bureauReference')} /></Field>
          </>
        )}
        {kind === 'DATA_BREACH' && <Field label="People whose data was affected (about)"><Input inputMode="numeric" value={f.recordsAffected} onChange={set('recordsAffected')} /></Field>}
        <Field label="Subject *" className="sm:col-span-2"><Input value={f.subject} onChange={set('subject')} placeholder={kind === 'COMPLAINT' ? 'e.g. Charged twice for the processing fee' : ''} /></Field>
        <Field label="Details *" className="sm:col-span-2" hint="What the customer says happened, when, amounts, what they want"><Textarea rows={4} value={f.details} onChange={set('details')} /></Field>
        {can('cases.manage') && kind !== 'DATA_BREACH' && (
          <Field label="Owner"><Select value={f.assignedTo} onChange={set('assignedTo')} placeholder="Assign later" options={(staff.data ?? []).map((u) => ({ value: u.id, label: u.name }))} /></Field>
        )}
      </div>
      {kind === 'DATA_BREACH' && <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-900 ring-1 ring-rose-200">Only compliance sees breaches. Report it at once: the Data Protection Commission and the people affected must be told quickly.</p>}
    </Modal>
  );
}

const NOTE_LABEL = { NOTE: 'Note', ASSIGNED: 'Assigned', STARTED: 'Started', RESOLVED: 'Resolved', CLOSED: 'Closed', REOPENED: 'Reopened' };

function CaseModal({ id, onClose }) {
  const { can } = useAuth();
  const { data: c, isLoading } = useApi('case', `/cases/${id}`);
  const staff = useApi('users', '/users', { active: 'true' }, { enabled: !!c?.canManage });
  const [note, setNote] = useState('');
  const [mode, setMode] = useState(null); // 'resolve' | 'reopen' | 'deadline'
  const [r, setR] = useState({ resolution: '', customerInformedAt: todayIso(), customerInformedHow: 'PHONE', corrected: false, bureauUpdatedAt: '', reportedToDpcAt: '', peopleNotifiedAt: '', dueDate: '' });
  const inv = ['cases', 'case'];
  const update = useAction((body) => api.put(`/cases/${id}`, body), { success: 'Saved', invalidate: inv, onSuccess: () => { setNote(''); setMode(null); } });
  const resolve = useAction(() => api.post(`/cases/${id}/resolve`, {
    resolution: r.resolution,
    customerInformedAt: c.customer ? r.customerInformedAt : null,
    customerInformedHow: c.customer ? r.customerInformedHow : null,
    extra: c.kind === 'BUREAU_DISPUTE' ? { corrected: r.corrected, bureauUpdatedAt: r.bureauUpdatedAt || null } : c.kind === 'DATA_BREACH' ? { reportedToDpcAt: r.reportedToDpcAt || null, peopleNotifiedAt: r.peopleNotifiedAt || null } : undefined,
  }), { success: 'Case resolved', invalidate: inv, onSuccess: () => setMode(null) });
  const close = useAction(() => api.post(`/cases/${id}/close`, {}), { success: 'Case closed', invalidate: inv });
  const reopen = useAction(() => api.post(`/cases/${id}/reopen`, { note }), { success: 'Case reopened', invalidate: inv, onSuccess: () => { setNote(''); setMode(null); } });
  const setR2 = (k) => (e) => setR({ ...r, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const active = c && ['OPEN', 'IN_PROGRESS'].includes(c.status);
  return (
    <Modal open wide onClose={onClose} title={c ? `${c.caseNo}: ${c.subject}` : 'Case'}>
      {isLoading || !c ? <Loading /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge>{c.kindLabel}</Badge><StatusBadge status={c.status} />{c.overdue && <Badge tone="red">Overdue</Badge>}
            <span className="text-slate-600">{humanize(c.category)} · received {date(c.receivedDate)} by {humanize(c.channel).toLowerCase()} · due {date(c.dueDate)}</span>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-slate-500">Customer</dt><dd>{c.customer ? <Link className="text-brand-700" to={`/customers/${c.customer.id}`}>{fullName(c.customer)}</Link> : '—'}{c.loan && <> · <Link className="font-mono text-xs text-brand-700" to={`/loans/${c.loan.id}`}>{c.loan.loanNo}</Link></>}</dd></div>
            <div><dt className="text-xs text-slate-500">Owner</dt><dd>{c.assignee?.name ?? 'Not assigned'}</dd></div>
            <div><dt className="text-xs text-slate-500">Logged by</dt><dd>{c.creator?.name} · {c.branch?.name}</dd></div>
            {c.extra?.bureau && <div><dt className="text-xs text-slate-500">Bureau</dt><dd>{BUREAU_LABELS[c.extra.bureau] ?? c.extra.bureau}{c.extra.bureauReference ? ` · ${c.extra.bureauReference}` : ''}</dd></div>}
            {c.extra?.recordsAffected != null && <div><dt className="text-xs text-slate-500">People affected</dt><dd>{c.extra.recordsAffected}</dd></div>}
          </dl>
          <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{c.details}</p>
          {c.resolution && (
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
              <p className="font-semibold">Resolution · {c.resolver?.name} · {dateTime(c.resolvedAt)}</p>
              <p className="mt-1 whitespace-pre-line">{c.resolution}</p>
              {c.customerInformedAt && <p className="mt-1 text-xs">Customer told {date(c.customerInformedAt)}{c.customerInformedHow ? ` by ${humanize(c.customerInformedHow).toLowerCase()}` : ''}.</p>}
              {c.extra?.bureauUpdatedAt && <p className="mt-1 text-xs">Correction sent to the bureau {date(c.extra.bureauUpdatedAt)}.</p>}
              {c.extra?.reportedToDpcAt && <p className="mt-1 text-xs">Reported to the Data Protection Commission {date(c.extra.reportedToDpcAt)}.</p>}
              {c.extra?.peopleNotifiedAt && <p className="mt-1 text-xs">People affected told {date(c.extra.peopleNotifiedAt)}.</p>}
            </div>
          )}
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">What was done</p>
            <ul className="space-y-1 text-sm">
              {c.notes.map((n) => <li key={n.id}><span className="text-xs text-slate-500">{dateTime(n.createdAt)} · {n.author?.name} · {NOTE_LABEL[n.action]}</span>{n.note && <span className="block whitespace-pre-line">{n.note}</span>}</li>)}
            </ul>
          </div>

          {mode === 'resolve' ? (
            <div className="space-y-3 rounded-lg border border-slate-200 p-3">
              <Field label="What was done and the outcome *"><Textarea rows={3} value={r.resolution} onChange={setR2('resolution')} /></Field>
              {c.customer && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Customer told on *"><Input type="date" max={todayIso()} value={r.customerInformedAt} onChange={setR2('customerInformedAt')} /></Field>
                  <Field label="How"><Select value={r.customerInformedHow} onChange={setR2('customerInformedHow')} options={opts(CASE_CHANNELS)} /></Field>
                </div>
              )}
              {c.kind === 'BUREAU_DISPUTE' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={r.corrected} onChange={setR2('corrected')} />The record was wrong and has been corrected</label>
                  {r.corrected && <Field label="Correction sent to the bureau on *"><Input type="date" max={todayIso()} value={r.bureauUpdatedAt} onChange={setR2('bureauUpdatedAt')} /></Field>}
                </div>
              )}
              {c.kind === 'DATA_BREACH' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Reported to the Data Protection Commission on"><Input type="date" max={todayIso()} value={r.reportedToDpcAt} onChange={setR2('reportedToDpcAt')} /></Field>
                  <Field label="People affected told on"><Input type="date" max={todayIso()} value={r.peopleNotifiedAt} onChange={setR2('peopleNotifiedAt')} /></Field>
                </div>
              )}
              <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setMode(null)}>Cancel</Button><Button variant="success" loading={resolve.isPending} disabled={r.resolution.trim().length < 10} onClick={() => resolve.mutate()}>Resolve</Button></div>
            </div>
          ) : mode === 'deadline' ? (
            <div className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
              <Field label="New deadline"><Input type="date" min={todayIso()} value={r.dueDate} onChange={setR2('dueDate')} /></Field>
              <Field label="Why *"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <div className="flex justify-end gap-2 sm:col-span-2"><Button variant="secondary" onClick={() => setMode(null)}>Cancel</Button><Button loading={update.isPending} disabled={!r.dueDate || note.trim().length < 3} onClick={() => update.mutate({ dueDate: r.dueDate, note })}>Move deadline</Button></div>
            </div>
          ) : (
            <div className="space-y-2">
              {(active || mode === 'reopen') && <Field label={mode === 'reopen' ? 'Why it is reopened *' : 'Add a note'}><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === 'reopen' ? '' : 'e.g. Called the customer; checking the bank statement'} /></Field>}
              <div className="flex flex-wrap justify-end gap-2">
                {active && <Button variant="secondary" loading={update.isPending} disabled={!note.trim()} onClick={() => update.mutate({ note })}>Add note</Button>}
                {active && c.canManage && (
                  <Select className="w-48" value="" onChange={(e) => e.target.value && update.mutate({ assignedTo: Number(e.target.value) })} placeholder={c.assignee ? 'Change owner' : 'Assign to…'} options={(staff.data ?? []).map((u) => ({ value: u.id, label: u.name }))} />
                )}
                {active && c.canManage && <Button variant="secondary" onClick={() => setMode('deadline')}>Move deadline</Button>}
                {active && c.canManage && <Button variant="success" onClick={() => setMode('resolve')}>Resolve</Button>}
                {c.status === 'RESOLVED' && c.canManage && <Button variant="secondary" loading={close.isPending} onClick={() => close.mutate()}>Close</Button>}
                {!active && c.canManage && mode !== 'reopen' && <Button variant="secondary" onClick={() => setMode('reopen')}>Reopen</Button>}
                {mode === 'reopen' && <Button loading={reopen.isPending} disabled={note.trim().length < 5} onClick={() => reopen.mutate()}>Reopen</Button>}
              </div>
              {!c.canManage && can('cases.record') && <p className="text-right text-xs text-slate-500">A branch manager{c.kind === 'DATA_BREACH' ? ' (for breaches, compliance)' : ''} assigns and resolves cases.</p>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function MonthlyReport() {
  const [month, setMonth] = useState(lastMonth());
  const [kind, setKind] = useState('');
  const params = { month, kind: kind || undefined };
  const { data, isLoading } = useApi('cases-report', '/cases/report', params);
  return (
    <Card
      bodyClassName="p-0"
      actions={
        <span className="flex gap-1">
          <Button size="sm" variant="secondary" icon={FileDown} onClick={() => api.file('/cases/report', { ...params, format: 'pdf' }, { title: data?.title })}>PDF</Button>
          <Button size="sm" variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/cases/report', { ...params, format: 'xlsx' }, { download: true })}>Excel</Button>
        </span>
      }
      title="Monthly report"
    >
      <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
        <Input type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
        <Select className="w-56" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="Every kind" options={CASE_KINDS.map((k) => ({ value: k, label: CASE_KIND_LABELS[k] }))} />
      </div>
      {isLoading || !data ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
            {data.summary.map((s) => <div key={s.label}><p className="text-xs text-slate-500">{s.label}</p><p className="text-lg font-semibold">{s.value}</p></div>)}
          </div>
          <Table
            rows={data.rows}
            rowKey="caseNo"
            columns={[
              { key: 'caseNo', label: 'Case', render: (x) => <span className="font-mono text-xs">{x.caseNo}</span> },
              { key: 'received', label: 'Received', render: (x) => date(x.received) },
              { key: 'kind', label: 'Kind', render: (x) => <span className="text-xs">{x.kind}<span className="block text-slate-500">{x.category}</span></span> },
              { key: 'subject', label: 'Subject', primary: true, render: (x) => <span>{x.subject}<span className="block text-xs text-slate-500">{x.customer}</span></span> },
              { key: 'owner', label: 'Owner', hideOnMobile: true, render: (x) => x.owner },
              { key: 'status', label: 'Status', render: (x) => humanize(x.status) },
              { key: 'days', label: 'Days', align: 'right', render: (x) => x.days },
              { key: 'onTime', label: 'On time', render: (x) => <Badge tone={x.onTime === 'Yes' ? 'green' : x.onTime === 'Open' ? 'slate' : 'red'}>{x.onTime}</Badge> },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No cases in this month.</p>}
          />
        </>
      )}
    </Card>
  );
}
