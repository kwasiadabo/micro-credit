/**
 * Four eyes on reversals, restructures and write-offs (Operations settings → Second approver). Asking records a
 * request; someone else who may do the same approves it (then it is done) or rejects it; the asker may withdraw it.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Hourglass, Undo2, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { dateTime, fullName, money } from '../../lib/format.js';
import { Button, Field, Modal, Table, Textarea } from '../../components/ui.jsx';
import { useOpsSettings } from './LoanOps.jsx';
import { useAuth } from '../../lib/auth.jsx';

/** True when reversals, restructures and write-offs wait for a second person. */
export function useSecondApprover() {
  const ops = useOpsSettings();
  return ops.data?.approvals?.secondApprover !== false;
}

/**
 * True when a reversal is asked for rather than done: Second approver is on, or the user only takes payments
 * (loan officers, cashiers), who give the reason for a manager or administrator to approve.
 */
export function useReversalAsked() {
  const second = useSecondApprover();
  const { can } = useAuth();
  return second || !can('repayments.reverse');
}

/** Payments: those who may reverse them, and those who take them (who may only ask). */
export const mayReverse = (can) => can('repayments.reverse') || can('repayments.post');

/** Success message: "sent for approval" when the server recorded a request, else what was done. */
export const doneOrAsked = (done) => (d) => (d?.requested ? 'Sent for approval: someone else must approve it before it is done. It is on Approvals → Reversals & write-offs.' : typeof done === 'function' ? done(d) : done);

/** Shown in a modal when the action waits for a second person. */
export const SecondNote = () => <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">This needs a second person: it is sent for approval, and done only when someone else who may do it approves.</p>;

/** True when the user only takes payments: they may ask to reverse one, never reverse it themselves. */
export function useOnlyAsks() {
  const { can } = useAuth();
  return !can('repayments.reverse');
}

/** Shown in a reversal box when it is asked for: who will approve it. */
export function ReversalNote() {
  const onlyAsks = useOnlyAsks();
  if (!onlyAsks) return <SecondNote />;
  return <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">This is sent for approval: a branch manager or administrator approves it before it is done. Until then it shows on the loan, and you can withdraw it.</p>;
}

const inv = ['approval-requests', 'loan', 'loans', 'group-loan', 'group-loans', 'repayments', 'schedule', 'ledger', 'receipts', 'dashboard', 'customer', 'accounts', 'collateral-payments', 'cash-collateral', 'prior-payments'];

