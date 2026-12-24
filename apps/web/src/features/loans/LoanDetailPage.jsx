import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Banknote, Check, FileDown, FileText, Lock, Printer, Receipt, RotateCcw, ShieldCheck, Wallet, X } from 'lucide-react';
import { SECTOR_LABELS, BANK_DISBURSEMENT_METHODS, DISBURSEMENT_METHODS, PAYMENT_METHODS, UPFRONT_PAYMENT_METHODS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { bankLabel, useBankAccounts } from '../../lib/lookups.js';
import CustomerAvatar from '../customers/CustomerAvatar.jsx';
import { FollowUpTab, LoanLinks, LoanOpsActions } from './LoanOps.jsx';
import { CancelChequeModal, ChequeBadge, ClearChequesModal, ReissueChequeModal } from '../cheques/ChequeModals.jsx';
import { date, dateDay, dateTime, fullName, graceText, humanize, money, moneyPlain, todayIso, rateText, paidAt } from '../../lib/format.js';
import DisclosureTab from './DisclosureTab.jsx';
import CorrectLoanButton from './CorrectLoan.jsx';
import EditScheduleButton from './EditSchedule.jsx';
import LoanDates from '../../components/LoanDates.jsx';
import { AssessmentTab, SecurityTab } from './LoanRisk.jsx';
import { PendingRequests, ReversalNote, SecondNote, doneOrAsked, mayReverse, useOnlyAsks, useReversalAsked, useSecondApprover } from './Requests.jsx';
import { Badge, Button, Card, DescList, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Stat, StatusBadge, Table, Tabs, Textarea } from '../../components/ui.jsx';

const methods = PAYMENT_METHODS.map((m) => ({ value: m, label: humanize(m) }));
const inv = ['loan', 'loans', 'schedule', 'repayments', 'prior-payments', 'ledger', 'dashboard', 'customer', 'cash-collateral', 'security'];

export default function LoanDetailPage() {
  const { id } = useParams();
  const { can, user } = useAuth();
  const [tab, setTab] = useState('schedule');
  const [modal, setModal] = useState(null);
  const loan = useApi('loan', `/loans/${id}`);
  const schedule = useApi('schedule', `/loans/${id}/schedule`, undefined, { enabled: !!loan.data?.disbursementDate });
  const repayments = useApi('repayments', `/loans/${id}/repayments`, undefined, { enabled: !!loan.data?.disbursementDate });
  const prior = useApi('prior-payments', `/loans/${id}/prior-payments`, undefined, { enabled: !!loan.data?.migratedAt });
  const ledger = useApi('ledger', `/loans/${id}/ledger`, undefined, { enabled: tab === 'ledger' && !!loan.data?.accountId });
  const compliance = useApi('compliance-settings', '/compliance/settings');

  if (loan.isLoading) return <Loading />;
  if (loan.error) return <ErrorBox error={loan.error} />;
  const l = loan.data;
  const close = () => setModal(null);
  // Customer due diligence first (Compliance settings): no approval or payout until the customer's KYC is verified.
  const kycBlock = compliance.data?.kycBeforeLoan !== false && ['PENDING', 'APPROVED'].includes(l.status) && l.customer.kycStatus !== 'VERIFIED';
  const kycWhy = l.customer.kycStatus === 'REJECTED' ? "The customer's KYC was rejected" : "The customer's KYC must be verified first";

  return (
    <>
      <PageHeader
        back={<Link to="/loans" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Loans</Link>}
        title={
          <span className="flex items-center gap-2">
            {l.loanNo} <StatusBadge status={l.status} />
            {l.isDefaulted && l.status === 'ACTIVE' && <Badge tone="red">Defaulter</Badge>}
          </span>
        }
        subtitle={
          <span className="mt-1 flex items-center gap-2.5">
            <CustomerAvatar customer={l.customer} size="size-10" enlarge />
            <span>
              <Link to={`/customers/${l.customerId}`} className="font-medium text-brand-600 hover:underline">{fullName(l.customer)}</Link> · {l.product.name} · {l.branch.name}
            </span>
          </span>
        }
        actions={
          <>
            {l.status === 'PENDING' && can('loans.approve') && !l.groupLoan && (l.createdBy === user.id || l.approvals?.some((a) => a.userId === user.id) ? (
              <span className="max-w-64 text-right text-xs text-slate-500">{l.createdBy === user.id ? 'You submitted this application, so someone else must approve or reject it.' : 'You have approved it; a second approver is needed.'}</span>
            ) : (
              <>
                <Button variant="secondary" icon={X} onClick={() => setModal('reject')}>Reject</Button>
                <Button variant="success" icon={Check} disabled={(l.upfront.required && !l.upfront.paid) || kycBlock} title={kycBlock ? kycWhy : l.upfront.required && !l.upfront.paid ? 'The registration fee and collateral must be paid first' : undefined} onClick={() => setModal('approve')}>Approve</Button>
              </>
            ))}
            {l.status === 'APPROVED' && can('loans.disburse') && !l.groupLoan && <Button icon={Banknote} disabled={kycBlock} title={kycBlock ? kycWhy : undefined} onClick={() => setModal('disburse')}>Disburse</Button>}
            {l.status === 'ACTIVE' && can('loans.writeoff') && <Button variant="secondary" icon={Ban} onClick={() => setModal('writeoff')}>Write off</Button>}
            {l.status === 'ACTIVE' && can('repayments.post') && <Button icon={Receipt} onClick={() => setModal('repay')}>Post repayment</Button>}
            <LoanOpsActions loan={l} />
            <CorrectLoanButton loan={l} />
            {l.status !== 'REJECTED' && (
              <Button
                variant="secondary"
                icon={Printer}
                title={l.disbursementDate ? 'Print or download the schedule for the customer' : 'Proposed schedule, as if paid out today: print or download it for the customer'}
                onClick={() => api.file(`/loans/${id}/schedule`, { format: 'pdf' }, { title: `Repayment schedule ${l.loanNo}` })}
              >
                Repayment schedule
              </Button>
            )}
            {l.disbursementDate && (
              <Button
                variant="secondary"
                icon={FileText}
                title="The customer's details, the loan, every payment with the balance after it, and what is owed now: print or download it"
                onClick={() => api.file(`/loans/${id}/statement`, undefined, { title: `Loan statement ${l.loanNo}` })}
              >
                Loan statement
              </Button>
            )}
          </>
        }
      />

      <LoanDates loan={l} />
      <PendingRequests loanId={l.id} />
      {l.status === 'APPROVED' && !l.termsAcceptedAt && compliance.data?.acceptanceBeforePayout !== false && (
        <p className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
          <FileText className="size-4 shrink-0" />
          <span><strong>Terms not accepted yet.</strong> Issue the key facts statement and the loan agreement, then record the customer&apos;s acceptance before paying out.</span>
          <button type="button" className="font-medium underline" onClick={() => setTab('cost')}>Cost &amp; documents</button>
        </p>
      )}
      {kycBlock && (
        <p className="mb-4 flex gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <span>
            {l.customer.kycStatus === 'REJECTED'
              ? <><strong>KYC rejected.</strong> {fullName(l.customer)}'s KYC was rejected, so this loan can't be {l.status === 'PENDING' ? 'approved' : 'paid out'}. Reject it, or have a manager review the customer.</>
              : <><strong>KYC not verified.</strong> A manager must verify {fullName(l.customer)}'s identity (Ghana Card check, then KYC status <b>Verified</b>) before this loan can be {l.status === 'PENDING' ? 'approved' : 'paid out'}.</>}
            {' '}<Link to={`/customers/${l.customerId}`} className="font-medium underline">Open the customer</Link>
          </span>
        </p>
      )}
      {l.groupLoan && (
        <p className="mb-4 rounded-lg bg-brand-50 px-4 py-2.5 text-sm text-brand-900 ring-1 ring-brand-100">
          Part of group loan <Link to={`/group-loans/${l.groupLoan.id}`} className="font-semibold underline">{l.groupLoan.groupLoanNo}</Link> to <Link to={`/groups/${l.groupLoan.group.id}`} className="font-semibold underline">{l.groupLoan.group.name}</Link>.
          {['PENDING', 'APPROVED'].includes(l.status) ? ' It is approved and disbursed together with the other members, on the group loan.' : ' The group usually pays at its meeting; this member can also pay on their own here.'}
        </p>
      )}
      <LoanLinks loan={l} />
      {l.migratedAt && (
        <p className="mb-4 rounded-lg bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-slate-200">
          Brought over from the previous system{l.externalRef ? <> (old loan <strong>{l.externalRef}</strong>)</> : ''}: the schedule was rebuilt from the original terms and what had been repaid there is shown as paid on the import date.
        </p>
      )}
      <UpfrontPanel loan={l} onPay={() => setModal('upfront')} onApply={() => setModal('collateral')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Principal" value={money(l.principal)} sub={rateText(l.ratePct, l.rateBasis, l.interestMethod)} />
        <Stat label="Total repayable" value={money(l.totalRepayable)} sub={`${l.instalments} × ${l.frequency.toLowerCase()}`} />
        <Stat label="Paid" value={money(l.totalPaid)} />
        <Stat label="Outstanding" value={money(l.totalOutstanding)} sub={l.penaltyOutstanding ? `incl. penalty ${money(l.penaltyOutstanding)}` : undefined} />
        <Stat label="Arrears" value={money(l.arrearsAmount)} tone={l.arrearsAmount ? 'red' : undefined} sub={l.daysPastDue ? `${l.daysPastDue} days past due` : 'Up to date'} />
        <Stat label="Next due" value={date(l.nextDueDate)} sub={l.maturityDate ? `Last payment due ${date(l.maturityDate)}` : undefined} />
      </div>

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'schedule', label: 'Schedule' },
            { value: 'repayments', label: 'Repayments', count: repayments.data ? repayments.data.length + (prior.data?.rows.length ?? 0) + (prior.data?.unitemised ? 1 : 0) : undefined },
            { value: 'ledger', label: 'Account ledger' },
            { value: 'followup', label: 'Follow-up' },
            { value: 'details', label: 'Details' },
            { value: 'assessment', label: 'Assessment' },
            { value: 'security', label: 'Security' },
            { value: 'cost', label: 'Cost & documents' },
          ]}
        />
        {tab === 'schedule' && <ScheduleTab loan={l} rows={schedule.data} />}
        {tab === 'repayments' && <RepaymentsTab rows={repayments.data} prior={prior.data} canReverse={mayReverse(can)} askOnly={!can('repayments.reverse')} onReverse={(r) => setModal(r.prior ? { reversePrior: r } : { reverse: r })} />}
        {tab === 'ledger' && <LedgerTab rows={ledger.data} loading={ledger.isLoading} hasAccount={!!l.accountId} />}
        {tab === 'details' && <DetailsTab loan={l} />}
        {tab === 'cost' && <DisclosureTab loan={l} />}
        {tab === 'assessment' && <AssessmentTab loan={l} />}
        {tab === 'security' && <SecurityTab loan={l} />}
        {tab === 'followup' && <FollowUpTab loan={l} />}
      </div>

      <DecisionModal open={modal === 'approve' || modal === 'reject'} approve={modal === 'approve'} loan={l} onClose={close} />
      <DisburseModal open={modal === 'disburse'} loan={l} onClose={close} />
      <RepayModal open={modal === 'repay'} loan={l} onClose={close} />
      <WriteOffModal open={modal === 'writeoff'} loan={l} onClose={close} />
      <ReverseModal repayment={modal?.reverse} onClose={close} />
      <ReversePriorModal loan={l} payment={modal?.reversePrior} onClose={close} />
      <UpfrontModal open={modal === 'upfront'} loan={l} onClose={close} />
      <ApplyCollateralModal open={modal === 'collateral'} loan={l} onClose={close} />
    </>
  );
}

