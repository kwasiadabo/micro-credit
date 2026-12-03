import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { dateTime, fullName, humanize, money } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, PageHeader, Pagination, Select, StatusBadge, Table, Tabs, Textarea, pageStart } from '../../components/ui.jsx';
import { useOpsSettings } from '../loans/LoanOps.jsx';
import { useRoles } from '../../lib/lookups.js';

/** The SMS outbox. */
export default function MessagesPage() {
  const { can } = useAuth();
  const ops = useOpsSettings();
  const [params, setParams] = useState({ page: 1, status: '', q: '' });
  const { data } = useList('sms', '/ops/sms', { ...params, status: params.status || undefined });
  const send = useAction(() => api.post('/ops/sms/dispatch'), { success: (r) => `${r.sent} sent, ${r.failed} failed`, invalidate: ['sms'] });
  const reminders = useAction(() => api.post('/ops/sms/reminders'), { success: (r) => `${r.queued} reminders queued`, invalidate: ['sms'] });
  return (
    <>
      <PageHeader
        title="Messages"
        subtitle={`Text messages to customers: receipts, payout notices, reminders and arrears notices. Provider: ${ops.data?.smsProvider === 'log' ? 'none yet (messages are recorded, not sent)' : ops.data?.smsProvider ?? '…'}.`}
        actions={can('ops.settings') && <><Button variant="secondary" loading={reminders.isPending} onClick={() => reminders.mutate()}>Queue today's reminders</Button><Button icon={Send} loading={send.isPending} onClick={() => send.mutate()}>Send queued now</Button></>}
      />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <Input className="min-w-56 flex-1" placeholder="Phone or text" value={params.q} onChange={(e) => setParams({ ...params, q: e.target.value, page: 1 })} />
          <Select className="w-40" value={params.status} onChange={(e) => setParams({ ...params, status: e.target.value, page: 1 })} placeholder="Any status" options={['QUEUED', 'SENT', 'FAILED', 'SKIPPED'].map((s) => ({ value: s, label: humanize(s) }))} />
        </div>
        <Table
          dense
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          columns={[
            { key: 'at', label: 'When', render: (m) => <span className="text-xs">{dateTime(m.createdAt)}</span> },
            { key: 'to', label: 'To', render: (m) => <span>{m.customer ? fullName(m.customer) : ''}<span className="block text-xs text-slate-500">{m.phone}</span></span> },
            { key: 'event', label: 'Kind', render: (m) => humanize(m.event) },
            { key: 'body', label: 'Message', primary: true, render: (m) => <span className="text-xs">{m.body}</span> },
            { key: 'status', label: 'Status', render: (m) => <span title={m.error ?? ''}><StatusBadge status={m.status} />{m.error && <span className="block text-[11px] text-slate-500">{m.error}</span>}</span> },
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
  const [f, setF] = useState(null);
  const [tab, setTab] = useState('sms');
  useEffect(() => {
    if (data) setF({ sms: { ...data.sms, arrearsDays: data.sms.arrearsDays.join(', ') }, approvals: { committeeFrom: cedi(data.approvals.committeeFrom), limits: Object.fromEntries(Object.entries(data.approvals.limits).map(([k, v]) => [k, cedi(v)])) }, settlement: { rebatePct: String(data.settlement.rebatePct) }, commission: Object.fromEntries(Object.entries(data.commission).map(([k, v]) => [k, String(v)])) });
  }, [data]);
  const save = useAction(() => api.put('/ops/settings', {
    sms: { enabled: f.sms.enabled, templates: f.sms.templates, reminderDaysBefore: Number(f.sms.reminderDaysBefore), arrearsDays: f.sms.arrearsDays.split(/[,\s]+/).filter(Boolean).map(Number) },
    approvals: { committeeFrom: f.approvals.committeeFrom || null, limits: Object.fromEntries(Object.entries(f.approvals.limits).map(([k, v]) => [k, v || null])) },
    settlement: { rebatePct: Number(f.settlement.rebatePct) },
    commission: Object.fromEntries(Object.entries(f.commission).map(([k, v]) => [k, Number(v)])),
  }), { success: 'Operations settings saved', invalidate: ['ops-settings'] });
  if (isLoading || !f) return <Loading />;
  const set = (path, v) => setF((x) => { const y = structuredClone(x); const ks = path.split('.'); let o = y; ks.slice(0, -1).forEach((k) => (o = o[k])); o[ks.at(-1)] = v; return y; });
  return (
    <>
      <PageHeader title="Operations settings" subtitle="Customer messages, loan approval limits, early settlement and officer commission." actions={<Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'sms', label: 'Text messages' }, { value: 'approvals', label: 'Approval limits' }, { value: 'money', label: 'Settlement & commission' }]} />
      {tab === 'sms' && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.sms.enabled} onChange={(e) => set('sms.enabled', e.target.checked)} />Send text messages</label>
            <Badge>{data.smsProvider === 'log' ? 'No SMS provider set: messages are recorded only' : `Provider: ${data.smsProvider}`}</Badge>
            <Badge>{data.momoMode === 'off' ? 'MTN MoMo: off' : `MTN MoMo: ${data.momoMode}`}</Badge>
          </div>
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <Field label="Remind this many days before a payment is due"><Input type="number" min={0} max={7} value={f.sms.reminderDaysBefore} onChange={(e) => set('sms.reminderDaysBefore', e.target.value)} /></Field>
            <Field label="Arrears notices on these days late"><Input value={f.sms.arrearsDays} onChange={(e) => set('sms.arrearsDays', e.target.value)} placeholder="1, 7, 30" /></Field>
          </div>
          <div className="space-y-3">
            {Object.keys(TEMPLATE_LABEL).map((k) => (
              <Field key={k} label={TEMPLATE_LABEL[k]} hint={`${f.sms.templates[k].length} characters (160 = one SMS)`}><Textarea rows={2} value={f.sms.templates[k]} onChange={(e) => set(`sms.templates.${k}`, e.target.value)} /></Field>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Placeholders: {'{name} {loanNo} {amount} {balance} {dueDate} {receiptNo} {days} {arrears} {instalment} {company}'}. Customers who opt out (customer record) get nothing.</p>
        </Card>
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
        </Card>
      )}
      {tab === 'money' && (
        <div className="grid gap-5 lg:grid-cols-2">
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