function DecideModal({ request: q, mode, onClose }) {
  const [notes, setNotes] = useState('');
  const act = useAction(() => api.post(`/approval-requests/${q.id}/${mode}`, { notes: notes || null }), {
    success: mode === 'approve' ? 'Approved and done' : mode === 'reject' ? 'Rejected: nothing was changed' : 'Request withdrawn',
    invalidate: inv,
    onSuccess: onClose,
  });
  const title = mode === 'approve' ? 'Approve' : mode === 'reject' ? 'Reject' : 'Withdraw';
  return (
    <Modal
      open
      onClose={onClose}
      title={`${title}: ${q.label}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={mode === 'approve' ? 'success' : 'danger'} loading={act.isPending} onClick={() => act.mutate()}>{title}</Button></>}
    >
      <p className="text-sm text-slate-800">{q.summary}</p>
      <p className="mt-2 text-sm text-slate-600">Reason given by {q.requester?.name}: <i>{q.reason}</i></p>
      {mode === 'approve' && <p className="mt-2 text-sm text-slate-600">It is done now, in your name, exactly as asked.</p>}
      <Field label={mode === 'reject' ? 'Why not *' : 'Notes'} className="mt-3"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}

function Actions({ q, onPick }) {
  return (
    <span className="flex justify-end gap-1.5">
      {q.canDecide && <Button size="sm" variant="success" icon={Check} onClick={() => onPick(q, 'approve')}>Approve</Button>}
      {q.canDecide && <Button size="sm" variant="secondary" icon={X} onClick={() => onPick(q, 'reject')}>Reject</Button>}
      {q.canCancel && <Button size="sm" variant="secondary" icon={Undo2} onClick={() => onPick(q, 'cancel')}>Withdraw</Button>}
    </span>
  );
}

/** Amber banner on a loan or group loan page: what is waiting for a second person on it. */
export function PendingRequests({ loanId, groupLoanId }) {
  const { data } = useApi('approval-requests', '/approval-requests', { loanId, groupLoanId });
  const [pick, setPick] = useState(null);
  if (!data?.length) return null;
  return (
    <div className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
      <p className="flex items-center gap-2 font-semibold"><Hourglass className="size-4" /> Waiting for a second person</p>
      <ul className="mt-2 space-y-2">
        {data.map((q) => (
          <li key={q.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{q.summary}. Asked by {q.requester?.name} on {dateTime(q.createdAt)}: <i>{q.reason}</i>{!q.canDecide && !q.canCancel && ' Someone else who may do this must approve it.'}</span>
            <Actions q={q} onPick={(r, mode) => setPick({ r, mode })} />
          </li>
        ))}
      </ul>
      {pick && <DecideModal request={pick.r} mode={pick.mode} onClose={() => setPick(null)} />}
    </div>
  );
}

/** Approvals page tab: every request within reach. */
export function RequestsTab() {
  const [status, setStatus] = useState('PENDING');
  const { data } = useApi('approval-requests', '/approval-requests', { status });
  const [pick, setPick] = useState(null);
  return (
    <>
      <div className="mb-3 flex gap-1.5">
        {[['PENDING', 'Waiting'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected'], ['CANCELLED', 'Withdrawn']].map(([v, l]) => (
          <Button key={v} size="sm" variant={status === v ? 'primary' : 'secondary'} onClick={() => setStatus(v)}>{l}</Button>
        ))}
      </div>
      <Table
        rows={data ?? []}
        empty={status === 'PENDING' ? 'Nothing waiting for approval.' : 'None.'}
        columns={[
          { key: 'label', label: 'What', primary: true, render: (q) => <span className="font-medium">{q.label}</span> },
          { key: 'summary', label: 'Details', render: (q) => <span className="text-xs">{q.summary}</span> },
          {
            key: 'loan',
            label: 'Loan',
            render: (q) => (q.loan ? <Link className="text-brand-600 hover:underline" to={`/loans/${q.loan.id}`}>{q.loan.loanNo}<span className="block text-xs text-slate-500">{fullName(q.loan.customer)}</span></Link> : q.groupLoan ? <Link className="text-brand-600 hover:underline" to={`/group-loans/${q.groupLoan.id}`}>{q.groupLoan.groupLoanNo}</Link> : '—'),
          },
          { key: 'amount', label: 'Amount', align: 'right', render: (q) => (q.amount == null ? '—' : money(q.amount)) },
          { key: 'reason', label: 'Reason', hideOnMobile: true, render: (q) => <span className="text-xs">{q.reason}</span> },
          { key: 'requester', label: 'Asked by', render: (q) => <span className="text-xs">{q.requester?.name}<span className="block text-slate-500">{dateTime(q.createdAt)}</span></span> },
          status === 'PENDING'
            ? { key: 'actions', label: '', align: 'right', render: (q) => <Actions q={q} onPick={(r, mode) => setPick({ r, mode })} /> }
            : { key: 'decider', label: 'Decided by', render: (q) => <span className="text-xs">{q.decider?.name}<span className="block text-slate-500">{q.decidedAt && dateTime(q.decidedAt)}{q.decisionNotes ? ` · ${q.decisionNotes}` : ''}</span></span> },
        ]}
      />
      {pick && <DecideModal request={pick.r} mode={pick.mode} onClose={() => setPick(null)} />}
    </>
  );
}