/** Registration fee + collateral: what is due before approval, then what was paid and what collateral is held. */
function UpfrontPanel({ loan: l, onPay, onApply }) {
  const { can } = useAuth();
  const u = l.upfront;
  if (!u || (!u.required && !u.paid)) return null;
  const parts = <>registration fee <strong>{money(u.registrationFee)}</strong>{u.supportFee ? <> + software support fee <strong>{money(u.supportFee)}</strong></> : null}{u.collateral ? <> + cash collateral <strong>{money(u.collateral)}</strong>{u.paid ? '' : ` (${u.collateralPct}%)`}</> : null}</>;
  if (!u.paid) {
    if (l.status !== 'PENDING') return null;
    return (
      <div className="mb-4 flex flex-col gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex gap-2.5">
          <Wallet className="mt-0.5 size-4 shrink-0" />
          <span>
            Before this loan can be approved the customer must pay the {parts} = <strong>{money(u.total)}</strong>. Not paid yet.
            {u.reuse?.usable > 0 && (
              <span className="mt-1 block">
                <Lock className="mr-1 inline size-3.5 align-[-2px]" />
                The customer already has <strong>{money(u.reuse.usable)}</strong> that can be used as collateral for this loan ({reuseParts(u.reuse)}).{' '}
                {u.reuse.topUp > 0 ? <>Use it, and ask for a <strong>collateral top-up of {money(u.reuse.topUp)}</strong>.</> : <>Use it: no new collateral is needed.</>}
              </span>
            )}
          </span>
        </p>
        {can('repayments.post') && <Button size="sm" className="shrink-0" icon={Receipt} onClick={onPay}>Record fee &amp; collateral</Button>}
      </div>
    );
  }
  if (u.method === 'MIGRATED') {
    return (
      <div className="mb-4 flex flex-col gap-3 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-slate-200 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <span>Cash collateral of <strong>{money(u.collateral)}</strong> brought over from the previous system{u.collateralHeld > 0 ? `; ${money(u.collateralHeld)} held as collateral` : ''}.</span>
        </p>
        {l.status === 'ACTIVE' && u.collateralHeld > 0 && can('loans.writeoff') && <Button size="sm" variant="secondary" icon={Wallet} onClick={onApply}>Apply collateral</Button>}
      </div>
    );
  }
  const collateralText = u.collateralHeld > 0
    ? <><Lock className="mr-1 inline size-3.5 align-[-2px]" />{money(u.collateralHeld)} held as collateral{u.collateralApplied ? `, ${money(u.collateralApplied)} applied to the loan` : ''}</>
    : u.collateralApplied ? `${money(u.collateralApplied)} applied to the loan${u.collateralReleasedDate ? `; rest released ${date(u.collateralReleasedDate)}` : ''}`
    : u.collateralReleasedDate ? `Collateral released ${date(u.collateralReleasedDate)}` : null;
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-lg bg-emerald-50/70 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex gap-2.5">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>
          Paid {parts} on {paidAt(u.paidDate, u.paidAt)} ({humanize(u.method)}), receipt <span className="font-mono text-xs">{u.receiptNo}</span>.
          {collateralText && <span className="block text-xs text-emerald-800">{collateralText}</span>}
        </span>
      </p>
      <span className="flex shrink-0 gap-2">
        <Button size="sm" variant="secondary" icon={FileDown} onClick={() => api.file(`/loans/${l.id}/upfront-receipt`)}>Receipt</Button>
        {l.status === 'ACTIVE' && u.collateralHeld > 0 && can('loans.writeoff') && <Button size="sm" variant="secondary" icon={Wallet} onClick={onApply}>Apply collateral</Button>}
      </span>
    </div>
  );
}

