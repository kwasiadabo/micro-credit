import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Megaphone, Send, UserRound, Users } from 'lucide-react';
import { BROADCAST_LOAN_FILTERS, BROADCAST_MAX, BROADCAST_PLACEHOLDERS, companyWide, smsParts } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useList } from '../../lib/hooks.js';
import { toOptions, useBranches, useOfficers, useRoles } from '../../lib/lookups.js';
import { dateTime } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Modal, PageHeader, Pagination, Select, Table, Textarea, cx, pageStart } from '../../components/ui.jsx';

const n = (v) => Number(v ?? 0).toLocaleString();
const plural = (k, one, many = `${one}s`) => `${n(k)} ${k === 1 ? one : many}`;

function useDebounced(value, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** One line describing who a broadcast went to. */
function describe(a, roles) {
  const out = [];
  if (a?.holiday) out.push(`Holiday greeting: ${a.holiday.name}`);
  if (a?.customers) out.push(`${BROADCAST_LOAN_FILTERS[a.customers.loans ?? 'ALL'].toLowerCase()}${a.customers.status === 'ANY' ? ' (incl. inactive)' : ''}`);
  if (a?.staff) out.push(a.staff.roles?.length ? `staff: ${a.staff.roles.map((c) => roles?.find((r) => r.code === c)?.name ?? c).join(', ')}` : 'all staff');
  return out.join(' · ');
}

/** Broadcast SMS: one message to many customers and/or staff at once. */
export default function BroadcastPage() {
  const { user, can } = useAuth();
  const wide = companyWide(user);
  const branches = useBranches();
  const roles = useRoles();
  const [message, setMessage] = useState('');
  const [cust, setCust] = useState({ on: true, loans: 'ALL', status: 'ACTIVE', branchId: '', officerId: '' });
  const [staff, setStaff] = useState({ on: false, roles: [], branchId: '' });
  const [confirm, setConfirm] = useState(false);
  const officers = useOfficers(wide ? cust.branchId || undefined : user.branchId);

  const audience = useMemo(() => ({
    customers: cust.on ? { loans: cust.loans, status: cust.status, branchId: cust.branchId ? Number(cust.branchId) : null, officerId: cust.officerId ? Number(cust.officerId) : null } : null,
    staff: staff.on ? { roles: staff.roles, branchId: staff.branchId ? Number(staff.branchId) : null } : null,
  }), [cust, staff]);
  const body = useDebounced({ message, audience });
  const preview = useQuery({
    queryKey: ['broadcast-preview', body],
    queryFn: () => api.post('/ops/sms/broadcasts/preview', body),
    enabled: !!(body.audience.customers || body.audience.staff),
    placeholderData: (prev) => prev,
  });
  const p = preview.data;
  const local = smsParts(message);
  const [page, setPage] = useState(1);
  const hist = useList('broadcasts', '/ops/sms/broadcasts', { page });

  const send = useAction(() => api.post('/ops/sms/broadcasts', { message, audience, expectedTotal: p?.total }), {
    success: (r) => `Sending to ${plural(r.total, 'person', 'people')}. Follow progress below or in Messages.`,
    invalidate: ['broadcasts', 'sms'],
    onSuccess: () => { setConfirm(false); setMessage(''); },
    onError: () => { setConfirm(false); preview.refetch(); },
  });
  const insert = (k) => setMessage((m) => `${m}${m && !m.endsWith(' ') ? ' ' : ''}{${k}}`.slice(0, BROADCAST_MAX));
  const nobody = !cust.on && !staff.on;
  const ready = message.trim().length >= 3 && p?.total > 0 && !preview.isFetching;
  const roleList = (roles.data ?? []).filter((r) => r.active);

  return (
    <>
      <PageHeader title="Broadcast SMS" subtitle="Send one text message to many customers and staff at once — notices, holidays, office changes, meetings. Each person gets it once, with their own name." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Message">
          <Field label="Message" hint={`Up to ${BROADCAST_MAX} characters. Tap a placeholder to add it.`}>
            <Textarea rows={6} value={message} maxLength={BROADCAST_MAX} onChange={(e) => setMessage(e.target.value)} placeholder="Dear {name}, our offices will be closed on Friday for the public holiday. We reopen on Monday. {company}" aria-label="Message" />
          </Field>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {Object.entries(BROADCAST_PLACEHOLDERS).map(([k, label]) => (
              <button key={k} type="button" onClick={() => insert(k)} className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100" title={label}>{`{${k}}`} <span className="font-normal text-slate-500">{label}</span></button>
            ))}
            <span className="ml-auto text-xs tabular-nums text-slate-500" aria-live="polite">{local.chars}/{local.perPart} · {plural(p?.parts ?? local.parts, 'SMS', 'SMS')} each</span>
          </div>
          {local.unicode && (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>This message has a special character (such as ¢, curly quotes or an emoji), so each SMS holds only 70 characters and costs more. Write <b>GHS</b> instead of GH¢, and plain quotes.</span>
            </p>
          )}
          {p?.sample && message.trim() && (
            <div className="mt-4">
              <p className="mb-1 text-xs font-medium text-slate-500">How it will look (for you)</p>
              <p className="max-w-sm whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-slate-100 px-3.5 py-2.5 text-sm text-slate-800">{p.sample}</p>
            </div>
          )}
        </Card>

        <Card title="Who gets it">
          <fieldset className={cx('rounded-xl p-3 ring-1', cust.on ? 'ring-brand-300 bg-brand-50/40' : 'ring-slate-200')}>
            <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-4 accent-brand-700" checked={cust.on} onChange={(e) => setCust({ ...cust, on: e.target.checked })} /><UserRound className="size-4 text-brand-700" />Customers</label>
            {cust.on && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Which customers"><Select value={cust.loans} onChange={(e) => setCust({ ...cust, loans: e.target.value })} options={Object.entries(BROADCAST_LOAN_FILTERS).map(([value, label]) => ({ value, label }))} /></Field>
                <Field label="Customer status"><Select value={cust.status} onChange={(e) => setCust({ ...cust, status: e.target.value })} options={[{ value: 'ACTIVE', label: 'Active only' }, { value: 'ANY', label: 'Active and inactive' }]} /></Field>
                {wide && <Field label="Branch"><Select value={cust.branchId} onChange={(e) => setCust({ ...cust, branchId: e.target.value, officerId: '' })} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
                <Field label="Loan officer"><Select value={cust.officerId} onChange={(e) => setCust({ ...cust, officerId: e.target.value })} placeholder="Any officer" options={toOptions(officers.data)} /></Field>
                <p className="text-xs text-slate-500 sm:col-span-2">Blacklisted customers and those who asked not to get text messages are never included.</p>
              </div>
            )}
          </fieldset>

          <fieldset className={cx('mt-3 rounded-xl p-3 ring-1', staff.on ? 'ring-brand-300 bg-brand-50/40' : 'ring-slate-200')}>
            <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-4 accent-brand-700" checked={staff.on} onChange={(e) => setStaff({ ...staff, on: e.target.checked })} /><Users className="size-4 text-brand-700" />Staff</label>
            {staff.on && (
              <div className="mt-3 space-y-3">
                <div>
                  <p className="mb-1.5 text-sm font-medium text-slate-700">Roles <span className="font-normal text-slate-500">(none ticked: everyone)</span></p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Staff roles">
                    {roleList.map((r) => {
                      const on = staff.roles.includes(r.code);
                      return (
                        <button key={r.code} type="button" aria-pressed={on} onClick={() => setStaff({ ...staff, roles: on ? staff.roles.filter((c) => c !== r.code) : [...staff.roles, r.code] })} className={cx('rounded-full px-3 py-1.5 text-sm ring-1 transition', on ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}>{r.name}</button>
                      );
                    })}
                  </div>
                </div>
                {wide && <Field label="Branch" className="max-w-xs"><Select value={staff.branchId} onChange={(e) => setStaff({ ...staff, branchId: e.target.value })} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
                <p className="text-xs text-slate-500">Active staff with a phone number on their user account.</p>
              </div>
            )}
          </fieldset>

          <div className="mt-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200" aria-live="polite">
            {nobody ? <p className="text-sm text-slate-500">Choose customers, staff or both.</p> : preview.error ? <ErrorBox error={preview.error} /> : !p ? <p className="text-sm text-slate-500">Counting…</p> : (
              <>
                <p className="text-sm"><b className="text-lg tabular-nums">{n(p.total)}</b> {p.total === 1 ? 'person' : 'people'}{preview.isFetching && <span className="text-slate-400"> …</span>}
                  <span className="text-slate-500"> ({plural(p.customers, 'customer')}{audience.staff ? `, ${plural(p.staff, 'staff member')}` : ''})</span>
                </p>
                {message.trim() && <p className="text-sm text-slate-600">About <b className="tabular-nums">{n(p.smsUnits)}</b> SMS ({p.parts} each)</p>}
                {(p.optedOut + p.noPhone + p.duplicate) > 0 && (
                  <p className="mt-1 text-xs text-slate-500">Left out: {[p.optedOut && `${n(p.optedOut)} opted out`, p.noPhone && `${n(p.noPhone)} without a valid mobile number`, p.duplicate && `${n(p.duplicate)} sharing a number already on the list`].filter(Boolean).join(', ')}.</p>
                )}
              </>
            )}
          </div>
          <Button className="mt-4 w-full" icon={Send} disabled={!ready} onClick={() => setConfirm(true)}>Send to {p?.total ? plural(p.total, 'person', 'people') : '…'}</Button>
        </Card>
      </div>

      <Card title="Sent broadcasts" className="mt-5" bodyClassName="p-0">
        <Table
          rows={hist.data?.data}
          startIndex={pageStart(hist.data?.meta)}
          columns={[
            { key: 'at', label: 'When', render: (b) => <span className="text-xs">{dateTime(b.createdAt)}</span> },
            { key: 'by', label: 'By', render: (b) => b.creator?.name ?? <span className="text-slate-500">System</span> },
            { key: 'body', label: 'Message', primary: true, className: 'max-w-md', render: (b) => <span className="line-clamp-2 text-xs">{b.body}</span> },
            { key: 'to', label: 'To', render: (b) => <span className="text-xs text-slate-600">{describe(b.audience, roles.data)}</span> },
            { key: 'n', label: 'People', align: 'right', render: (b) => <span className="tabular-nums">{n(b.recipients)}</span> },
            {
              key: 'st', label: 'Progress',
              render: (b) => (
                <span className="flex flex-wrap gap-1">
                  {b.status.SENT ? <Badge tone="green">{n(b.status.SENT)} sent</Badge> : null}
                  {b.status.QUEUED ? <Badge tone="amber">{n(b.status.QUEUED)} sending</Badge> : null}
                  {b.status.FAILED ? <Badge tone="red">{n(b.status.FAILED)} failed</Badge> : null}
                </span>
              ),
            },
            { key: 'a', label: '', align: 'right', render: (b) => (can('sms.manage') ? <Link className="text-sm text-brand-700 hover:underline" to={`/messages?broadcastId=${b.id}`}>Messages</Link> : null) },
          ]}
          empty={<p className="flex flex-col items-center gap-2 py-10 text-center text-sm text-slate-500"><Megaphone className="size-6 text-slate-300" />No broadcasts yet.</p>}
        />
        <Pagination meta={hist.data?.meta} onPage={setPage} />
      </Card>

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Send this broadcast?"
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button><Button icon={Send} loading={send.isPending} onClick={() => send.mutate()}>Send now</Button></>}
      >
        {p && (
          <div className="space-y-3 text-sm">
            <p>It goes to <b>{plural(p.total, 'person', 'people')}</b> ({plural(p.customers, 'customer')}{audience.staff ? `, ${plural(p.staff, 'staff member')}` : ''}) — about <b>{n(p.smsUnits)} SMS</b>, charged by the SMS provider.</p>
            <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-slate-700 ring-1 ring-slate-200">{message}</p>
            <p className="text-xs text-slate-500">Once sent it cannot be called back. Every message is listed under Messages.</p>
          </div>
        )}
      </Modal>
    </>
  );
}
