import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpCircle, HandHeart, MessageSquarePlus, PhoneCall, RefreshCw, Smartphone, Wallet } from 'lucide-react';
import { PAYMENT_METHODS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, dateDay, dateTime, humanize, money, moneyPlain, todayIso } from '../../lib/format.js';
import { useRoles } from '../../lib/lookups.js';
import { SecondNote, doneOrAsked, useSecondApprover } from './Requests.jsx';
import { Button, Card, Field, Input, Loading, Modal, Select, StatusBadge, Table, Textarea } from '../../components/ui.jsx';

const inv = ['loan', 'loans', 'schedule', 'repayments', 'ledger', 'dashboard', 'customer', 'loan-actions', 'followup', 'waivers', 'momo'];
export const useOpsSettings = () => useApi('ops-settings', '/ops/settings', undefined, { staleTime: 60_000 });
const ACTION_TYPES = ['CALL', 'VISIT', 'SMS', 'LETTER', 'NOTE', 'PROMISE'];
const OUTCOMES = ['REACHED', 'NO_ANSWER', 'SWITCHED_OFF', 'WRONG_NUMBER', 'PROMISED', 'PAID', 'REFUSED', 'NOT_FOUND', 'TRAVELLED', 'OTHER'];

/** Log a call, visit or promise to pay. Also used from the follow-up queue. */
export function ActionModal({ loan, onClose }) {
  const [f, setF] = useState({ type: 'CALL', outcome: '', note: '', promiseDate: '', promiseAmount: '', nextActionDate: '' });
  const promise = f.type === 'PROMISE' || f.outcome === 'PROMISED';
  const act = useAction(() => api.post(`/ops/loans/${loan.id}/actions`, { ...f, outcome: f.outcome || null, note: f.note || null, promiseDate: promise ? f.promiseDate : null, promiseAmount: promise ? f.promiseAmount : null, nextActionDate: f.nextActionDate || null }), { success: 'Follow-up logged', invalidate: inv, onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={`Follow-up — ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={promise && (!f.promiseDate || !f.promiseAmount)} loading={act.isPending} onClick={() => act.mutate()}>Save</Button></>}>
      {loan.arrearsAmount > 0 && <p className="mb-3 text-sm text-slate-600">{money(loan.arrearsAmount)} in arrears · {loan.daysPastDue} days past due</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What happened"><Select value={f.type} onChange={set('type')} options={ACTION_TYPES.map((t) => ({ value: t, label: t === 'PROMISE' ? 'Promise to pay' : humanize(t) }))} /></Field>
        <Field label="Outcome"><Select value={f.outcome} onChange={set('outcome')} placeholder="—" options={OUTCOMES.map((o) => ({ value: o, label: humanize(o) }))} /></Field>
        {promise && (
          <>
            <Field label="Promised date *"><Input type="date" min={todayIso()} value={f.promiseDate} onChange={set('promiseDate')} /></Field>
            <Field label="Promised amount (GH₵) *"><Input inputMode="decimal" value={f.promiseAmount} onChange={set('promiseAmount')} /></Field>
          </>
        )}
        <Field label="Next follow-up" hint={promise ? 'Defaults to the promised date' : undefined}><Input type="date" min={todayIso()} value={f.nextActionDate} onChange={set('nextActionDate')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={f.note} onChange={set('note')} placeholder="What the customer said" /></Field>
      </div>
    </Modal>
  );
}

function SettleModal({ loan, onClose }) {
  const [f, setF] = useState({ method: 'CASH', date: todayIso(), reference: '' });
  const q = useApi('settle-quote', `/loans/${loan.id}/settlement-quote`, { date: f.date });
  const act = useAction(() => api.post(`/loans/${loan.id}/settle`, { ...f, reference: f.reference || null }), { success: (r) => `Loan settled. Receipt ${r.repayment.receiptNo} — kept under Receipts`, invalidate: [...inv, 'receipts'], onSuccess: () => onClose() });
  const d = q.data;
  return (
    <Modal open onClose={onClose} title={`Settle ${loan.loanNo} early`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!d} loading={act.isPending} onClick={() => act.mutate()}>Receive {d ? money(d.total) : ''} & close</Button></>}>
      {!d ? <Loading /> : (
        <dl className="mb-4 space-y-1 text-sm">
          <div className="flex justify-between"><dt>Principal still owed</dt><dd className="tabular-nums">{money(d.principal)}</dd></div>
          <div className="flex justify-between"><dt>Interest and charges already due</dt><dd className="tabular-nums">{money(d.interestDue + d.chargesDue)}</dd></div>
          {d.penalty > 0 && <div className="flex justify-between"><dt>Penalties</dt><dd className="tabular-nums">{money(d.penalty)}</dd></div>}
          <div className="flex justify-between"><dt>Interest and charges not yet due</dt><dd className="tabular-nums">{money(d.futureInterest + d.futureCharges)}</dd></div>
          <div className="flex justify-between text-emerald-700"><dt>Rebate ({d.rebatePct}% of what is not yet due)</dt><dd className="tabular-nums">−{money(d.rebate)}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold"><dt>To settle today</dt><dd className="tabular-nums">{money(d.total)}</dd></div>
        </dl>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Method"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} options={PAYMENT_METHODS.map((m) => ({ value: m, label: humanize(m) }))} /></Field>
        <Field label="Date"><Input type="date" max={todayIso()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function WaiverModal({ loan, onClose }) {
  const [f, setF] = useState({ kind: loan.penaltyOutstanding ? 'PENALTY' : 'INTEREST', amount: '', reason: '' });
  const max = { PENALTY: loan.penaltyOutstanding, INTEREST: loan.interestOutstanding, CHARGES: loan.chargesOutstanding }[f.kind];
  const act = useAction(() => api.post(`/loans/${loan.id}/waivers`, f), { success: 'Waiver sent for approval', invalidate: inv, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Ask for a waiver — ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.amount || f.reason.trim().length < 5} loading={act.isPending} onClick={() => act.mutate()}>Send for approval</Button></>}>
      <p className="mb-3 text-sm text-slate-600">A manager other than you approves it. Penalties come off the oldest instalments; interest and charges off the last ones.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Waive"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={[{ value: 'PENALTY', label: 'Penalties' }, { value: 'INTEREST', label: 'Interest' }, { value: 'CHARGES', label: 'Charges' }]} /></Field>
        <Field label="Amount (GH₵)" hint={`Up to ${money(max)}`}><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder={moneyPlain(max)} /></Field>
        <Field label="Reason *" className="sm:col-span-2"><Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function RestructureModal({ loan, onClose }) {
  const nav = useNavigate();
  const [f, setF] = useState({ instalments: String(loan.instalments), frequency: loan.frequency, firstRepaymentDate: '', ratePct: String(Number(loan.ratePct)), reason: '' });
  const act = useAction(() => api.post(`/loans/${loan.id}/restructure`, { ...f, instalments: Number(f.instalments), firstRepaymentDate: f.firstRepaymentDate || null, ratePct: f.ratePct || null }), { success: doneOrAsked((l) => `Restructured into ${l.loanNo}`), invalidate: [...inv, 'approval-requests'], onSuccess: (l) => { onClose(); if (!l?.requested) nav(`/loans/${l.id}`); } });
  const ask = useSecondApprover();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={`Restructure ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={f.reason.trim().length < 5} loading={act.isPending} onClick={() => act.mutate()}>{ask ? 'Ask to restructure' : 'Restructure'}</Button></>}>
      <p className="mb-3 text-sm text-slate-600">The {money(loan.principalOutstanding)} of principal still owed becomes a new loan on the terms below. Interest, charges and penalties already overdue are carried into it and spread over the new instalments. This loan is closed as restructured.</p>
      {ask && <SecondNote />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Instalments"><Input type="number" min={1} value={f.instalments} onChange={set('instalments')} /></Field>
        <Field label="Frequency"><Select value={f.frequency} onChange={set('frequency')} options={['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'].map((v) => ({ value: v, label: humanize(v) }))} /></Field>
        <Field label={`Interest rate % (${humanize(loan.rateBasis).toLowerCase()})`}><Input inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></Field>
        <Field label="First payment (optional)"><Input type="date" min={todayIso()} value={f.firstRepaymentDate} onChange={set('firstRepaymentDate')} /></Field>
        <Field label="Reason *" className="sm:col-span-2"><Textarea value={f.reason} onChange={set('reason')} /></Field>
      </div>
    </Modal>
  );
}

function RecoveryModal({ loan, onClose }) {
  const [f, setF] = useState({ amount: '', method: 'CASH', date: todayIso(), reference: '' });
  const act = useAction(() => api.post(`/loans/${loan.id}/recoveries`, { ...f, reference: f.reference || null }), { success: (r) => `Recovery recorded. Receipt ${r.receiptNo} — kept under Receipts`, invalidate: [...inv, 'receipts'], onSuccess: () => onClose() });
  const left = loan.writeOffAmount - loan.recoveredAmount;
  return (
    <Modal open onClose={onClose} title={`Recovery on ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.amount} loading={act.isPending} onClick={() => act.mutate()}>Record recovery</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Written off {money(loan.writeOffAmount)}; recovered so far {money(loan.recoveredAmount)}. Recoveries are income; the loan stays written off.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (GH₵)" hint={`Up to ${money(left)}`}><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Method"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} options={PAYMENT_METHODS.filter((m) => m !== 'SAVINGS').map((m) => ({ value: m, label: humanize(m) }))} /></Field>
        <Field label="Date"><Input type="date" max={todayIso()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

/** MTN MoMo: ask the customer to pay (active loan) or send the loan to their wallet (approved loan). */
function MomoModal({ loan, payout, onClose }) {
  const [f, setF] = useState({ phone: loan.customer.phone ?? '', amount: payout || !loan.arrearsAmount ? '' : moneyPlain(loan.arrearsAmount) });
  const [tx, setTx] = useState(null);
  const start = useAction(() => (payout ? api.post('/ops/momo/payout', { loanId: loan.id, phone: f.phone }) : api.post('/ops/momo/collect', { loanId: loan.id, phone: f.phone, amount: f.amount })), { success: payout ? 'Payout sent to MTN' : 'Request sent — the customer approves it on their phone', onSuccess: setTx });
  const check = useAction(() => api.post(`/ops/momo/${tx.referenceId}/check`), { invalidate: inv, onSuccess: (t) => setTx(t) });
  return (
    <Modal open onClose={onClose} title={payout ? `Pay out ${loan.loanNo} by MTN MoMo` : `Request MTN MoMo payment — ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Close</Button>{!tx ? <Button disabled={!f.phone || (!payout && !f.amount)} loading={start.isPending} onClick={() => start.mutate()}>{payout ? `Send ${money(loan.netDisbursement)}` : 'Send request'}</Button> : tx.status === 'PENDING' && <Button icon={RefreshCw} loading={check.isPending} onClick={() => check.mutate()}>Check status</Button>}</>}>
      {!tx ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="MTN mobile money number"><Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          {!payout && <Field label="Amount (GH₵)"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>}
          <p className="text-xs text-slate-500 sm:col-span-2">{payout ? 'The loan is disbursed only when MTN confirms the transfer.' : 'The customer gets a prompt to approve with their PIN. The repayment is posted when MTN confirms it.'}</p>
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="flex items-center gap-2">Status: <StatusBadge status={tx.status} /> {tx.reason && <span className="text-rose-600">{tx.reason}</span>}</p>
          {tx.status === 'PENDING' && <p className="text-slate-600">Waiting for {payout ? 'MTN' : 'the customer'}. The app also checks automatically every minute.</p>}
          {tx.status === 'SUCCESSFUL' && <p className="text-emerald-700">{payout ? 'Paid out — the loan is now active.' : 'Received — the repayment has been posted.'}</p>}
        </div>
      )}
    </Modal>
  );
}

/** Extra actions for the loan page header. `firstDue`: instalment 1's due date (no MoMo request before it). */
export function LoanOpsActions({ loan: l, firstDue }) {
  const nav = useNavigate();
  const { can } = useAuth();
  const ops = useOpsSettings();
  const [modal, setModal] = useState(null);
  const momo = ops.data?.momoMode && ops.data.momoMode !== 'off';
  const close = () => setModal(null);
  const active = l.status === 'ACTIVE';
  const notStarted = ops.data?.repayments?.onlyWhenDue !== false && !!firstDue && firstDue > todayIso();
  return (
    <>
      {active && can('followup.log') && <Button variant="secondary" icon={PhoneCall} onClick={() => setModal('action')}>Follow-up</Button>}
      {active && momo && can('momo.use') && (notStarted
        ? <Button variant="secondary" icon={Smartphone} disabled title={`Repayments start on the first due date, ${dateDay(firstDue)}.`}>MoMo request</Button>
        : <Button variant="secondary" icon={Smartphone} onClick={() => setModal('momo')}>MoMo request</Button>)}
      {l.status === 'APPROVED' && momo && can('loans.disburse') && !l.groupLoan && !l.topUpOf && <Button variant="secondary" icon={Smartphone} onClick={() => setModal('payout')}>Pay out by MoMo</Button>}
      {active && can('repayments.post') && <Button variant="secondary" icon={Wallet} onClick={() => setModal('settle')}>Settle early</Button>}
      {active && can('loans.modify') && (l.penaltyOutstanding > 0 || l.interestOutstanding > 0) && <Button variant="secondary" icon={HandHeart} onClick={() => setModal('waiver')}>Waive</Button>}
      {active && can('waivers.approve') && !l.groupLoan && <Button variant="secondary" icon={RefreshCw} onClick={() => setModal('restructure')}>Restructure</Button>}
      {active && can('loans.apply') && !l.groupLoan && !l.toppedUpBy && <Button variant="secondary" icon={ArrowUpCircle} onClick={() => nav(`/loans/new?customerId=${l.customerId}&topUpOf=${l.id}`)}>Top up</Button>}
      {l.status === 'WRITTEN_OFF' && can('repayments.post') && l.recoveredAmount < l.writeOffAmount && <Button variant="secondary" icon={Wallet} onClick={() => setModal('recovery')}>Record recovery</Button>}
      {modal === 'action' && <ActionModal loan={l} onClose={close} />}
      {modal === 'settle' && <SettleModal loan={l} onClose={close} />}
      {modal === 'waiver' && <WaiverModal loan={l} onClose={close} />}
      {modal === 'restructure' && <RestructureModal loan={l} onClose={close} />}
      {modal === 'recovery' && <RecoveryModal loan={l} onClose={close} />}
      {(modal === 'momo' || modal === 'payout') && <MomoModal loan={l} payout={modal === 'payout'} onClose={close} />}
    </>
  );
}

/** Banners linking restructured / topped-up loans, and approvals still needed. */
export function LoanLinks({ loan: l }) {
  const nav = useNavigate();
  const items = [];
  if (l.restructuredFrom) items.push(<>Restructure of <button type="button" className="font-semibold underline" onClick={() => nav(`/loans/${l.restructuredFrom.id}`)}>{l.restructuredFrom.loanNo}</button>{l.terms?.restructure?.carried ? `; ${money(l.terms.restructure.carried)} of arrears carried as a charge` : ''}.</>);
  if (l.restructuredInto) items.push(<>Restructured into <button type="button" className="font-semibold underline" onClick={() => nav(`/loans/${l.restructuredInto.id}`)}>{l.restructuredInto.loanNo}</button>.</>);
  if (l.topUpOf) items.push(<>Top-up of <button type="button" className="font-semibold underline" onClick={() => nav(`/loans/${l.topUpOf.id}`)}>{l.topUpOf.loanNo}</button>: that loan is settled out of this one when it is paid out.</>);
  if (l.toppedUpBy) items.push(<>Topped up by <button type="button" className="font-semibold underline" onClick={() => nav(`/loans/${l.toppedUpBy.id}`)}>{l.toppedUpBy.loanNo}</button>.</>);
  if (l.status === 'PENDING' && l.approvals?.length) items.push(<>Approved by {l.approvals.map((a) => a.name).join(', ')}; a second, different approver is needed (credit committee).</>);
  if (l.recoveryOfficer) items.push(<>Recovery assigned to <strong>{l.recoveryOfficer.name}</strong>.</>);
  if (!items.length) return null;
  return <div className="mb-4 space-y-1 rounded-lg bg-violet-50 px-4 py-2.5 text-sm text-violet-900 ring-1 ring-violet-200">{items.map((x, i) => <p key={i}>{x}</p>)}</div>;
}

/** Follow-up history, waivers and messages for the loan. */
export function FollowUpTab({ loan: l }) {
  const { can } = useAuth();
  const actions = useApi('loan-actions', `/ops/loans/${l.id}/actions`);
  const sms = useApi('loan-sms', '/ops/sms', { customerId: l.customerId }, { enabled: can('sms.manage') });
  const staff = useApi('users', '/users', { branchId: l.branchId, active: 'true' }, { enabled: can('followup.assign') });
  const roles = useRoles();
  const roleMap = new Map((roles.data ?? []).map((r) => [r.code, r]));
  const assign = useAction((userId) => api.put(`/ops/loans/${l.id}/recovery-officer`, { userId: userId ? Number(userId) : null }), { success: 'Recovery officer updated', invalidate: inv });
  const decide = useAction(({ id, ok }) => api.post(`/loans/waivers/${id}/${ok ? 'approve' : 'reject'}`), { success: 'Waiver decided', invalidate: inv });
  if (actions.isLoading) return <Loading />;
  return (
    <div className="space-y-4">
      {can('followup.assign') && (
        <Card>
          <Field label="Recovery officer" className="max-w-sm"><Select value={l.recoveryOfficerId ?? ''} onChange={(e) => assign.mutate(e.target.value)} placeholder="Not assigned (the loan officer follows up)" options={(staff.data ?? []).filter((u) => { const r = roleMap.get(u.role); return r?.permissions.includes('followup.log') && r.scope !== 'COMPANY'; }).map((u) => ({ value: u.id, label: u.name }))} /></Field>
        </Card>
      )}
      <Card title="Follow-up history" bodyClassName="p-0">
        <Table
          dense
          rows={actions.data}
          columns={[
            { key: 'at', label: 'When', render: (a) => dateTime(a.createdAt) },
            { key: 'type', label: 'Action', primary: true, render: (a) => <span>{a.type === 'PROMISE' ? 'Promise to pay' : humanize(a.type)}{a.outcome && <span className="block text-xs text-slate-500">{humanize(a.outcome)}</span>}</span> },
            { key: 'note', label: 'Notes', render: (a) => <span className="text-sm">{a.note ?? '—'}{a.latitude && <a className="ml-1 text-xs text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${a.latitude},${a.longitude}`}>map</a>}</span> },
            { key: 'promise', label: 'Promise', render: (a) => (a.promiseDate ? <span>{money(a.promiseAmount)} by {date(a.promiseDate)} <StatusBadge status={a.promiseStatus} /></span> : '—') },
            { key: 'next', label: 'Next', render: (a) => date(a.nextActionDate) },
            { key: 'by', label: 'By', render: (a) => <span className="text-xs">{a.creator?.name}</span> },
          ]}
          empty={<p className="py-8 text-center text-sm text-slate-500">No follow-up logged yet.</p>}
        />
      </Card>
      {l.waivers?.length > 0 && (
        <Card title="Waivers" bodyClassName="p-0">
          <Table
            dense
            rows={l.waivers}
            columns={[
              { key: 'kind', label: 'Kind', primary: true, render: (w) => humanize(w.kind) },
              { key: 'amount', label: 'Amount', align: 'right', render: (w) => money(w.amount) },
              { key: 'reason', label: 'Reason', render: (w) => w.reason },
              { key: 'by', label: 'Asked by', render: (w) => <span className="text-xs">{w.requester?.name}{w.approver ? ` · decided by ${w.approver.name}` : ''}</span> },
              { key: 'status', label: 'Status', render: (w) => <StatusBadge status={w.status} /> },
              { key: 'a', label: '', align: 'right', render: (w) => w.status === 'PENDING' && can('waivers.approve') && <span className="inline-flex gap-1"><Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: w.id, ok: false })}>Reject</Button><Button size="sm" variant="success" onClick={() => decide.mutate({ id: w.id, ok: true })}>Approve</Button></span> },
            ]}
          />
        </Card>
      )}
      {can('sms.manage') && (
        <Card title={<span className="flex items-center gap-2">Messages to the customer <MessageSquarePlus className="size-4 text-slate-400" /></span>} bodyClassName="p-0">
          <Table
            dense
            rows={sms.data ?? []}
            columns={[
              { key: 'at', label: 'When', render: (m) => dateTime(m.createdAt) },
              { key: 'event', label: 'Kind', render: (m) => humanize(m.event) },
              { key: 'body', label: 'Message', primary: true, render: (m) => <span className="text-xs">{m.body}</span> },
              { key: 'status', label: 'Status', render: (m) => <span title={m.error ?? ''}><StatusBadge status={m.status} /></span> },
            ]}
            empty={<p className="py-6 text-center text-sm text-slate-500">No messages yet.</p>}
          />
        </Card>
      )}
    </div>
  );
}