/** "GH₵100.00 held on LN0000004, which this loan tops up; GH₵50.00 free in savings" */
const reuseParts = (r) => [
  r.carry > 0 && `${money(r.carry)} held on ${r.carriedFrom.loanNo}, which this loan tops up`,
  r.fromSavings > 0 && `${money(r.fromSavings)} free in collateral`,
].filter(Boolean).join('; ');

function UpfrontModal({ open, loan, onClose }) {
  const u = loan.upfront;
  const r = u?.reuse;
  const [f, setF] = useState({ method: 'CASH', paymentDate: todayIso(), reference: '', useHeld: true });
  const reusing = !!(r?.usable > 0 && f.useHeld);
  // Paid now by the method: from savings, everything not moved from the topped-up loan; otherwise only the top-up.
  const usedHere = !reusing ? 0 : f.method === 'SAVINGS' ? r.carry : r.usable;
  const payNow = u ? u.total - usedHere : 0;
  const act = useAction(() => api.post(`/loans/${loan.id}/upfront-payment`, { ...f, useHeld: reusing, reference: f.reference || null }), {
    success: (l) => `Fee and collateral recorded (receipt ${l.upfront.receiptNo} — kept under Receipts). The loan can now be approved`,
    invalidate: [...inv, 'accounts', 'receipts'],
    onSuccess: () => onClose(),
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (!u) return null;
  return (
    <Modal open={open} onClose={onClose} title={`Fee & collateral — ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Record {money(payNow)}</Button></>}>
      <dl className="mb-4 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
        <div className="flex justify-between px-3 py-2"><dt className="text-slate-600">Registration fee · not refundable</dt><dd className="tabular-nums">{money(u.registrationFee)}</dd></div>
        {u.supportFee > 0 && <div className="flex justify-between px-3 py-2"><dt className="text-slate-600">Software support fee · not refundable</dt><dd className="tabular-nums">{money(u.supportFee)}</dd></div>}
        {u.collateral > 0 && <div className="flex justify-between px-3 py-2"><dt className="text-slate-600">Cash collateral ({u.collateralPct}%) · held as collateral</dt><dd className="tabular-nums">{money(u.collateral)}</dd></div>}
        {usedHere > 0 && <div className="flex justify-between px-3 py-2 text-emerald-800"><dt>Less collateral the customer already has</dt><dd className="tabular-nums">−{money(usedHere)}</dd></div>}
        {reusing && f.method !== 'SAVINGS' && u.collateral > 0 && <div className="flex justify-between px-3 py-2"><dt className="text-slate-600">Collateral top-up to collect</dt><dd className="tabular-nums">{money(r.topUp)}</dd></div>}
        <div className="flex justify-between bg-slate-50 px-3 py-2 font-semibold"><dt>{f.method === 'SAVINGS' ? 'Total from collateral' : 'Total to receive now'}</dt><dd className="tabular-nums">{money(payNow)}</dd></div>
      </dl>
      {r?.usable > 0 && (
        <label className="mb-4 flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.useHeld} onChange={(e) => setF({ ...f, useHeld: e.target.checked })} />
          <span>
            <b>Use the {money(r.usable)} the customer already has as collateral for this loan</b> ({reuseParts(r)}).{' '}
            {r.topUp > 0 ? <>It does not cover the {money(u.collateral)} needed: collect a <b>top-up of {money(r.topUp)}</b>.</> : 'It covers all the collateral needed.'}
          </span>
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Method"><Select value={f.method} onChange={set('method')} options={UPFRONT_PAYMENT_METHODS.map((m) => ({ value: m, label: m === 'SAVINGS' ? "From the customer's collateral" : humanize(m) }))} /></Field>
        <Field label="Payment date"><Input type="date" max={todayIso()} min={loan.applicationDate} value={f.paymentDate} onChange={set('paymentDate')} /></Field>
        {f.method !== 'CASH' && f.method !== 'SAVINGS' && <Field label="Reference" className="sm:col-span-2"><Input value={f.reference} onChange={set('reference')} placeholder="MoMo / transfer / cheque ref." /></Field>}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        {f.method === 'SAVINGS'
          ? 'The fee is taken from the free collateral balance and the collateral amount is locked where it is. The customer needs at least the total available (not already held for another loan).'
          : reusing
            ? 'The collateral the customer already has is locked for this loan where it is; the top-up is paid into their collateral account and locked with it, until the loan is fully repaid.'
            : 'The collateral is paid into the customer\'s collateral account (opened automatically if they have none) and locked until the loan is fully repaid.'}
      </p>
    </Modal>
  );
}

function ApplyCollateralModal({ open, loan, onClose }) {
  const held = loan.upfront?.collateralHeld ?? 0;
  const suggest = Math.min(held, loan.arrearsAmount || loan.totalOutstanding);
  const [f, setF] = useState({ amount: '', notes: '' });
  const act = useAction(() => api.post(`/loans/${loan.id}/apply-collateral`, { amount: f.amount || moneyPlain(suggest), notes: f.notes || null }), {
    success: (r) => `${money(r.amount)} of collateral applied — receipt ${r.receiptNo}`,
    invalidate: [...inv, 'accounts'],
    onSuccess: () => {
      onClose();
      setF({ amount: '', notes: '' });
    },
  });
  return (
    <Modal open={open} onClose={onClose} title={`Apply collateral — ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Apply to loan</Button></>}>
      <p className="mb-3 text-sm text-slate-600">
        {money(held)} of cash collateral is held in {fullName(loan.customer)}'s collateral. The amount you apply is taken from it and paid into the loan like a repayment (oldest instalment first). Arrears: {money(loan.arrearsAmount)}; outstanding: {money(loan.totalOutstanding)}.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (GH₵)" hint={`Up to ${money(Math.min(held, loan.totalOutstanding))}`}><Input inputMode="decimal" placeholder={moneyPlain(suggest)} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label="Notes"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Three weeks in arrears" /></Field>
      </div>
    </Modal>
  );
}

function ScheduleTab({ loan, rows }) {
  if (!loan.disbursementDate) {
    return (
      <Card>
        <p className="text-sm text-slate-500">
          The repayment schedule is generated when the loan is disbursed. Expected at application: {money(loan.totalRepayable)} repayable, net disbursement {money(loan.netDisbursement)}.
        </p>
      </Card>
    );
  }
  if (!rows) return <Loading />;
  const tot = (k) => rows.reduce((a, r) => a + r[k], 0);
  const due = (r) => r.principalDue + r.interestDue + r.chargesDue + r.penaltyDue;
  const paid = (r) => r.principalPaid + r.interestPaid + r.chargesPaid + r.penaltyPaid;
  return (
    <Card bodyClassName="p-0">
      {(loan.terms?.scheduleEdited || loan.status === 'ACTIVE') && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
          <span className="text-xs text-slate-500">{loan.terms?.scheduleEdited ? `Instalments edited by hand on ${date(loan.terms.scheduleEdited.on)}.` : ''}</span>
          <EditScheduleButton loan={loan} rows={rows} />
        </div>
      )}
      <Table
        dense
        numbered={false}
        rows={rows}
        columns={[
          { key: 'instalmentNo', label: '#', hideOnMobile: true },
          { key: 'dueDate', label: 'Due date', primary: true, render: (r) => <span><span className="mr-1.5 text-xs font-normal text-slate-400 lg:hidden">#{r.instalmentNo}</span>{dateDay(r.dueDate)}</span> },
          { key: 'principalDue', label: 'Principal', align: 'right', hideOnMobile: true, render: (r) => money(r.principalDue) },
          { key: 'interestDue', label: 'Interest', align: 'right', hideOnMobile: true, render: (r) => money(r.interestDue) },
          { key: 'chargesDue', label: 'Charges', align: 'right', hideOnMobile: true, render: (r) => money(r.chargesDue) },
          { key: 'penaltyDue', label: 'Penalty', align: 'right', render: (r) => (r.penaltyDue ? <span className="text-rose-600">{money(r.penaltyDue)}</span> : '—') },
          { key: 'due', label: 'Total due', align: 'right', emphasis: true, render: (r) => <span className="font-medium">{money(due(r))}</span> },
          { key: 'paid', label: 'Paid', align: 'right', render: (r) => money(paid(r)) },
          { key: 'bal', label: 'Balance', align: 'right', render: (r) => money(due(r) - paid(r)) },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'paidDate', label: 'Paid on', render: (r) => date(r.paidDate) },
        ]}
        footer={
          <tr>
            <td className="td" colSpan={2}>Total</td>
            {['principalDue', 'interestDue', 'chargesDue', 'penaltyDue'].map((k) => <td key={k} className="td num">{money(tot(k))}</td>)}
            <td className="td num">{money(rows.reduce((a, r) => a + due(r), 0))}</td>
            <td className="td num">{money(rows.reduce((a, r) => a + paid(r), 0))}</td>
            <td className="td num">{money(loan.totalOutstanding)}</td>
            <td colSpan={2} />
          </tr>
        }
      />
    </Card>
  );
}

/**
 * This app's repayments, plus (on a loan brought over from the old system) the payments made there: each one
 * imported from the old payment history, and whatever of the amount repaid before the import they don't cover.
 */
function RepaymentsTab({ rows, prior, canReverse, askOnly, onReverse }) {
  if (!rows) return <Card><p className="text-sm text-slate-500">No repayments yet.</p></Card>;
  const old = [
    ...(prior?.rows ?? []).map((p) => ({ ...p, id: `p${p.id}`, priorId: p.id, prior: true, receiptNo: p.reference })),
    ...(prior?.unitemised ? [{ ...prior.unitemised, id: 'unitemised', prior: true, unitemised: true }] : []),
  ];
  const all = [...rows, ...old].sort((a, b) => (a.paymentDate === b.paymentDate ? (a.prior ? 1 : 0) - (b.prior ? 1 : 0) : a.paymentDate < b.paymentDate ? 1 : -1));
  return (
    <Card bodyClassName="p-0">
      {prior?.migrated && (
        <p className="border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
          Repaid in the previous system before the import on {date(prior.importedOn)}: <strong>{money(prior.amountPaid)}</strong>.
          {prior.unitemised ? ' Payments not listed one by one show as a single line; import the old payment history (Data import, step 4) to list them.' : ''}
        </p>
      )}
      <Table
        rows={all}
        columns={[
          { key: 'receiptNo', label: 'Receipt', render: (r) => (r.unitemised ? <span className="text-xs text-slate-500">—</span> : <span className="font-mono text-xs">{r.receiptNo ?? '—'}</span>) },
          { key: 'paymentDate', label: 'Date & time', render: (r) => (r.unitemised ? `Up to ${date(r.paymentDate)}` : r.prior ? date(r.paymentDate) : paidAt(r.paymentDate, r.createdAt)) },
          { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => <span className={r.reversed ? 'text-slate-400 line-through' : 'font-medium'}>{money(r.amount)}</span> },
          { key: 'p', label: 'Principal', align: 'right', render: (r) => money(r.principalPaid) },
          { key: 'i', label: 'Interest', align: 'right', render: (r) => money(r.interestPaid) },
          { key: 'c', label: 'Charges', align: 'right', render: (r) => money(r.chargesPaid) },
          { key: 'pen', label: 'Penalty', align: 'right', render: (r) => money(r.penaltyPaid) },
          { key: 'method', label: 'Method', render: (r) => (r.unitemised ? 'Not itemised' : r.method ? humanize(r.method) : '—') },
          { key: 'by', label: 'Received by', render: (r) => (r.prior ? <span className="text-slate-500">Previous system</span> : r.receiver?.name) },
          {
            key: 'st',
            label: '',
            render: (r) => (
              <span className="inline-flex gap-1">
                {r.prior && <Badge tone="slate">Previous system</Badge>}
                {r.reversed ? <Badge tone="red" title={r.reversalReason}>Reversed</Badge> : r.groupRepaymentId ? <Badge tone="violet">Group payment</Badge> : null}
              </span>
            ),
          },
          {
            key: 'a',
            label: '',
            align: 'right',
            render: (r) => (
              <span className="inline-flex gap-1">
                {!r.prior && <Button size="sm" variant="ghost" icon={FileDown} onClick={() => api.file(`/repayments/${r.id}/receipt`)}>Receipt</Button>}
                {canReverse && !r.reversed && !r.groupRepaymentId && !r.unitemised && <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => onReverse(r)}>{askOnly ? 'Ask to reverse' : 'Reverse'}</Button>}
              </span>
            ),
          },
        ]}
        empty={<p className="py-8 text-center text-sm text-slate-500">No repayments yet.</p>}
      />
    </Card>
  );
}

