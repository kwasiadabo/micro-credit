import { useEffect, useState } from 'react';
import { PartyPopper, Send } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { SENDER_ID_RE, SMS_TYPES, smsParts } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, dateTime, fullName, humanize, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, PageHeader, Pagination, Select, StatusBadge, Table, Tabs, Textarea, pageStart } from '../../components/ui.jsx';
import { useOpsSettings } from '../loans/LoanOps.jsx';
import { useBranches, useProducts, useRoles } from '../../lib/lookups.js';

const nf = (v) => Number(v ?? 0).toLocaleString('en-GB');

/**
 * This month's texts against the monthly allowance set by Variable-X. Texts never stop: those above the
 * allowance are added to next month's bill (Software vendor). Nothing shows when the company has no allowance.
 */
export function TextAllowance({ className = 'mb-4' }) {
  const { data: x } = useApi('sms-texts', '/ops/sms/texts', undefined, { staleTime: 60_000 });
  if (!x?.limited) return null;
  const pct = x.allowance ? Math.min(100, (x.used / x.allowance) * 100) : 100;
  return (
    <div className={`${className} rounded-lg px-4 py-3 text-sm ring-1 ${x.over ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-white text-slate-700 ring-slate-200'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span><b>Texts this month:</b> {nf(Math.min(x.used, x.allowance))} of {nf(x.allowance)} included used{!x.over && <> · <b>{nf(x.includedLeft)}</b> left</>}</span>
        {x.over && <span><b>{nf(x.extra)}</b> extra text{x.extra === 1 ? '' : 's'} so far ({money(x.extraCost)} at {money(x.rate)} each), added to next month's bill</span>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${x.over ? 'bg-amber-500' : x.low ? 'bg-amber-400' : 'bg-brand-600'}`} style={{ width: `${pct}%` }} /></div>
      {x.low && <p className="mt-1.5 text-xs text-amber-700">Almost used up. Texts keep going after that; each extra one costs {money(x.rate)} on next month's bill.</p>}
    </div>
  );
}

/** The SMS outbox. */
export default function MessagesPage() {
  const { can } = useAuth();
  const ops = useOpsSettings();
  const [search] = useSearchParams();
  const broadcastId = search.get('broadcastId') || undefined; // from Broadcast SMS → Messages
  const [params, setParams] = useState({ page: 1, status: '', q: '', delivery: '' });
  const { data } = useList('sms', '/ops/sms', { ...params, status: params.status || undefined, delivery: params.delivery || undefined, broadcastId });
  const waiting = useList('sms-review', '/ops/sms', { status: 'REVIEW', pageSize: 1 });
  const waitingCount = waiting.data?.meta?.total ?? 0;
  const send = useAction(() => api.post('/ops/sms/dispatch'), { success: (r) => `${r.sent} sent, ${r.failed} failed`, invalidate: ['sms'] });
  // Messages waiting for review (or about to go) can be selected: send the ticked ones, or take customers off.
  const [picked, setPicked] = useState(new Set());
  const selectable = (data?.data ?? []).filter((m) => m.status === 'REVIEW' || m.status === 'QUEUED');
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = [...picked];
  const release = useAction(() => api.post('/ops/sms/release', { ids }), { success: (r) => `${r.released} message${r.released === 1 ? '' : 's'} sent to the provider`, invalidate: ['sms', 'sms-review'], onSuccess: () => setPicked(new Set()) });
  const remove = useAction(() => api.post('/ops/sms/remove', { ids }), { success: (r) => `${r.removed} customer${r.removed === 1 ? '' : 's'} taken off — not sent`, invalidate: ['sms', 'sms-review'], onSuccess: () => setPicked(new Set()) });
  const reminders = useAction(() => api.post('/ops/sms/reminders'), { success: (r) => `${r.queued} reminders queued`, invalidate: ['sms'] });
  return (
    <>
      <PageHeader
        title="Messages"
        subtitle={`Text messages to customers: receipts, payout notices, reminders and arrears notices. Provider: ${ops.data?.smsProvider === 'log' ? 'none yet (messages are recorded, not sent)' : ops.data?.smsProvider ?? '…'}.`}
        actions={can('ops.settings') && <><Button variant="secondary" loading={reminders.isPending} onClick={() => reminders.mutate()}>Queue today's reminders</Button><Button icon={Send} loading={send.isPending} onClick={() => send.mutate()}>Send queued now</Button></>}
      />
      <TextAllowance />
      {waitingCount > 0 && params.status !== 'REVIEW' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <span><b>{waitingCount}</b> reminder{waitingCount === 1 ? '' : 's'} waiting for review: untick any customer who should not get one, then send.</span>
          <Button size="sm" onClick={() => { setParams({ page: 1, status: 'REVIEW', q: '' }); setPicked(new Set()); }}>Review</Button>
        </div>
      )}
      <Card bodyClassName="p-0">
        {selectable.length > 0 && can('sms.manage') && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-sm">
            <span className="mr-auto text-slate-600">{picked.size ? `${picked.size} selected` : 'Tick the messages to send or remove'}</span>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(selectable.map((m) => m.id)))}>Select all</Button>
            <Button size="sm" variant="ghost" disabled={!picked.size} onClick={() => setPicked(new Set())}>Clear</Button>
            <Button size="sm" variant="secondary" disabled={!picked.size} loading={remove.isPending} onClick={() => window.confirm(`Take ${picked.size} customer${picked.size === 1 ? '' : 's'} off? Their message${picked.size === 1 ? '' : 's'} will not be sent.`) && remove.mutate()}>Remove selected</Button>
            <Button size="sm" icon={Send} disabled={!selectable.some((m) => m.status === 'REVIEW' && picked.has(m.id))} loading={release.isPending} onClick={() => release.mutate()}>Send selected</Button>
          </div>
        )}
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <Input className="min-w-56 flex-1" placeholder="Phone or text" value={params.q} onChange={(e) => setParams({ ...params, q: e.target.value, page: 1 })} />
          <Select className="w-44" value={params.status} onChange={(e) => { setParams({ ...params, status: e.target.value, page: 1 }); setPicked(new Set()); }} placeholder="Any status" options={[['REVIEW', 'Waiting for review'], ['QUEUED', 'Queued'], ['SENT', 'Sent'], ['FAILED', 'Failed'], ['SKIPPED', 'Skipped'], ['CANCELLED', 'Removed']].map(([value, label]) => ({ value, label }))} />
          <Select className="w-48" value={params.delivery} onChange={(e) => setParams({ ...params, delivery: e.target.value, page: 1 })} placeholder="Any delivery" aria-label="Delivery" options={[['DELIVERED', 'Delivered'], ['NOT_DELIVERED', 'Not delivered'], ['NONE', 'Sent, no report yet']].map(([value, label]) => ({ value, label }))} />
        </div>
        <Table
          dense
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          columns={[
            ...(selectable.length && can('sms.manage') ? [{ key: 'pick', label: '', render: (m) => ((m.status === 'REVIEW' || m.status === 'QUEUED') ? <input type="checkbox" className="size-4 accent-brand-700" checked={picked.has(m.id)} onChange={() => toggle(m.id)} onClick={(e) => e.stopPropagation()} aria-label={`Select message to ${m.customer ? fullName(m.customer) : m.phone}`} /> : null) }] : []),
            { key: 'at', label: 'When', render: (m) => <span className="text-xs">{dateTime(m.createdAt)}</span> },
            { key: 'to', label: 'To', render: (m) => <span>{m.customer ? fullName(m.customer) : m.user ? <>{m.user.name} <Badge>Staff</Badge></> : m.event === 'INVESTMENT' ? <Badge tone="blue">Funder</Badge> : ''}<span className="block text-xs text-slate-500">{m.phone}</span></span> },
            { key: 'event', label: 'Kind', render: (m) => humanize(m.event) },
            { key: 'body', label: 'Message', primary: true, render: (m) => <span className="text-xs">{m.body}</span> },
            { key: 'status', label: 'Status', render: (m) => <span title={m.error ?? ''}><StatusBadge status={m.status} />{m.error && <span className="block text-[11px] text-slate-500">{m.error}</span>}{m.status === 'SENT' && <Delivery m={m} />}</span> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No messages yet.</p>}
        />
        <Pagination meta={data?.meta} onPage={(page) => setParams((p) => ({ ...p, page }))} />
      </Card>
    </>
  );
}

