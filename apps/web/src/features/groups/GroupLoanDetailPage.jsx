import LoanDates from '../../components/LoanDates.jsx';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Banknote, Check, FileDown, FileText, Receipt, RotateCcw, ShieldCheck, Wallet, X } from 'lucide-react';
import { BANK_DISBURSEMENT_METHODS, DISBURSEMENT_METHODS, GROUP_PAYMENT_METHODS, UPFRONT_PAYMENT_METHODS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { bankLabel, useBankAccounts } from '../../lib/lookups.js';
import { date, dateDay, fullName, humanize, money, moneyPlain, todayIso, rateText, paidAt } from '../../lib/format.js';
import CustomerAvatar from '../customers/CustomerAvatar.jsx';
import { useDebounced } from '../loans/NewLoanPage.jsx';
import { Badge, Button, Card, DescList, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Stat, StatusBadge, Table, Tabs, Textarea } from '../../components/ui.jsx';
import { RoleBadge } from './GroupDetailPage.jsx';
import { UpfrontBadge } from '../loans/ApprovalsPage.jsx';
import { useOpsSettings } from '../loans/LoanOps.jsx';
import { PendingRequests, SecondNote, doneOrAsked, useSecondApprover } from '../loans/Requests.jsx';

const inv = ['group-loan', 'group-loans', 'group', 'groups', 'loans', 'loan', 'dashboard', 'cheques'];
const toMinor = (v) => Math.round(Number(String(v ?? '').replace(/,/g, '')) * 100);

export default function GroupLoanDetailPage() {
  const { id } = useParams();
  const { can, user } = useAuth();
  const [tab, setTab] = useState('members');
  const [modal, setModal] = useState(null);
  const { data: gl, isLoading, error } = useApi('group-loan', `/group-loans/${id}`);
  const ops = useOpsSettings();
  const compliance = useApi('compliance-settings', '/compliance/settings');
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const t = gl.totals;
  const close = () => setModal(null);
  // Every member's KYC verified before approval or payout (Compliance settings).
  const unverified = compliance.data?.kycBeforeLoan !== false && ['PENDING', 'APPROVED'].includes(gl.status) ? gl.members.filter((m) => ['PENDING', 'APPROVED'].includes(m.status) && m.customer.kycStatus !== 'VERIFIED') : [];
  const kycWhy = unverified.length ? `KYC not verified for ${unverified.map((m) => fullName(m.customer)).join(', ')}` : undefined;
  const started = ['ACTIVE', 'CLOSED', 'WRITTEN_OFF'].includes(gl.status);
  // Members whose loan has been paid out have a loan statement.
  const withStatement = gl.members.filter((m) => PAID_OUT.has(m.status));
  // No group payment before the first due date (the server refuses it too), unless Operations settings turn it off.
  const notStarted = ops.data?.repayments?.onlyWhenDue !== false && !!gl.firstRepaymentDate && gl.firstRepaymentDate > todayIso();

  return (
    <>
      <PageHeader
        back={<Link to={`/groups/${gl.groupId}`} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> {gl.group.name}</Link>}
        title={<span className="flex items-center gap-2">{gl.groupLoanNo} <StatusBadge status={gl.status} /></span>}
        subtitle={
          <>
            Group loan to <Link to={`/groups/${gl.groupId}`} className="font-medium text-brand-600 hover:underline">{gl.group.name}</Link> · {gl.product.name} · {gl.instalments} × {gl.frequency.toLowerCase()} · {gl.branch?.name}
          </>
        }
        actions={
          <>
            {gl.status === 'PENDING' && can('loans.approve') && (gl.createdBy === user.id ? (
              <span className="max-w-64 text-right text-xs text-slate-500">You submitted this application, so someone else must approve or reject it.</span>
            ) : (
              <>
                <Button variant="secondary" icon={X} onClick={() => setModal('reject')}>Reject</Button>
                <Button variant="success" icon={Check} disabled={gl.upfront.unpaid > 0 || unverified.length > 0} title={kycWhy ?? (gl.upfront.unpaid ? 'Every member must pay the registration fee and collateral first' : undefined)} onClick={() => setModal('approve')}>Approve all</Button>
              </>
            ))}
            {gl.status === 'APPROVED' && can('loans.disburse') && <Button icon={Banknote} disabled={unverified.length > 0} title={kycWhy} onClick={() => setModal('disburse')}>Disburse to members</Button>}
            {gl.status === 'ACTIVE' && can('repayments.post') && (notStarted
              ? <Button icon={Receipt} disabled title={`Repayments start on the first due date, ${dateDay(gl.firstRepaymentDate)}.`}>Record group payment</Button>
              : <Button icon={Receipt} onClick={() => setModal('repay')}>Record group payment</Button>)}
            {gl.disbursementDate && (
              <Button
                variant="secondary"
                icon={FileText}
                title="The whole group: every member's loan, every payment with the group's balance after it, and what is owed now"
                onClick={() => api.file(`/group-loans/${gl.id}/statement`, undefined, { title: `Group loan statement ${gl.groupLoanNo}` })}
              >
                Group statement
              </Button>
            )}
            {withStatement.length > 0 && (
              <Button
                variant="secondary"
                icon={FileText}
                title="A member's loan statement: their details, the loan, every payment and the balance"
                onClick={() => (withStatement.length === 1 ? openStatement(withStatement[0]) : setModal('statement'))}
              >
                Loan statement
              </Button>
            )}
          </>
        }
      />
      <LoanDates loan={gl} />
      <PendingRequests groupLoanId={gl.id} />
      {unverified.length > 0 && (
        <p className="mb-4 flex gap-2.5 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>KYC not verified</strong> for {unverified.map((m, i) => <span key={m.loanId}>{i > 0 && ', '}<Link to={`/customers/${m.customer.id}`} className="font-medium underline">{fullName(m.customer)}</Link></span>)}.
            {' '}A manager must verify each member's identity before the group loan can be {gl.status === 'PENDING' ? 'approved' : 'paid out'}.
          </span>
        </p>
      )}

      {gl.status === 'PENDING' && gl.upfront.unpaid > 0 && (
        <div className="mb-4 flex flex-col gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex gap-2.5">
            <Wallet className="mt-0.5 size-4 shrink-0" />
            <span>
              {gl.upfront.unpaid} of {gl.members.length} members still have to pay their registration fee and cash collateral (<strong>{money(gl.upfront.unpaidTotal)}</strong> in all). The group loan can be approved once everyone has paid.
            </span>
          </p>
          {can('repayments.post') && <Button size="sm" className="shrink-0" icon={Receipt} onClick={() => setModal('upfront')}>Record fees &amp; collateral</Button>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Lent" value={money(t.principal)} sub={`${gl.members.length} members`} />
        <Stat label="Total repayable" value={money(t.totalRepayable)} sub={started ? undefined : 'Estimated at application'} />
        <Stat label="Paid" value={money(t.totalPaid)} />
        <Stat label="Outstanding" value={money(t.outstanding)} />
        <Stat label="Due now" value={money(t.dueNow)} sub={gl.status === 'ACTIVE' ? 'Arrears + instalments due today' : undefined} />
        <Stat label="Arrears" value={money(t.arrears)} tone={t.arrears ? 'red' : undefined} sub={t.membersInArrears ? `${t.membersInArrears} member${t.membersInArrears === 1 ? '' : 's'} behind` : 'Everyone up to date'} />
      </div>

      <div className="mt-5">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'members', label: 'Members' }, { value: 'repayments', label: 'Group payments', count: gl.repayments.length }, { value: 'details', label: 'Details' }]} />
        {tab === 'members' && <MembersTab gl={gl} />}
        {tab === 'repayments' && <RepaymentsTab gl={gl} canReverse={can('repayments.reverse')} onReverse={(r) => setModal({ reverse: r })} />}
        {tab === 'details' && <DetailsTab gl={gl} />}
      </div>

      <DecisionModal open={modal === 'approve' || modal === 'reject'} approve={modal === 'approve'} gl={gl} onClose={close} />
      {modal === 'disburse' && <DisburseModal gl={gl} onClose={close} />}
      {modal === 'repay' && <RepayModal gl={gl} onClose={close} />}
      <ReverseModal receipt={modal?.reverse} onClose={close} />
      {modal === 'upfront' && <GroupUpfrontModal gl={gl} onClose={close} />}
      {modal === 'statement' && (
        <Modal open onClose={close} title="Loan statement — choose a member">
          <ul className="divide-y divide-slate-100">
            {withStatement.map((m) => (
              <li key={m.loanId}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-1 py-2.5 text-left hover:bg-slate-50" onClick={() => { close(); openStatement(m); }}>
                  <span className="flex items-center gap-2.5">
                    <CustomerAvatar customer={m.customer} size="size-8" />
                    <span>
                      <span className="block text-sm font-medium text-slate-900">{fullName(m.customer)}</span>
                      <span className="block text-xs text-slate-500"><span className="font-mono">{m.loanNo}</span> · balance {money(m.outstanding)}</span>
                    </span>
                  </span>
                  <StatusBadge status={m.status} />
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}

/** A member's loan has a statement once it has been paid out. */
const PAID_OUT = new Set(['ACTIVE', 'CLOSED', 'WRITTEN_OFF', 'RESTRUCTURED']);
const openStatement = (m) => api.file(`/loans/${m.loanId}/statement`, undefined, { title: `Loan statement ${m.loanNo}` });

function MembersTab({ gl }) {
  const active = ['ACTIVE', 'CLOSED', 'WRITTEN_OFF'].includes(gl.status);
  return (
    <Card bodyClassName="p-0">
      <Table
        rows={gl.members}
        rowKey="loanId"
        columns={[
          {
            key: 'member',
            label: 'Member',
            primary: true,
            render: (m) => (
              <span className="flex items-center gap-2.5">
                <CustomerAvatar customer={m.customer} size="size-8" />
                <span>
                  <span className="block font-medium text-slate-900">{fullName(m.customer)}</span>
                  <RoleBadge role={m.role} />
                </span>
              </span>
            ),
          },
          { key: 'loan', label: 'Loan', render: (m) => <Link to={`/loans/${m.loanId}`} className="font-mono text-xs text-brand-700 hover:underline">{m.loanNo}</Link> },
          { key: 'principal', label: 'Principal', align: 'right', render: (m) => money(m.principal) },
          { key: 'inst', label: 'Instalment', align: 'right', hideOnMobile: true, render: (m) => money(m.instalmentAmount) },
          ...(active
            ? [
                { key: 'paid', label: 'Paid', align: 'right', render: (m) => money(m.totalPaid) },
                { key: 'out', label: 'Outstanding', align: 'right', emphasis: true, render: (m) => money(m.outstanding) },
                { key: 'due', label: 'Due now', align: 'right', render: (m) => money(m.dueNow) },
                { key: 'arr', label: 'Arrears', align: 'right', render: (m) => (m.arrears ? <span className="text-rose-600">{money(m.arrears)}</span> : '—') },
                { key: 'dpd', label: 'Days late', align: 'right', render: (m) => (m.daysPastDue ? <span className={m.daysPastDue > 30 ? 'font-semibold text-rose-600' : 'text-amber-700'}>{m.daysPastDue}</span> : '—') },
              ]
            : [
                { key: 'net', label: 'Receives', align: 'right', render: (m) => money(m.netDisbursement) },
                { key: 'upfront', label: 'Fee & collateral', render: (m) => <UpfrontBadge u={{ ...m.upfront, required: m.upfront.total > 0 }} /> },
              ]),
          { key: 'status', label: 'Status', render: (m) => <StatusBadge status={m.status} /> },
          ...(active ? [{ key: 'statement', label: '', align: 'right', render: (m) => (PAID_OUT.has(m.status) ? <Button size="sm" variant="ghost" icon={FileText} onClick={() => openStatement(m)} title={`Loan statement ${m.loanNo}`} aria-label={`Loan statement for ${fullName(m.customer)}`} /> : null) }] : []),
        ]}
        footer={
          <tr>
            <td className="td" colSpan={3}>Group total</td>
            <td className="td num">{money(gl.totals.principal)}</td>
            <td className="td" />
            {active ? (
              <>
                <td className="td num">{money(gl.totals.totalPaid)}</td>
                <td className="td num">{money(gl.totals.outstanding)}</td>
                <td className="td num">{money(gl.totals.dueNow)}</td>
                <td className="td num">{money(gl.totals.arrears)}</td>
                <td colSpan={3} />
              </>
            ) : (
              <>
                <td className="td num">{money(gl.totals.netDisbursement)}</td>
                <td colSpan={2} />
              </>
            )}
          </tr>
        }
      />
    </Card>
  );
}

/** Fee + collateral for every member who has not paid, in one go (each member gets their own receipt). */
function GroupUpfrontModal({ gl, onClose }) {
  const unpaid = gl.members.filter((m) => m.status === 'PENDING' && !m.upfront.paid && m.upfront.total > 0);
  const [f, setF] = useState({ method: 'CASH', paymentDate: todayIso(), reference: '' });
  const act = useAction(() => api.post(`/group-loans/${gl.id}/upfront-payments`, { ...f, reference: f.reference || null }), {
    success: (r) => `Fees and collateral recorded for ${r.receipts.length} member${r.receipts.length === 1 ? '' : 's'}`,
    invalidate: [...inv, 'accounts'],
    onSuccess: onClose,
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} wide title={`Fees & collateral — ${gl.groupLoanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Record {money(gl.upfront.unpaidTotal)}</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Every member pays a registration fee (not refundable) and a cash collateral, which is held in their own collateral account until their loan is repaid.</p>
      <div className="mb-4 overflow-hidden rounded-lg border border-slate-200">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr><th className="px-3 py-2 text-left font-medium">Member</th><th className="px-3 py-2 text-right font-medium">Fee</th><th className="px-3 py-2 text-right font-medium">Collateral</th><th className="px-3 py-2 text-right font-medium">Total</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {unpaid.map((m) => (
              <tr key={m.loanId}>
                <td className="px-3 py-2">{fullName(m.customer)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(m.upfront.fee)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(m.upfront.collateral)}</td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">{money(m.upfront.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Method"><Select value={f.method} onChange={set('method')} options={UPFRONT_PAYMENT_METHODS.map((m) => ({ value: m, label: m === 'SAVINGS' ? "From each member's collateral" : humanize(m) }))} /></Field>
        <Field label="Payment date"><Input type="date" max={todayIso()} min={gl.applicationDate} value={f.paymentDate} onChange={set('paymentDate')} /></Field>
        {f.method !== 'CASH' && f.method !== 'SAVINGS' && <Field label="Reference"><Input value={f.reference} onChange={set('reference')} /></Field>}
      </div>
      <p className="mt-3 text-xs text-slate-500">Each member's receipt can be printed from their loan page.</p>
    </Modal>
  );
}

function RepaymentsTab({ gl, canReverse, onReverse }) {
  return (
    <Card bodyClassName="p-0">
      <Table
        rows={gl.repayments}
        columns={[
          { key: 'receiptNo', label: 'Receipt', primary: true, render: (r) => <span className="font-mono text-xs font-medium">{r.receiptNo}</span> },
          { key: 'paymentDate', label: 'Date & time', render: (r) => paidAt(r.paymentDate, r.createdAt) },
          { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => <span className={r.reversed ? 'text-slate-400 line-through' : 'font-medium'}>{money(r.amount)}</span> },
          { key: 'members', label: 'Members paid', align: 'right', render: (r) => r.memberRepayments.length },
          { key: 'method', label: 'Method', render: (r) => humanize(r.method) },
          { key: 'reference', label: 'Reference', hideOnMobile: true, render: (r) => r.reference || '—' },
          { key: 'by', label: 'Received by', render: (r) => r.receiver?.name },
          { key: 'st', label: '', render: (r) => (r.reversed ? <Badge tone="red">Reversed</Badge> : null) },
          {
            key: 'a',
            label: '',
            align: 'right',
            render: (r) => (
              <span className="inline-flex gap-1">
                <Button size="sm" variant="ghost" icon={FileDown} onClick={() => api.file(`/group-loans/repayments/${r.id}/receipt`)}>Receipt</Button>
                {canReverse && !r.reversed && <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => onReverse(r)}>Reverse</Button>}
              </span>
            ),
          },
        ]}
        empty={<p className="py-8 text-center text-sm text-slate-500">No group payments yet.</p>}
      />
    </Card>
  );
}

function DetailsTab({ gl }) {
  return (
    <Card>
      <DescList
        items={[
          ['Applied (booked)', `${date(gl.applicationDate)} by ${gl.creator?.name ?? '—'}`],
          ['Loan officer', gl.officer?.name ?? 'Unassigned'],
          ['Interest', rateText(gl.ratePct, gl.rateBasis, gl.interestMethod)],
          ['Repayment', `${gl.instalments} × ${gl.frequency.toLowerCase()}`],
          ['Purpose', gl.purpose],
          ['Paid out', date(gl.disbursementDate)],
          ['First payment due', date(gl.firstRepaymentDate ?? gl.requestedFirstRepaymentDate)],
          ['Last payment due', date(gl.maturityDate)],
          ['Last paid', date(gl.lastRepaymentDate)],
          ['Group meets', [gl.group.meetingFrequency && humanize(gl.group.meetingFrequency), gl.group.meetingDay && `${humanize(gl.group.meetingDay)}s`, gl.group.meetingPlace].filter(Boolean).join(' · ') || '—'],
          ['Joint liability', 'Members guarantee each other; no individual guarantor is taken.'],
        ]}
      />
    </Card>
  );
}

function DecisionModal({ open, approve, gl, onClose }) {
  const [notes, setNotes] = useState('');
  const act = useAction(() => api.post(`/group-loans/${gl.id}/${approve ? 'approve' : 'reject'}`, { notes: notes || undefined }), {
    success: approve ? 'Group loan approved for every member' : 'Group loan rejected',
    invalidate: inv,
    onSuccess: onClose,
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={approve ? `Approve ${gl.groupLoanNo}` : `Reject ${gl.groupLoanNo}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={approve ? 'success' : 'danger'} loading={act.isPending} onClick={() => act.mutate()}>{approve ? 'Approve all' : 'Reject all'}</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">
        {gl.group.name}: {gl.members.length} members, {money(gl.totals.principal)} in total over {gl.instalments} {gl.frequency.toLowerCase()} instalments. The decision applies to every member's loan.
      </p>
      <Field label={approve ? 'Notes (optional)' : 'Reason for rejection *'}><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}

function DisburseModal({ gl, onClose }) {
  const bankAccounts = useBankAccounts();
  const [f, setF] = useState({ disbursementDate: todayIso(), firstRepaymentDate: gl.requestedFirstRepaymentDate ?? '', method: 'CASH', reference: '', bankAccountId: '', chequeDate: '' });
  const [cheques, setCheques] = useState(() => Object.fromEntries(gl.members.map((m) => [m.loanId, ''])));
  const isCheque = f.method === 'CHEQUE';
  const needsBank = BANK_DISBURSEMENT_METHODS.includes(f.method);
  const accounts = (bankAccounts.data ?? []).filter((a) => !a.branchId || a.branchId === gl.branchId);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const first = useApi('loan-preview', `/loans/${gl.members[0].loanId}/preview-schedule`, { disbursementDate: f.disbursementDate, firstRepaymentDate: f.firstRepaymentDate || undefined }, { enabled: !!f.disbursementDate, retry: false });
  /** Fill the following members' cheque numbers in sequence from the first one entered. */
  const numberFrom = () => {
    const start = cheques[gl.members[0].loanId];
    const m = /^(.*?)(\d+)$/.exec(start ?? '');
    if (!m) return;
    setCheques(Object.fromEntries(gl.members.map((x, i) => [x.loanId, `${m[1]}${String(Number(m[2]) + i).padStart(m[2].length, '0')}`])));
  };
  const missing = (needsBank && !f.bankAccountId) || (isCheque && gl.members.some((m) => !cheques[m.loanId]?.trim()));
  const act = useAction(
    () =>
      api.post(`/group-loans/${gl.id}/disburse`, {
        disbursementDate: f.disbursementDate,
        firstRepaymentDate: f.firstRepaymentDate || null,
        method: f.method,
        reference: isCheque ? null : f.reference || null,
        bankAccountId: needsBank && f.bankAccountId ? Number(f.bankAccountId) : null,
        chequeDate: isCheque ? f.chequeDate || f.disbursementDate : null,
        cheques: isCheque ? gl.members.map((m) => ({ loanId: m.loanId, number: cheques[m.loanId].trim(), payeeName: fullName(m.customer) })) : undefined,
      }),
    { success: `Disbursed to ${gl.members.length} members — schedules generated`, invalidate: inv, onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} wide title={`Disburse ${gl.groupLoanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={missing} onClick={() => act.mutate()}>Disburse {money(gl.totals.netDisbursement)}</Button></>}>
      <p className="mb-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
        Every member is paid on the same day and repays on the same dates. Total to pay out: <strong>{money(gl.totals.netDisbursement)}</strong> (after upfront fees).
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Disbursement date"><Input type="date" max={todayIso()} value={f.disbursementDate} onChange={set('disbursementDate')} /></Field>
        <Field label="Override first payment (optional)" hint="Leave blank to use the calculated date"><Input type="date" value={f.firstRepaymentDate} onChange={set('firstRepaymentDate')} /></Field>
        <div className="rounded-lg border border-brand-100 bg-brand-50/60 px-3 py-2.5 text-sm sm:col-span-2" aria-live="polite">
          {first.error ? <span className="text-rose-700">{first.error.message}</span> : first.data ? <span className="text-brand-900">First payment <strong>{date(first.data.firstDueDate)}</strong> · last payment {date(first.data.maturityDate)}</span> : <span className="text-slate-500">Calculating first payment…</span>}
        </div>
        <Field label="Method"><Select value={f.method} onChange={set('method')} options={DISBURSEMENT_METHODS.map((m) => ({ value: m, label: m === 'SAVINGS' ? "Credit each member's collateral" : m === 'CHEQUE' ? 'Cheque (one per member)' : humanize(m) }))} /></Field>
        {!isCheque && <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="MoMo / transfer ref." /></Field>}
        {isCheque && <Field label="Cheque date" hint="Defaults to the disbursement date"><Input type="date" value={f.chequeDate} onChange={set('chequeDate')} /></Field>}
        {needsBank && (
          <Field label="Paid from (company bank account) *" className="sm:col-span-2">
            <Select value={f.bankAccountId} onChange={set('bankAccountId')} placeholder="Select bank account" options={accounts.map((a) => ({ value: a.id, label: bankLabel(a) }))} />
          </Field>
        )}
      </div>
      {isCheque && (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium text-slate-900">Cheque numbers</p>
            <Button size="sm" variant="ghost" onClick={numberFrom} disabled={!/\d$/.test(cheques[gl.members[0].loanId] ?? '')}>Number the rest in sequence</Button>
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
            {gl.members.map((m) => (
              <li key={m.loanId} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm">{fullName(m.customer)}</span>
                <span className="w-28 text-right text-sm tabular-nums text-slate-600">{money(m.netDisbursement)}</span>
                <Input className="w-36" inputMode="numeric" placeholder="Cheque no." value={cheques[m.loanId]} onChange={(e) => setCheques((c) => ({ ...c, [m.loanId]: e.target.value }))} aria-label={`Cheque number for ${fullName(m.customer)}`} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

function RepayModal({ gl, onClose }) {
  const [f, setF] = useState({ amount: gl.totals.dueNow ? moneyPlain(gl.totals.dueNow) : '', paymentDate: todayIso(), method: 'CASH', reference: '', notes: '' });
  const [split, setSplit] = useState({}); // loanId → amount string
  const [manual, setManual] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const q = useDebounced({ amount: f.amount, paymentDate: f.paymentDate }, 300);
  const suggestion = useQuery({
    queryKey: ['group-split', gl.id, q],
    queryFn: () => api.get(`/group-loans/${gl.id}/repayment-split`, { amount: Number(q.amount) > 0 ? q.amount : undefined, paymentDate: q.paymentDate }),
    retry: false,
  });
  useEffect(() => {
    if (suggestion.data && !manual) setSplit(Object.fromEntries(suggestion.data.members.map((m) => [m.loanId, moneyPlain(m.amount)])));
  }, [suggestion.data, manual]);
  const byLoan = new Map((suggestion.data?.members ?? []).map((m) => [m.loanId, m]));
  const members = gl.members.filter((m) => byLoan.has(m.loanId));
  const amount = toMinor(f.amount);
  const allocated = members.reduce((a, m) => a + (Number(split[m.loanId]) > 0 ? toMinor(split[m.loanId]) : 0), 0);
  const balanced = amount > 0 && allocated === amount;

  const act = useAction(
    () => api.post(`/group-loans/${gl.id}/repayments`, { ...f, split: members.map((m) => ({ loanId: m.loanId, amount: split[m.loanId] || '0' })) }),
    {
      success: (r) => `Group payment recorded. Receipt ${r.receipt.receiptNo} — kept under Receipts`,
      invalidate: [...inv, 'receipts'],
      onSuccess: () => onClose(),
    },
  );

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`Group payment — ${gl.group.name}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!balanced || suggestion.isFetching} onClick={() => act.mutate()}>Record payment</Button></>}
    >
      <div className="mb-3 grid grid-cols-2 gap-2 text-center">
        {[['Due now', gl.totals.dueNow], ['Full settlement', gl.totals.outstanding]].map(([label, v]) => (
          <button key={label} type="button" onClick={() => { setManual(false); setF({ ...f, amount: moneyPlain(v) }); }} className="rounded-lg border border-slate-200 px-2 py-2 hover:border-brand-300 hover:bg-brand-50">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-sm font-semibold tabular-nums">{money(v)}</p>
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount received from the group (GH₵) *"><Input inputMode="decimal" value={f.amount} onChange={(e) => { setManual(false); set('amount')(e); }} autoFocus /></Field>
        <Field label="Payment date"><Input type="date" max={todayIso()} value={f.paymentDate} onChange={set('paymentDate')} /></Field>
        <Field label="Method"><Select value={f.method} onChange={set('method')} options={GROUP_PAYMENT_METHODS.map((m) => ({ value: m, label: humanize(m) }))} /></Field>
        <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="e.g. Meeting 5" /></Field>
      </div>

      <div className="mt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-900">Shared among members</p>
          {manual && <Button size="sm" variant="ghost" onClick={() => setManual(false)}>Share automatically</Button>}
        </div>
        {suggestion.isError && <p className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{suggestion.error.message}</p>}
        <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
          {members.map((m) => (
            <li key={m.loanId} className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-x-3 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_8rem]">
              <span className="truncate text-sm">{fullName(m.customer)}</span>
              <span className="hidden text-right text-xs text-slate-500 sm:block">due {money(byLoan.get(m.loanId).due)}</span>
              <span className="hidden text-right text-xs text-slate-500 sm:block">owes {money(byLoan.get(m.loanId).outstanding)}</span>
              <Input className="text-right" inputMode="decimal" value={split[m.loanId] ?? ''} onChange={(e) => { setManual(true); setSplit((s) => ({ ...s, [m.loanId]: e.target.value })); }} aria-label={`Amount for ${fullName(m.customer)}`} />
            </li>
          ))}
        </ul>
        <p className={`mt-2 text-right text-sm tabular-nums ${amount > 0 && !balanced ? 'font-medium text-rose-600' : 'text-slate-600'}`}>
          Shared {money(allocated)} of {money(amount)}{amount > 0 && !balanced && ` · ${allocated > amount ? 'over' : 'short'} by ${money(Math.abs(amount - allocated))}`}
        </p>
        <p className="mt-1 text-xs text-slate-500">Automatic sharing pays what each member has due first (in proportion if the money is short), then spreads any extra over their balances. You can change any member's amount.</p>
      </div>
      <Field label="Notes" className="mt-3"><Input value={f.notes} onChange={set('notes')} /></Field>
    </Modal>
  );
}

function ReverseModal({ receipt, onClose }) {
  const [reason, setReason] = useState('');
  const ask = useSecondApprover();
  const act = useAction(() => api.post(`/group-loans/repayments/${receipt.id}/reverse`, { reason }), { success: doneOrAsked('Group payment reversed'), invalidate: [...inv, 'approval-requests'], onSuccess: () => { setReason(''); onClose(); } });
  return (
    <Modal open={!!receipt} onClose={onClose} title={receipt ? `Reverse ${receipt.receiptNo}` : ''} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={act.isPending} onClick={() => act.mutate()}>{ask ? 'Ask to reverse' : 'Reverse group payment'}</Button></>}>
      {receipt && <p className="mb-3 text-sm text-slate-600">{money(receipt.amount)} received on {paidAt(receipt.paymentDate, receipt.createdAt)}. Every member's share is reversed and their schedules recalculated.</p>}
      {ask && <SecondNote />}
      <Field label="Reason *"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}