function LedgerTab({ rows, loading, hasAccount }) {
  if (!hasAccount) return <Card><p className="text-sm text-slate-500">The loan account is opened when the registration fee is paid or the loan is disbursed.</p></Card>;
  if (loading) return <Loading />;
  return (
    <Card bodyClassName="p-0">
      <Table
        dense
        rows={rows}
        columns={[
          { key: 'entered', label: 'Entered', render: (t) => dateTime(t.createdAt) },
          { key: 'txnDate', label: 'Value date', render: (t) => <span className={t.txnDate !== t.createdAt?.slice(0, 10) ? 'font-medium text-amber-700' : 'text-slate-500'} title={t.txnDate !== t.createdAt?.slice(0, 10) ? 'Dated differently from the day it was entered (backdated)' : undefined}>{date(t.txnDate)}</span> },
          { key: 'type', label: 'Type', render: (t) => humanize(t.type) },
          { key: 'narration', label: 'Details' },
          { key: 'reference', label: 'Ref.', render: (t) => <span className="font-mono text-xs">{t.reference}</span> },
          { key: 'dr', label: 'Debit', align: 'right', render: (t) => (t.direction === 'DEBIT' ? money(t.amount) : '') },
          { key: 'cr', label: 'Credit', align: 'right', render: (t) => (t.direction === 'CREDIT' ? money(t.amount) : '') },
          { key: 'bal', label: 'Balance', align: 'right', emphasis: true, render: (t) => <span className="font-medium">{money(t.balanceAfter)}</span> },
          { key: 'by', label: 'By', render: (t) => <span className="text-xs text-slate-500">{t.poster?.name ?? 'System'}</span> },
        ]}
      />
    </Card>
  );
}