const TEMPLATE_LABEL = { REPAYMENT: 'Repayment receipt', DISBURSEMENT: 'Loan paid out', DUE_REMINDER: 'Payment due reminder', ARREARS: 'Arrears notice', PROMISE: 'Promise reminder' };
const ROLE_LABEL = { BRANCH_MANAGER: 'Branch manager', ADMIN: 'Administrator' };
const cedi = (m) => (m == null ? '' : (m / 100).toFixed(2));

/** SMS wording, approval limits, early settlement and commission rules. */
export function OpsSettingsPage() {
  const { data, isLoading } = useOpsSettings();
  const roles = useRoles();
  const products = useProducts();
  const branches = useBranches();
  const [f, setF] = useState(null);
  const [tab, setTab] = useState('sms');
  useEffect(() => {
    if (data) setF({ sms: { ...data.sms, arrearsDays: data.sms.arrearsDays.join(', ') }, approvals: { secondApprover: data.approvals.secondApprover !== false, committeeFrom: cedi(data.approvals.committeeFrom), limits: Object.fromEntries(Object.entries(data.approvals.limits).map(([k, v]) => [k, cedi(v)])), productLimits: Object.fromEntries(Object.entries(data.approvals.productLimits ?? {}).map(([k, v]) => [k, cedi(v)])), branchLimits: Object.fromEntries(Object.entries(data.approvals.branchLimits ?? {}).map(([k, v]) => [k, cedi(v)])), approverCannotDisburse: !!data.approvals.approverCannotDisburse, restructureHeadOfficeFrom: cedi(data.approvals.restructureHeadOfficeFrom) }, repayments: { onlyWhenDue: data.repayments?.onlyWhenDue !== false }, settlement: { rebatePct: String(data.settlement.rebatePct) }, commission: Object.fromEntries(Object.entries(data.commission).map(([k, v]) => [k, String(v)])), collections: { eveningAlert: data.collections?.eveningAlert !== false, eveningAt: data.collections?.eveningAt ?? '18:00', block: data.collections?.blockAfterDays != null, blockAfterDays: String(data.collections?.blockAfterDays ?? 1), blockSince: data.collections?.blockSince ?? null }, fieldApp: { enabled: data.fieldApp?.enabled === true }, askSikaDesk: { enabled: data.askSikaDesk?.enabled === true }, sikaba: { enabled: data.sikaba?.enabled === true } });
  }, [data]);
  const save = useAction(() => api.put('/ops/settings', {
    sms: { enabled: f.sms.enabled, types: f.sms.types, senderId: (f.sms.senderId ?? '').trim() || null, reviewBulk: f.sms.reviewBulk ?? true, templates: f.sms.templates, holidayGreetings: f.sms.holidayGreetings, quietHours: f.sms.quietHours, receiptCheck: f.sms.receiptCheck, reminderDaysBefore: Number(f.sms.reminderDaysBefore), arrearsDays: f.sms.arrearsDays.split(/[,\s]+/).filter(Boolean).map(Number) },
    approvals: {
      secondApprover: f.approvals.secondApprover,
      committeeFrom: f.approvals.committeeFrom || null,
      limits: Object.fromEntries(Object.entries(f.approvals.limits).map(([k, v]) => [k, v || null])),
      // A blank ceiling is no ceiling: left out.
      productLimits: Object.fromEntries(Object.entries(f.approvals.productLimits).filter(([, v]) => String(v).trim())),
      branchLimits: Object.fromEntries(Object.entries(f.approvals.branchLimits).filter(([, v]) => String(v).trim())),
      approverCannotDisburse: f.approvals.approverCannotDisburse,
      restructureHeadOfficeFrom: f.approvals.restructureHeadOfficeFrom || null,
    },
    repayments: { onlyWhenDue: f.repayments.onlyWhenDue },
    settlement: { rebatePct: Number(f.settlement.rebatePct) },
    commission: Object.fromEntries(Object.entries(f.commission).map(([k, v]) => [k, Number(v)])),
    collections: { eveningAlert: f.collections.eveningAlert, eveningAt: f.collections.eveningAt, blockAfterDays: f.collections.block ? Number(f.collections.blockAfterDays) : null },
    fieldApp: { enabled: f.fieldApp.enabled },
    askSikaDesk: { enabled: f.askSikaDesk.enabled },
    sikaba: { enabled: f.sikaba.enabled },
  }), { success: 'Operations settings saved', invalidate: ['ops-settings'] });
  if (isLoading || !f) return <Loading />;
  const senderBad = !!(f.sms.senderId ?? '').trim() && !SENDER_ID_RE.test((f.sms.senderId ?? '').trim());
  const set = (path, v) => setF((x) => { const y = structuredClone(x); const ks = path.split('.'); let o = y; ks.slice(0, -1).forEach((k) => (o = o[k])); o[ks.at(-1)] = v; return y; });
  return (
    <>
      <PageHeader title="Operations settings" subtitle="Customer messages, loan approval limits, daily accounts, early settlement and officer commission." actions={<Button loading={save.isPending} disabled={senderBad} onClick={() => save.mutate()}>Save</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'sms', label: 'Text messages' }, { value: 'approvals', label: 'Approval limits' }, { value: 'collections', label: 'Daily accounts & apps' }, { value: 'money', label: 'Settlement & commission' }]} />
      {tab === 'sms' && (
        <Card>
          <TextAllowance />
          <div className="mb-4 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.sms.enabled} onChange={(e) => set('sms.enabled', e.target.checked)} />Send text messages</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.sms.reviewBulk ?? true} onChange={(e) => set('sms.reviewBulk', e.target.checked)} />Check reminders and arrears notices before they are sent</label>
            <Badge>{data.smsProvider === 'log' ? 'No SMS provider set: messages are recorded only' : `Provider: ${data.smsProvider}`}</Badge>
            <Badge>{data.momoMode === 'off' ? 'MTN MoMo: off' : `MTN MoMo: ${data.momoMode}`}</Badge>
          </div>
          <fieldset className={`mb-4 rounded-xl p-3 ring-1 ring-slate-200 ${f.sms.enabled ? '' : 'opacity-60'}`} aria-label="Texts the company subscribes to">
            <legend className="px-1 text-sm font-medium text-slate-700">Texts the company subscribes to</legend>
            <p className="mb-2 text-xs text-slate-500">Untick a kind to stop it for every customer. Holiday greetings have their own switch further down.{f.sms.enabled ? '' : ' All texts are off while "Send text messages" is unticked.'}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(SMS_TYPES).map(([k, [label, when]]) => (
                <label key={k} className="flex items-start gap-2 rounded-lg px-1 py-1 text-sm hover:bg-slate-50">
                  <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.sms.types?.[k] !== false} disabled={!f.sms.enabled} onChange={(e) => set(`sms.types.${k}`, e.target.checked)} />
                  <span><span className="font-medium text-slate-800">{label}</span><span className="block text-xs text-slate-500">{when}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <Field label="Sender ID" error={senderBad ? '3 to 11 letters, digits, spaces, dashes, dots or &' : null} hint={`The name customers see as the sender. It must match exactly the sender ID approved by your SMS provider. Leave empty for the server's default${data.smsDefaultSender ? ` (${data.smsDefaultSender})` : ''}.`}>
              <Input value={f.sms.senderId ?? ''} maxLength={11} onChange={(e) => set('sms.senderId', e.target.value)} placeholder={data.smsDefaultSender ?? 'FTG'} />
            </Field>
            <div className="hidden sm:block" />
            <Field label="Remind this many days before a payment is due"><Input type="number" min={0} max={7} value={f.sms.reminderDaysBefore} onChange={(e) => set('sms.reminderDaysBefore', e.target.value)} /></Field>
            <Field label="Arrears notices on these days late"><Input value={f.sms.arrearsDays} onChange={(e) => set('sms.arrearsDays', e.target.value)} placeholder="1, 7, 30" /></Field>
            {f.sms.quietHours && (
              <div className="sm:col-span-2">
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.sms.quietHours.enabled} onChange={(e) => set('sms.quietHours.enabled', e.target.checked)} /><span>Quiet hours<span className="block text-xs text-slate-500">Reminders, arrears notices, promise reminders and broadcasts are not sent between these times; they go out when the quiet hours end. Receipts and payout notices always go at once.</span></span></label>
                {f.sms.quietHours.enabled && (
                  <div className="mt-2 grid max-w-sm grid-cols-2 gap-3">
                    <Field label="From"><Input type="time" value={f.sms.quietHours.from} onChange={(e) => set('sms.quietHours.from', e.target.value)} /></Field>
                    <Field label="Until"><Input type="time" value={f.sms.quietHours.to} onChange={(e) => set('sms.quietHours.to', e.target.value)} /></Field>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="space-y-3">
            {Object.keys(TEMPLATE_LABEL).map((k) => (
              <Field key={k} label={TEMPLATE_LABEL[k]} hint={`${f.sms.templates[k].length} characters (160 = one SMS)`}><Textarea rows={2} value={f.sms.templates[k]} onChange={(e) => set(`sms.templates.${k}`, e.target.value)} /></Field>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Placeholders: {'{name} {loanNo} {amount} {balance} {dueDate} {receiptNo} {days} {arrears} {instalment} {company} {phone}'} ({'{phone}'} = the branch phone). Customers who opt out (customer record) get nothing.</p>
          {f.sms.receiptCheck && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <p className="text-sm font-medium text-slate-800">Receipt check</p>
              <p className="mb-2 text-xs text-slate-500">A line added to the texts ticked below, so a customer who pays a loan officer and gets no text receipt calls the office. {'{phone}'} is the branch phone (Branches), else the company phone (Company profile); with neither, the line is left off.</p>
              <Field label="Line" hint={`${f.sms.receiptCheck.text.length} characters. Adding it can make a text two SMS parts.`}><Input value={f.sms.receiptCheck.text} maxLength={160} onChange={(e) => set('sms.receiptCheck.text', e.target.value)} /></Field>
              <div className="mt-2 flex flex-wrap gap-4">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={!!f.sms.receiptCheck.DISBURSEMENT} onChange={(e) => set('sms.receiptCheck.DISBURSEMENT', e.target.checked)} />On payout notices</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={!!f.sms.receiptCheck.DUE_REMINDER} onChange={(e) => set('sms.receiptCheck.DUE_REMINDER', e.target.checked)} />On payment due reminders</label>
              </div>
            </div>
          )}
          <HolidayGreetings value={f.sms.holidayGreetings} onChange={(v) => set('sms.holidayGreetings', v)} />
        </Card>
      )}
      {tab === 'collections' && (
        <div className="space-y-5">
        <Card title="Daily accounts">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.collections.eveningAlert} onChange={(e) => set('collections.eveningAlert', e.target.checked)} /><span>Evening text to managers<span className="block text-xs text-slate-500">At this time each branch's managers (people who take daily accounts in the branch, else head office) get a text naming the loan officers who have not yet accounted for the day, and any earlier days still open. Needs a phone number on their user account.</span></span></label>
          {f.collections.eveningAlert && <div className="mt-2 max-w-40"><Field label="Time"><Input type="time" value={f.collections.eveningAt} onChange={(e) => set('collections.eveningAt', e.target.value)} /></Field></div>}
          <label className="mt-5 flex items-start gap-2 border-t border-slate-100 pt-4 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.collections.block} onChange={(e) => set('collections.block', e.target.checked)} /><span>Stop loan officers collecting while an old day is not accounted for<span className="block text-xs text-slate-500">They can't take a payment, record a group payment, deposit or susu contribution, or download a collection sheet until their manager takes the account. Payments already taken on the field app offline still sync. Only days from when this is switched on count.</span></span></label>
          {f.collections.block && (
            <div className="mt-2 max-w-sm">
              <Field label="Days allowed to account" hint={`1 = a day must be accounted for by the end of the next day.${f.collections.blockSince ? ` Counting days from ${date(f.collections.blockSince)}.` : ''}`}><Input type="number" min={1} max={30} value={f.collections.blockAfterDays} onChange={(e) => set('collections.blockAfterDays', e.target.value)} /></Field>
            </div>
          )}
        </Card>
        <Card title="Field app">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.fieldApp.enabled} onChange={(e) => set('fieldApp.enabled', e.target.checked)} /><span>Make the Field app available<span className="block text-xs text-slate-500">Off: the Field app is hidden from the menu, phones can't download a collection list and nothing new can be recorded in it. Payments already recorded on a phone can still be sent to the office. On: officers who can take payments get <i>Field app (offline)</i> to collect and record visits without signal. Every change is in the audit log.</span></span></label>
        </Card>
        <Card title="AI helpers">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.askSikaDesk.enabled} onChange={(e) => set('askSikaDesk.enabled', e.target.checked)} /><span>Make Ask SikaDesk available<span className="block text-xs text-slate-500">Off: <i>Ask SikaDesk</i> is hidden from the menu and the phone's bottom bar, and no questions can be asked. On: staff whose role has the <i>Ask SikaDesk</i> responsibility (managers and administrators as installed) can ask about loans, collections, arrears and staff performance in plain English.</span></span></label>
          <label className="mt-5 flex items-start gap-2 border-t border-slate-100 pt-4 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.sikaba.enabled} onChange={(e) => set('sikaba.enabled', e.target.checked)} /><span>Make Sikaba available<span className="block text-xs text-slate-500">Off: the <i>Sikaba</i> button in the top bar and <i>Ask Sikaba</i> at the bottom of the screen are hidden, and no questions can be asked. Help &amp; manual still has every answer. On: everyone signed in can ask Sikaba how to use SikaDesk. Past conversations stay under Sikaba chat history either way.</span></span></label>
          <p className="mt-4 text-xs text-slate-500">Both use the company's AI allowance and need the Anthropic API key in the server settings. Every change is in the audit log.</p>
        </Card>
        </div>
      )}
      {tab === 'sms' && (
        <SmsCheck />
      )}
      {tab === 'approvals' && (
        <Card>
          <p className="mb-3 text-sm text-slate-600">The largest loan (or group loan total) each role may approve alone. Blank = no limit. A role that may approve loans but has no limit set cannot approve until one is entered. Loans at or above the committee amount need two different approvers.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[...new Set([...(roles.data ?? []).filter((r) => r.active && r.permissions.includes('loans.approve')).map((r) => r.code), ...Object.keys(f.approvals.limits)])].map((r) => {
              const configured = Object.hasOwn(f.approvals.limits, r);
              const name = roles.data?.find((x) => x.code === r)?.name ?? ROLE_LABEL[r] ?? r;
              return <Field key={r} label={`${name} limit (GH₵)`} hint={configured ? undefined : 'Not set: this role can\'t approve yet'}><Input inputMode="decimal" value={configured ? f.approvals.limits[r] : ''} onChange={(e) => set(`approvals.limits.${r}`, e.target.value)} placeholder={configured ? 'No limit' : 'Not set'} /></Field>;
            })}
            <Field label="Credit committee from (GH₵)"><Input inputMode="decimal" value={f.approvals.committeeFrom} onChange={(e) => set('approvals.committeeFrom', e.target.value)} placeholder="Never" /></Field>
          </div>
          <div className="mt-5 grid gap-5 border-t border-slate-100 pt-4 lg:grid-cols-2">
            <div>
              <p className="text-sm font-medium text-slate-800">Ceilings by product</p>
              <p className="mb-2 text-xs text-slate-500">For approvers outside head office: above this, loans of the product go to head office, whatever the role&apos;s own limit. Blank = only the role limit.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(products.data ?? []).map((p) => <Field key={p.id} label={`${p.name} (GH₵)`}><Input inputMode="decimal" value={f.approvals.productLimits[p.id] ?? ''} onChange={(e) => set(`approvals.productLimits.${p.id}`, e.target.value)} placeholder="Role limit" /></Field>)}
              </div>
            </div>
            <div>
              <p className="text-sm font-medium text-slate-800">Ceilings by branch</p>
              <p className="mb-2 text-xs text-slate-500">For approvers outside head office: above this, the branch&apos;s loans go to head office. Blank = only the role limit.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(branches.data ?? []).map((b) => <Field key={b.id} label={`${b.name} (GH₵)`}><Input inputMode="decimal" value={f.approvals.branchLimits[b.id] ?? ''} onChange={(e) => set(`approvals.branchLimits.${b.id}`, e.target.value)} placeholder="Role limit" /></Field>)}
              </div>
            </div>
          </div>
          <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
            <Field label="Restructures by head office from (GH₵ principal left)" hint="Blank = any approver with the permission"><Input inputMode="decimal" value={f.approvals.restructureHeadOfficeFrom} onChange={(e) => set('approvals.restructureHeadOfficeFrom', e.target.value)} placeholder="Never" /></Field>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.approvals.approverCannotDisburse} onChange={(e) => set('approvals.approverCannotDisburse', e.target.checked)} /><span>Whoever approved a loan may not also pay it out<span className="block text-xs text-slate-500">Covers every approver of a committee loan. Someone else with the pay-out permission disburses it.</span></span></label>
          <label className="mt-5 flex items-start gap-2 border-t border-slate-100 pt-4 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.approvals.secondApprover} onChange={(e) => set('approvals.secondApprover', e.target.checked)} /><span>Second approver for reversals, restructures and write-offs<span className="block text-xs text-slate-500">Reversing a repayment, group payment, previous-system payment or collateral payment, restructuring a loan and writing one off are sent for approval instead of done at once. Someone else who may do the same approves it (then it is done) or rejects it, on Approvals → Reversals &amp; write-offs.</span></span></label>
        </Card>
      )}
      {tab === 'money' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Repayments">
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.repayments.onlyWhenDue} onChange={(e) => set('repayments.onlyWhenDue', e.target.checked)} /><span>No repayments before the first due date<span className="block text-xs text-slate-500">Until a loan's first instalment is due, Take payment, Post repayment, Record group payment and MoMo request are off and field payments are refused; after that, payments are taken any day. Paying off a whole loan early is still done with Settle early.</span></span></label>
          </Card>
          <Card title="Early settlement">
            <Field label="Rebate on interest and charges not yet due (%)" hint="100 = the customer pays no interest for the remaining term"><Input inputMode="decimal" value={f.settlement.rebatePct} onChange={(e) => set('settlement.rebatePct', e.target.value)} /></Field>
          </Card>
          <Card title="Officer commission">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="% of income collected"><Input inputMode="decimal" value={f.commission.ratePct} onChange={(e) => set('commission.ratePct', e.target.value)} /></Field>
              <Field label="Full while PAR30 ≤ %"><Input inputMode="decimal" value={f.commission.par30FullUpTo} onChange={(e) => set('commission.par30FullUpTo', e.target.value)} /></Field>
              <Field label="None from PAR30 %"><Input inputMode="decimal" value={f.commission.par30ZeroFrom} onChange={(e) => set('commission.par30ZeroFrom', e.target.value)} /></Field>
            </div>
            <p className="mt-2 text-xs text-slate-500">Income = interest, charges and penalties collected on the officer's loans in the month. Between the two PAR levels the commission falls in a straight line. Example at 5%: {money(100_000)} income → {money(5_000)}.</p>
          </Card>
        </div>
      )}
    </>
  );
}