function ChequesCard({ loan }) {
  const { can } = useAuth();
  const [clearing, setClearing] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [reissueFrom, setReissueFrom] = useState(null);
  const cheques = loan.cheques ?? [];
  // A cancelled cheque needs a replacement until another cheque names it as the one it replaces.
  const replaced = new Set(cheques.map((c) => c.replacesChequeId).filter(Boolean));
  const unreplaced = loan.disbursementMethod === 'CHEQUE' ? cheques.filter((c) => c.status === 'CANCELLED' && !replaced.has(c.id)) : [];
  const needsReplacement = unreplaced.length > 0;
  const live = cheques.filter((c) => c.status !== 'CANCELLED');
  const liveTotal = live.reduce((a, c) => a + c.amount, 0);
  return (
    <Card
      title={live.length > 1 ? `Disbursement cheques — ${live.length} cheques, ${money(liveTotal)}` : 'Disbursement cheques'}
      className="lg:col-span-2"
      bodyClassName="p-0"
    >
      {needsReplacement && (
        <p className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-sm text-rose-700">
          {unreplaced.length === 1 ? `Cheque ${unreplaced[0].chequeNumber} (${money(unreplaced[0].amount)}) was cancelled` : `${unreplaced.length} cheques were cancelled`} and no replacement has been issued — the customer has not been paid {money(unreplaced.reduce((a, c) => a + c.amount, 0))}.
        </p>
      )}
      <Table
        dense
        rows={cheques}
        columns={[
          { key: 'chequeNumber', label: 'Cheque no.', render: (c) => <span className="font-mono text-xs font-medium">{c.chequeNumber}</span> },
          { key: 'chequeDate', label: 'Date', render: (c) => date(c.chequeDate) },
          { key: 'payeeName', label: 'Payee' },
          { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (c) => money(c.amount) },
          { key: 'bank', label: 'Drawn on', render: (c) => <span className="text-xs">{c.bankAccount.bankName} · {c.bankAccount.accountNumber}</span> },
          { key: 'issuer', label: 'Issued by', render: (c) => c.issuer?.name },
          { key: 'status', label: 'Status', render: (c) => <ChequeBadge status={c.status} /> },
          {
            key: 'when',
            label: 'Cleared / cancelled',
            render: (c) => (c.status === 'ISSUED' ? '—' : <span className="text-xs text-slate-500">{date(c.clearedDate ?? c.cancelledDate)} · {c.statusUser?.name}{c.cancelReason ? ` — ${c.cancelReason}` : ''}</span>),
          },
          {
            key: 'a',
            label: '',
            align: 'right',
            render: (c) =>
              c.status === 'ISSUED' ? (
                <span className="inline-flex gap-1">
                  {can('cheques.clear') && <Button size="sm" variant="secondary" onClick={() => setClearing([c])}>Clear</Button>}
                  {can('cheques.cancel') && <Button size="sm" variant="ghost" onClick={() => setCancelling({ ...c, loan })}>Cancel</Button>}
                </span>
              ) : (
                unreplaced.includes(c) && can('loans.disburse') && <Button size="sm" onClick={() => setReissueFrom(c)}>Issue replacement</Button>
              ),
          },
        ]}
      />
      <ClearChequesModal cheques={clearing} onClose={() => setClearing(null)} />
      <CancelChequeModal cheque={cancelling} onClose={() => setCancelling(null)} />
      <ReissueChequeModal loan={loan} last={reissueFrom} onClose={() => setReissueFrom(null)} />
    </Card>
  );
}