/** Holiday greetings: on/off, wording, and what goes out next (sent by the 08:00 job on every public holiday). */
function HolidayGreetings({ value, onChange }) {
  const v = value ?? { enabled: true, staff: false, template: '' };
  const next = useApi('holiday-next', '/ops/sms/holiday-greetings/next');
  const sendNow = useAction(() => api.post('/ops/sms/holiday-greetings'), {
    success: (r) => (r.sent ? `${r.holiday}: greeting sent to ${r.total} people` : r.reason),
    invalidate: ['holiday-next', 'broadcasts', 'sms'],
  });
  const n = next.data;
  const isToday = n && n.date === todayIso();
  const parts = smsParts(v.template.replace('{holiday}', 'Independence Day').replace('{name}', 'Abenaa').replace('{company}', 'First Time Grade Consult'));
  return (
    <section className="mt-6 border-t border-slate-100 pt-5" aria-labelledby="holiday-greetings">
      <h3 id="holiday-greetings" className="flex items-center gap-2 font-semibold"><PartyPopper className="size-4 text-brand-700" />Holiday greetings</h3>
      <p className="mt-1 text-sm text-slate-600">At 08:00 on every public holiday in <Link className="text-brand-700 underline" to="/admin/calendar">Calendar &amp; holidays</Link>, every active customer gets a greeting (once per holiday). A holiday can have its own message, or none.</p>
      <div className="mt-3 flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={v.enabled} onChange={(e) => onChange({ ...v, enabled: e.target.checked })} />Send holiday greetings</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={v.staff} onChange={(e) => onChange({ ...v, staff: e.target.checked })} />Greet staff too</label>
      </div>
      <Field className="mt-3" label="Greeting (holidays without their own message)" hint={`Placeholders: {holiday} {name} {company}. About ${parts.chars} characters: ${parts.parts} SMS each${parts.unicode ? ' (a special character makes it Unicode: write GHS, plain quotes)' : ''}.`}>
        <Textarea rows={2} value={v.template} onChange={(e) => onChange({ ...v, template: e.target.value })} />
      </Field>
      <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
        {next.isLoading ? 'Looking for the next holiday…' : !n ? 'No holidays with a greeting in the next year. Add them under Calendar & holidays.' : (
          <>
            <p><span className="text-slate-500">{isToday ? 'Today' : 'Next'}:</span> <b>{n.holiday}</b>, {date(n.date)} {n.custom && <Badge tone="blue">Own message</Badge>} {n.sent && <Badge tone="green">Sent to {n.sent.recipients}</Badge>}</p>
            <p className="mt-1 text-slate-600">“{n.message}”</p>
            {isToday && !n.sent && v.enabled && <Button className="mt-2" size="sm" icon={Send} loading={sendNow.isPending} onClick={() => sendNow.mutate()}>Send today's greeting now</Button>}
          </>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">Save the page to keep changes. Sent greetings are listed under Broadcast SMS.</p>
    </section>
  );
}

/** What the provider reported after accepting a sent message. */
const DELIVERY = { DELIVERED: ['green', 'Delivered'], NOT_DELIVERED: ['red', 'Not delivered'], PENDING: ['amber', 'On its way'], OTHER: ['slate', 'Reported'] };
function Delivery({ m }) {
  const [tone, word] = DELIVERY[m.delivery] ?? ['slate', 'No delivery report'];
  return (
    <span className="mt-1 block" title={m.deliveredAt ? `Reported ${dateTime(m.deliveredAt)}` : 'The provider accepted it; it has not said yet whether it reached the phone.'}>
      {m.delivery ? <Badge tone={tone}>{word}</Badge> : <span className="text-[11px] text-slate-500">{word}</span>}
      {m.deliveryNote && m.delivery !== 'DELIVERED' && <span className="block text-[11px] text-slate-500">{m.deliveryNote}</span>}
    </span>
  );
}

/** Long addresses and references wrap inside their own column. */
const Code = ({ children }) => <span className="break-all font-mono text-xs font-normal">{children}</span>;

/** Label / value rows for the SMS check: labels on the left, values that wrap in their own space (stacked on phones). */
function CheckList({ title, rows }) {
  return (
    <section className="rounded-lg ring-1 ring-slate-200">
      <h3 className="border-b border-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <dl className="divide-y divide-slate-100">
        {rows.filter(Boolean).map(([k, v]) => (
          <div key={k} className="grid gap-0.5 px-3 py-2 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-3">
            <dt className="text-slate-500">{k}</dt>
            <dd className="min-w-0 break-words font-medium text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const DELIVERY_WORD = { DELIVERED: 'delivered', NOT_DELIVERED: 'not delivered', PENDING: 'on their way', OTHER: 'with another report', NONE: 'with no report yet' };
const STATUS_WORD = { SENT: 'sent', FAILED: 'failed', QUEUED: 'still queued', SKIPPED: 'skipped', REVIEW: 'waiting for review', CANCELLED: 'removed' };

/** SMS check: send one text straight to the provider and show what the server is set up with and what came back. */
function SmsCheck() {
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState(null);
  const test = useAction((p) => api.post('/ops/sms/test', { phone: p }), { onSuccess: setResult });
  const r = result;
  return (
    <Card title="SMS check" className="mt-4">
      <p className="mb-3 text-sm text-slate-600">
        Sends one text straight to the SMS provider and shows its reply, how the server is set up, and the messages of the last 7 days. Use it when customers say they are not getting texts.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Send a test text to"><Input className="w-56" inputMode="tel" placeholder="024 000 0000" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Button icon={Send} loading={test.isPending} disabled={phone.replace(/\D/g, '').length < 9} onClick={() => test.mutate(phone)}>Send test</Button>
      </div>
      {r && (
        <div className="mt-4 space-y-3 text-sm">
          <div className={`rounded-lg px-3 py-2 ring-1 ${r.accepted ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-rose-50 text-rose-800 ring-rose-200'}`}>
            {r.accepted ? (
              <>Accepted by {r.setup.provider} for <b>{r.numberSentAs}</b> in {(r.ms / 1000).toFixed(1)}s. If the phone does not get it within a few minutes, the provider accepted it but did not deliver it: ask them about the sender ID <b>{r.setup.senderId}</b> and this number. {r.setup.deliveryReports ? 'Its delivery report will show in the list above.' : ''}</>
            ) : (
              <><b>Not sent:</b> {r.error}</>
            )}
            {r.reply && <div className="mt-1 break-all font-mono text-xs opacity-80">{r.reply}</div>}
          </div>
          {!r.enabled && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200"><b>Send text messages</b> is switched off above, so customers get no texts (they are recorded as skipped).</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            <CheckList
              title="How the server is set up"
              rows={[
                ['Provider', r.setup.provider === 'log' ? 'none (log): messages are recorded, never sent' : r.setup.provider],
                ['Sender ID', r.setup.senderId],
                r.setup.credentials && ['Login details', r.setup.credentials],
                r.setup.numberFormat && ['Numbers sent as', r.setup.numberFormat === 'local' ? 'local (0XXXXXXXXX)' : 'international (233XXXXXXXXX)'],
                r.setup.address && ['Provider address', <Code key="a">{r.setup.address}</Code>],
                r.setup.provider === 'nalo' && ['Delivery reports', r.setup.deliveryReports ? <>On, sent back to <Code>{r.setup.deliveryReports}</Code></> : 'Off: the server has no https address (WEB_ORIGIN or SMS_DELIVERY_URL)'],
              ]}
            />
            <CheckList
              title="Recent messages"
              rows={[
                ['Last message sent', r.lastSent ? (
                  <>
                    {dateTime(r.lastSent.at)} to {r.lastSent.phone}
                    <span className="block text-xs font-normal text-slate-500">
                      {r.lastSent.delivery ? `${DELIVERY_WORD[r.lastSent.delivery] ?? r.lastSent.delivery}${r.lastSent.deliveryNote ? ` (${r.lastSent.deliveryNote})` : ''}` : 'No delivery report yet'}
                    </span>
                    {r.lastSent.providerRef && r.lastSent.providerRef !== r.lastSent.provider && <span className="block text-xs font-normal text-slate-500">Ref <Code>{r.lastSent.providerRef}</Code></span>}
                  </>
                ) : 'none yet'],
                ['Last 7 days', Object.keys(r.lastWeek).length ? Object.entries(r.lastWeek).map(([k, n]) => `${n} ${STATUS_WORD[k] ?? k.toLowerCase()}`).join(', ') : 'no messages'],
                Object.keys(r.deliveryLastWeek ?? {}).length > 0 && ['Delivery of those sent', Object.entries(r.deliveryLastWeek).map(([k, n]) => `${n} ${DELIVERY_WORD[k] ?? k.toLowerCase()}`).join(', ')],
              ]}
            />
          </div>
          {r.recentProblems.length > 0 && (
            <section className="rounded-lg ring-1 ring-slate-200">
              <h3 className="border-b border-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Latest problems</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {r.recentProblems.map((m) => (
                  <li key={m.id} className="min-w-0 break-words px-3 py-2">
                    <span className="text-slate-500">{dateTime(m.at)} · {m.phone} · {STATUS_WORD[m.status] ?? m.status}{m.attempts ? ` after ${m.attempts} tr${m.attempts === 1 ? 'y' : 'ies'}` : ''}</span>
                    <span className="block text-rose-700">{m.error}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Card>
  );
}