function DetailsTab({ loan: l }) {
  const t = l.terms;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {l.cheques?.length > 0 && <ChequesCard loan={l} />}
      <Card title="Application">
        <DescList
          items={[
            ['Applied (booked)', date(l.applicationDate)],
            ['Captured by', l.creator?.name],
            ['Loan officer', l.officer?.name ?? 'Unassigned'],
            ['Purpose', l.purpose],
            ['Sector', SECTOR_LABELS[l.sector]],
            l.productVersion && ['Product version', `${l.product?.name ?? 'Product'} v${l.productVersion}`],
            ['Guarantor', l.guarantor ? `${l.guarantor.name} (${l.guarantor.phone})` : 'None'],
            ['Approved', l.approvedAt ? `${dateTime(l.approvedAt)} by ${l.approver?.name}` : null],
            l.approvalNotes && ['Approval notes', l.approvalNotes],
            l.rejectionReason && ['Rejection reason', l.rejectionReason],
            ['Disbursed', l.disbursementDate ? `${date(l.disbursementDate)} · ${humanize(l.disbursementMethod)}` : null],
            l.disbursementBankAccount && ['Paid from', bankLabel(l.disbursementBankAccount)],
            l.disbursementMethod !== 'CHEQUE' && l.disbursementReference && ['Disbursement ref.', l.disbursementReference],
            ['Net disbursed', money(l.netDisbursement)],
            l.writeOffReason && ['Written off', `${date(l.writtenOffDate)} — ${money(l.writeOffAmount)}: ${l.writeOffReason}`],
            l.closedDate && ['Closed', date(l.closedDate)],
          ]}
        />
      </Card>
      <Card title="Terms frozen at application">
        <DescList
          items={[
            ['Interest', `${rateText(l.ratePct, l.rateBasis, l.interestMethod)}${l.interestMethod === 'REDUCING_PRINCIPAL' ? ' (equal principal)' : ''}`],
            ['Total interest', money(l.totalInterest)],
            ['Grace period', l.graceDays ? `${graceText(l.graceDays, l.graceUnit)}${l.graceEndDate ? ` (to ${date(l.graceEndDate)})` : ''}` : 'None'],
            ['First payment due', date(l.firstRepaymentDate)],
            ['Last payment due', date(l.maturityDate)],
            ['Penalty', t.penalty.mode === 'NONE' ? 'None' : `${humanize(t.penalty.mode)} ${t.penalty.mode === 'FIXED_ONCE' ? money(t.penalty.amount) : `${t.penalty.ratePct}%`} after ${t.penalty.graceDays} grace days${t.penalty.capPct ? `, capped at ${t.penalty.capPct}%` : ''}`],
            ['Default threshold', `${t.defaultDpdThreshold} days past due`],
            ['Payment allocation', t.allocationOrder.map(humanize).join(' → ')],
          ]}
        />
        {t.charges.length > 0 && (
          <ul className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-sm">
            {t.charges.map((c) => (
              <li key={c.code} className="flex justify-between">
                <span>{c.name} <span className="text-xs text-slate-400">({humanize(c.timing)})</span></span>
                <span className="tabular-nums">{c.calcType === 'FIXED' ? money(c.amount) : `${c.ratePct}%`}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function DecisionModal({ open, approve, loan, onClose }) {
  const [notes, setNotes] = useState('');
  const act = useAction(() => api.post(`/loans/${loan.id}/${approve ? 'approve' : 'reject'}`, { notes: notes || undefined }), {
    success: approve ? 'Loan approved' : 'Loan rejected',
    invalidate: inv,
    onSuccess: onClose,
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={approve ? `Approve ${loan.loanNo}` : `Reject ${loan.loanNo}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={approve ? 'success' : 'danger'} loading={act.isPending} onClick={() => act.mutate()}>{approve ? 'Approve' : 'Reject'}</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">
        {fullName(loan.customer)} · {money(loan.principal)} over {loan.instalments} {loan.frequency.toLowerCase()} instalments ({money(loan.totalRepayable)} repayable).
      </p>
      <Field label={approve ? 'Notes (optional)' : 'Reason for rejection *'}><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}

/** Live first-payment date for the chosen disbursement date (grace period applied by the server). */
function FirstPaymentPreview({ loan, disbursementDate, firstRepaymentDate }) {
  const { data, isFetching, error } = useApi('loan-preview', `/loans/${loan.id}/preview-schedule`, { disbursementDate, firstRepaymentDate: firstRepaymentDate || undefined }, { enabled: !!disbursementDate, retry: false });
  return (
    <div className="rounded-lg border border-brand-100 bg-brand-50/60 px-3 py-2.5 text-sm sm:col-span-2" aria-live="polite">
      {error ? (
        <span className="text-rose-700">{error.message}</span>
      ) : !data ? (
        <span className="text-slate-500">{isFetching ? 'Calculating first payment…' : '—'}</span>
      ) : (
        <span className="text-brand-900">
          First payment <strong>{date(data.firstDueDate)}</strong> · {money(data.rows[0].totalDue)}
          <span className="block text-xs text-slate-600">
            {firstRepaymentDate ? 'Date set manually.' : loan.graceDays ? `After ${graceText(loan.graceDays, loan.graceUnit).toLowerCase()} grace (to ${date(data.graceEndDate)}).` : 'One repayment period after disbursement.'}{' '}
            Last payment {date(data.maturityDate)}.
          </span>
        </span>
      )}
    </div>
  );
}

function DisburseModal({ open, loan, onClose }) {
  const bankAccounts = useBankAccounts();
  const payee = fullName(loan.customer);
  const [f, setF] = useState({ disbursementDate: todayIso(), firstRepaymentDate: loan.requestedFirstRepaymentDate ?? '', method: 'CHEQUE', reference: '', bankAccountId: '', payeeName: payee });
  // One cheque usually; sometimes the payout is split over several (each with its own amount, date and account).
  const blankCheque = () => ({ number: '', date: '', amount: '', bankAccountId: '' });
  const [cheques, setCheques] = useState([blankCheque()]);
  const several = cheques.length > 1;
  const setCheque = (i, k) => (e) => setCheques(cheques.map((c, j) => (j === i ? { ...c, [k]: e.target.value } : c)));
  const chequeTotal = cheques.reduce((a, c) => a + Math.round(Number(c.amount || 0) * 100), 0);
  const toPay = loan.netDisbursement;
  const isCheque = f.method === 'CHEQUE';
  const needsBank = BANK_DISBURSEMENT_METHODS.includes(f.method);
  // Branch-restricted accounts are offered only to that branch's loans.
  const accounts = (bankAccounts.data ?? []).filter((a) => !a.branchId || a.branchId === loan.branchId);
  const act = useAction(
    () =>
      api.post(`/loans/${loan.id}/disburse`, {
        disbursementDate: f.disbursementDate,
        firstRepaymentDate: f.firstRepaymentDate || null,
        method: f.method,
        reference: isCheque ? null : f.reference || null,
        bankAccountId: needsBank && f.bankAccountId ? Number(f.bankAccountId) : null,
        cheques: isCheque
          ? cheques.map((c) => ({
              number: c.number.trim(),
              date: c.date || f.disbursementDate,
              payeeName: f.payeeName || payee,
              ...(several && { amount: c.amount, bankAccountId: c.bankAccountId ? Number(c.bankAccountId) : null }),
            }))
          : null,
      }),
    {
      success: isCheque ? (several ? `${cheques.length} cheques recorded — loan disbursed` : `Cheque ${cheques[0].number} recorded — loan disbursed`) : 'Loan disbursed — schedule generated',
      invalidate: inv,
      onSuccess: onClose,
    },
  );
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // Several cheques must add up to the payout (shown below; top-ups settle the old loan first, so the server has the final say).
  const unbalanced = isCheque && several && !loan.topUpOfLoanId && chequeTotal !== toPay;
  const missing = (needsBank && !f.bankAccountId) || (isCheque && cheques.some((c) => !c.number.trim() || (several && !c.amount))) || unbalanced;
  return (
    <Modal open={open} onClose={onClose} title={`Disburse ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={missing} onClick={() => act.mutate()}>Disburse {money(loan.netDisbursement)}</Button></>}>
      <p className="mb-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
        Pay the customer <strong>{money(loan.netDisbursement)}</strong> (principal {money(loan.principal)} less upfront fees {money(loan.upfrontCharges)} where deducted). Due dates are generated from the disbursement date and moved off weekends and holidays.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Disbursement date"><Input type="date" max={todayIso()} value={f.disbursementDate} onChange={set('disbursementDate')} /></Field>
        <Field label="Override first payment (optional)" hint="Leave blank to use the calculated date"><Input type="date" value={f.firstRepaymentDate} onChange={set('firstRepaymentDate')} /></Field>
        <FirstPaymentPreview loan={loan} disbursementDate={f.disbursementDate} firstRepaymentDate={f.firstRepaymentDate} />
        <Field label="Method">
          <Select value={f.method} onChange={set('method')} options={DISBURSEMENT_METHODS.map((m) => ({ value: m, label: m === 'SAVINGS' ? 'Credit collateral account' : humanize(m) }))} />
        </Field>
        {!isCheque && <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="MoMo / transfer ref." /></Field>}
        {needsBank && (
          <Field label="Paid from (company bank account) *" className="sm:col-span-2" hint={accounts.length === 0 ? 'No active bank accounts — an administrator must add one under Bank accounts.' : undefined}>
            <Select value={f.bankAccountId} onChange={set('bankAccountId')} placeholder="Select bank account" options={accounts.map((a) => ({ value: a.id, label: bankLabel(a) }))} />
          </Field>
        )}
        {isCheque && (
          <>
            <Field label="Payee name" className="sm:col-span-2"><Input value={f.payeeName} onChange={set('payeeName')} /></Field>
            <div className="space-y-2 sm:col-span-2">
              {cheques.map((c, i) =>
                several ? (
                  <div key={i} className="rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cheque {i + 1}</span>
                      <Button size="sm" variant="ghost" icon={X} aria-label={`Remove cheque ${i + 1}`} onClick={() => setCheques(cheques.filter((_, j) => j !== i))} />
                    </div>
                    <div className="grid items-start gap-2 sm:grid-cols-3">
                      <Field label="Number *"><Input aria-label={`Cheque ${i + 1} number *`} value={c.number} onChange={setCheque(i, 'number')} inputMode="numeric" /></Field>
                      <Field label="Date"><Input aria-label={`Cheque ${i + 1} date`} type="date" value={c.date} onChange={setCheque(i, 'date')} /></Field>
                      <Field label="Amount (GH₵) *"><Input aria-label={`Cheque ${i + 1} amount (GH₵) *`} inputMode="decimal" value={c.amount} onChange={setCheque(i, 'amount')} /></Field>
                      <Field label="Drawn on" className="sm:col-span-3">
                        <Select aria-label={`Cheque ${i + 1} drawn on`} value={c.bankAccountId} onChange={setCheque(i, 'bankAccountId')} placeholder="Same as Paid from" options={accounts.map((a) => ({ value: a.id, label: bankLabel(a) }))} />
                      </Field>
                    </div>
                  </div>
                ) : (
                  <div key={i} className="grid gap-3 sm:grid-cols-2">
                    <Field label="Cheque number *"><Input value={c.number} onChange={setCheque(i, 'number')} inputMode="numeric" autoFocus /></Field>
                    <Field label="Cheque date" hint="Defaults to the disbursement date"><Input type="date" value={c.date} onChange={setCheque(i, 'date')} /></Field>
                  </div>
                ),
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button size="sm" variant="secondary" onClick={() => setCheques([...cheques, blankCheque()])}>Add another cheque</Button>
                {several && (
                  <span className={`text-sm ${unbalanced ? 'text-rose-700' : 'text-emerald-700'}`}>
                    Cheques total {money(chequeTotal)} of {money(toPay)}
                    {unbalanced && ` — ${chequeTotal < toPay ? `${money(toPay - chequeTotal)} short` : `${money(chequeTotal - toPay)} too much`}`}
                  </span>
                )}
              </div>
              {several && <p className="text-xs text-slate-500">Each cheque is recorded in the cheque register on its own, and is cleared or cancelled on its own.</p>}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Post a repayment on a running loan (also used by the Loan repayment page). */
/** Instalment 1's due date: no repayment is taken on the form before it. */

export function RepayModal({ open, loan, onClose }) {
  const suggested = loan.arrearsAmount || null;
  const [f, setF] = useState({ amount: suggested ? moneyPlain(suggested) : '', paymentDate: todayIso(), method: 'CASH', reference: '', notes: '', holdExcess: false });
  const act = useAction(() => api.post(`/loans/${loan.id}/repayments`, f), {
    success: (r) => (r.overpayment ? `Repayment posted (receipt ${r.receiptNo}). ${money(r.overpayment.amount)} above the balance is held for the customer: ${r.overpayment.overpaymentNo} under Overpayments` : `Repayment posted. Receipt ${r.receiptNo} — kept under Receipts`),
    invalidate: [...inv, 'receipts'],
    onSuccess: () => {
      onClose();
      setF((x) => ({ ...x, amount: '', reference: '', notes: '' }));
    },
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={`Repayment — ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Post repayment</Button></>}>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center">
        {[
          ['Arrears', loan.arrearsAmount],
          ['Next instalment', null],
          ['Full settlement', loan.totalOutstanding],
        ].map(([label, v]) =>
          v != null ? (
            <button key={label} type="button" onClick={() => setF({ ...f, amount: moneyPlain(v) })} className="rounded-lg border border-slate-200 px-2 py-2 hover:border-brand-300 hover:bg-brand-50">
              <p className="text-xs text-slate-500">{label}</p>
              <p className="text-sm font-semibold tabular-nums">{money(v)}</p>
            </button>
          ) : (
            <div key={label} className="rounded-lg border border-dashed border-slate-200 px-2 py-2">
              <p className="text-xs text-slate-500">{label}</p>
              <p className="text-sm font-semibold">{date(loan.nextDueDate)}</p>
            </div>
          ),
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (GH₵) *"><Input inputMode="decimal" value={f.amount} onChange={set('amount')} autoFocus /></Field>
        <Field label="Payment date"><Input type="date" max={todayIso()} value={f.paymentDate} onChange={set('paymentDate')} /></Field>
        <Field label="Method"><Select value={f.method} onChange={set('method')} options={methods} /></Field>
        <Field label="Reference"><Input value={f.reference} onChange={set('reference')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={set('notes')} /></Field>
      </div>
      {Number(f.amount) * 100 > loan.totalOutstanding && ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE'].includes(f.method) && (
        <label className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.holdExcess} onChange={(e) => setF({ ...f, holdExcess: e.target.checked })} /><span>This is more than the {money(loan.totalOutstanding)} owed. The customer has paid it: settle the loan and hold the {money(Math.round(Number(f.amount) * 100) - loan.totalOutstanding)} extra for them (refunded or moved to collateral from Overpayments).</span></label>
      )}
      <p className="mt-3 text-xs text-slate-500">Allocated oldest instalment first{loan.terms?.allocationOrder ? `: ${loan.terms.allocationOrder.map(humanize).join(' → ')}` : ''}. Amounts above the current dues are applied to future instalments.</p>
    </Modal>
  );
}

function WriteOffModal({ open, loan, onClose }) {
  const [reason, setReason] = useState('');
  const ask = useSecondApprover();
  const act = useAction(() => api.post(`/loans/${loan.id}/write-off`, { reason }), { success: doneOrAsked('Loan written off'), invalidate: [...inv, 'approval-requests'], onSuccess: () => { setReason(''); onClose(); } });
  return (
    <Modal open={open} onClose={onClose} title={`Write off ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={act.isPending} onClick={() => act.mutate()}>{ask ? 'Ask to write off' : 'Write off'} {money(Math.max(0, loan.totalOutstanding - (loan.upfront?.collateralHeld ?? 0)))}</Button></>}>
      <p className="mb-3 text-sm text-slate-600">
        {loan.upfront?.collateralHeld > 0 && <>The {money(loan.upfront.collateralHeld)} of cash collateral held is applied to the loan first. </>}
        The remaining outstanding balance will be credited to the loan account as a write-off and the loan will be closed to further repayments. This cannot be undone.
      </p>
      {ask && <SecondNote />}
      <Field label="Reason *"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}

function ReversePriorModal({ loan, payment, onClose }) {
  const [reason, setReason] = useState('');
  const ask = useReversalAsked();
  const onlyAsks = useOnlyAsks();
  const act = useAction(() => api.post(`/loans/${loan.id}/prior-payments/${payment.priorId}/reverse`, { reason }), { success: doneOrAsked('Payment reversed'), invalidate: [...inv, 'approval-requests'], onSuccess: () => { setReason(''); onClose(); } });
  return (
    <Modal open={!!payment} onClose={onClose} title={onlyAsks ? 'Ask to reverse a previous-system payment' : 'Reverse a previous-system payment'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={act.isPending} onClick={() => act.mutate()}>{ask ? 'Ask to reverse' : 'Reverse payment'}</Button></>}>
      {payment && (
        <p className="mb-3 text-sm text-slate-600">
          {money(payment.amount)} paid on {date(payment.paymentDate)} in the previous system{payment.reference ? ` (receipt ${payment.reference})` : ''}. It comes off what was repaid before the import, the customer owes it again, and the schedule is recalculated as if it had never been paid.
        </p>
      )}
      {ask && <ReversalNote />}
      <Field label="Reason *"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Paid by another customer; wrongly posted to this loan in the old system" /></Field>
    </Modal>
  );
}

function ReverseModal({ repayment, onClose }) {
  const [reason, setReason] = useState('');
  const ask = useReversalAsked();
  const onlyAsks = useOnlyAsks();
  const extraSettled = ['REFUNDED', 'TO_SAVINGS'].includes(repayment?.overpayment?.status);
  const act = useAction(() => api.post(`/repayments/${repayment.id}/reverse`, { reason }), { success: doneOrAsked('Repayment reversed'), invalidate: [...inv, 'approval-requests'], onSuccess: () => { setReason(''); onClose(); } });
  return (
    <Modal open={!!repayment} onClose={onClose} title={repayment ? `${onlyAsks ? 'Ask to reverse' : 'Reverse'} ${repayment.receiptNo}` : ''} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={act.isPending} disabled={extraSettled} onClick={() => act.mutate()}>{ask ? 'Ask to reverse' : 'Reverse payment'}</Button></>}>
      {repayment && <p className="mb-3 text-sm text-slate-600">{money(repayment.amount)} received on {paidAt(repayment.paymentDate, repayment.createdAt)}. The schedule will be recalculated as if this payment had never been made.</p>}
      {repayment?.overpayment?.status === 'HELD' && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">The {money(repayment.overpayment.amount)} extra held for the customer with this payment (overpayment {repayment.overpayment.overpaymentNo}) is reversed with it.</p>}
      {['REFUNDED', 'TO_SAVINGS'].includes(repayment?.overpayment?.status) && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">The {money(repayment.overpayment.amount)} extra on this payment (overpayment {repayment.overpayment.overpaymentNo}) was already {repayment.overpayment.status === 'REFUNDED' ? 'refunded to the customer' : 'moved to their collateral'}, so this payment can't be reversed on its own.</p>}
      {ask && <ReversalNote />}
      <Field label="Reason *"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}
