import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Award, Check, FileDown, Receipt, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateDay, dateTime, money, todayIso } from '../../lib/format.js';
import { Button, Card, DescList, Field, Input, Loading, Modal, PageHeader, Select, Table, Textarea } from '../../components/ui.jsx';
import { FREQ, INSTRUCTION, InvestmentStatus, KIND, METHOD, PaymentStatus, payoutDetails } from './common.jsx';
import { PayModal } from './PayoutsPage.jsx';

const inv = ['investment', 'investments', 'investment-summary', 'investor', 'investment-payouts'];

export default function InvestmentDetailPage() {
  const { id } = useParams();
  const { can, user } = useAuth();
  const { data: i, isLoading } = useApi('investment', `/investments/${id}`);
  const [modal, setModal] = useState(null);
  const approve = useAction(() => api.post(`/investments/${id}/approve`), { success: (r) => `${r.investmentNo} approved: it is running`, invalidate: inv });
  if (isLoading || !i) return <Loading />;
  const today = todayIso();
  const mine = i.capturedBy === user.id;
  const ecr = i.earlyCloseRequest;
  const ic = i.instructionChange;
  const changing = ic?.status === 'PENDING';
  return (
    <>
      <PageHeader
        back={<Link to="/investments" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Investments</Link>}
        title={<span className="flex items-center gap-3">{i.investmentNo} <InvestmentStatus inv={i} /></span>}
        subtitle={<><Link to={`/investments/investors/${i.investor.id}`} className="text-brand-700">{i.investor.name}</Link> · {i.product?.name} · {i.branch?.name}</>}
        actions={
          <div className="flex flex-wrap gap-2">
            {i.status === 'PENDING' && can('investments.approve') && !mine && <><Button icon={Check} loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button><Button variant="secondary" icon={X} onClick={() => setModal('reject')}>Reject</Button></>}
            {i.status === 'ACTIVE' && !ecr && !changing && today < i.maturityDate && can('investments.capture') && <Button variant="secondary" onClick={() => setModal('instruction')}>Change at maturity</Button>}
            {i.status === 'ACTIVE' && !ecr && !changing && can('investments.capture') && <Button variant="secondary" onClick={() => setModal('early')}>Close early</Button>}
            {!['PENDING', 'REJECTED'].includes(i.status) && <Button variant="secondary" icon={Award} onClick={() => api.file(`/investments/${i.id}/certificate`)}>Certificate</Button>}
            {i.receiptNo && <Button variant="secondary" icon={Receipt} onClick={() => api.file(`/investments/${i.id}/receipt`)}>Receipt</Button>}
          </div>
        }
      />
      {i.status === 'PENDING' && (
        <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          Captured by {i.capturer?.name} on {dateTime(i.createdAt)}.{i.standardRatePct != null && <> <b>Agreed rate {Number(i.ratePct)}% a year instead of the standard {Number(i.standardRatePct)}%</b>: <i>{i.rateReason}</i>.</>} {mine ? 'Someone else must approve it.' : can('investments.approve') ? 'Check the money was received, then approve it; the certificate prints after approval.' : 'Waiting for a branch manager or administrator to approve it.'}
        </p>
      )}
      {i.status === 'REJECTED' && <p className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-900 ring-1 ring-rose-200">Rejected: {i.rejectedReason}. The money was handed back.</p>}
      {ecr && i.status === 'ACTIVE' && (
        <div className="mb-4 flex flex-col gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <p>Early closing asked by {ecr.requestedByName} on {dateTime(ecr.requestedAt)}: <i>{ecr.reason}</i>. At {ecr.quote.earlyRatePct}% a year the investor receives <b>{money(ecr.quote.totalToInvestor)}</b>{ecr.quote.interest < 0 ? `, after ${money(-ecr.quote.interest)} of interest already credited is taken back` : ''}.</p>
          {can('investments.approve') && <span className="flex shrink-0 gap-2"><Button size="sm" onClick={() => setModal('decide')}>Decide</Button></span>}
        </div>
      )}
      {changing && i.status === 'ACTIVE' && (
        <div className="mb-4 flex flex-col gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <p>Change at maturity asked by {ic.requestedByName} on {dateTime(ic.requestedAt)}: from <b>{INSTRUCTION[ic.from].toLowerCase()}</b> to <b>{INSTRUCTION[ic.to].toLowerCase()}</b> (<i>{ic.reason}</i>). It must be approved before {date(i.maturityDate)}.</p>
          {can('investments.approve') && <span className="flex shrink-0 gap-2"><Button size="sm" onClick={() => setModal('decideInstruction')}>Decide</Button></span>}
        </div>
      )}
      {ic && !changing && <p className="mb-4 text-sm text-slate-600">{ic.status === 'APPROVED' ? `At maturity changed from “${INSTRUCTION[ic.from].toLowerCase()}” on ${dateTime(ic.decidedAt)}: asked by ${ic.requestedByName}, approved by ${ic.decidedByName}.` : ic.status === 'DECLINED' ? `A change to “${INSTRUCTION[ic.to].toLowerCase()}” was declined by ${ic.decidedByName} on ${dateTime(ic.decidedAt)}.` : `A change to “${INSTRUCTION[ic.to].toLowerCase()}” was not approved before maturity and lapsed.`}</p>}
      {i.rolledInto && <p className="mb-4 text-sm text-slate-600">Rolled over into <Link to={`/investments/${i.rolledInto.id}`} className="font-mono text-brand-700">{i.rolledInto.investmentNo}</Link>.</p>}
      {i.rolloverOf && <p className="mb-4 text-sm text-slate-600">Rolled over from <Link to={`/investments/${i.rolloverOf.id}`} className="font-mono text-brand-700">{i.rolloverOf.investmentNo}</Link>.</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="The investment" className="lg:col-span-2">
          <DescList cols={3} items={[
            ['Amount', money(i.amount)],
            ['Rate', i.standardRatePct != null ? `${Number(i.ratePct)}% a year (agreed; standard ${Number(i.standardRatePct)}%)` : `${Number(i.ratePct)}% a year`],
            ['Term', `${i.termMonths} months`],
            ['Start', date(i.startDate)],
            ['Matures', date(i.maturityDate)],
            ['Interest paid', FREQ[i.payoutFrequency]],
            ['Expected interest', money(i.expectedInterest)],
            ['Earned to date', money(i.earnedToDate)],
            ['Withholding tax', Number(i.whtPct) ? `${Number(i.whtPct)}%` : 'Exempt'],
            ['At maturity', INSTRUCTION[i.maturityInstruction]],
            ['Early-closing rate', `${Math.min(Number(i.earlyRatePct), Number(i.ratePct))}% a year`],
            ['Money received', `${METHOD[i.fundedBy]}${i.reference ? ` · ${i.reference}` : ''}`],
            i.closedDate && ['Closed', `${date(i.closedDate)} (${{ MATURITY: 'matured', EARLY: 'early', ROLLOVER: 'rolled over', REJECTED: 'rejected' }[i.closeType] ?? ''})`],
          ]} />
          {i.rateReason && <p className="mt-3 text-sm text-slate-600">Rate agreed with the investor: {i.rateReason}</p>}
          {i.notes && <p className="mt-3 text-sm text-slate-600">{i.notes}</p>}
        </Card>
        <Card title="Paid so far">
          <DescList cols={2} items={[['Interest (gross)', money(i.paid.interest)], ['Tax withheld', money(i.paid.wht)], ['Paid to investor', money(i.paid.net)], ['Paid by', METHOD[i.investor.payoutMethod]]]} />
          {payoutDetails(i.investor) && <p className="mt-3 text-xs text-slate-500">{payoutDetails(i.investor)}</p>}
          <p className="mt-3 text-xs text-slate-500">Captured by {i.capturer?.name ?? 'the system'}{i.approver ? `, approved by ${i.approver.name}` : ''}.</p>
        </Card>
      </div>
      <Card className="mt-4" title="Payments" bodyClassName="p-0">
        <Table
          rows={i.payments}
          numbered={false}
          columns={[
            { key: 'seq', label: '#', render: (p) => p.seq },
            { key: 'due', label: 'Due', render: (p) => dateDay(p.dueDate) },
            { key: 'kind', label: 'Payment', render: (p) => `${KIND[p.kind]}${p.days ? ` · ${p.days} days` : ''}` },
            { key: 'int', label: 'Interest', align: 'right', render: (p) => money(p.interest) },
            { key: 'wht', label: 'Tax', align: 'right', render: (p) => money(p.wht) },
            { key: 'prin', label: 'Principal', align: 'right', render: (p) => (p.principal ? money(p.principal) : '—') },
            { key: 'net', label: 'To investor', align: 'right', emphasis: true, render: (p) => money(p.net) },
            { key: 's', label: 'Status', render: (p) => <span className="flex items-center gap-2"><PaymentStatus p={p} today={today} />{p.status === 'PAID' && <span className="text-xs text-slate-500">{date(p.paidDate)}</span>}</span> },
            {
              key: 'a', label: '', align: 'right',
              render: (p) => (p.status === 'DUE' && can('investments.pay')
                ? <Button size="sm" onClick={() => setModal({ pay: p })}>Pay</Button>
                : p.status === 'PAID' ? <Button size="sm" variant="ghost" icon={FileDown} onClick={() => api.file(`/investments/payments/${p.id}/advice`)}>{p.adviceNo}</Button> : null),
            },
          ]}
          empty={<p className="py-8 text-center text-sm text-slate-500">The payments are set out once the investment is approved.</p>}
        />
      </Card>
      {modal === 'reject' && <RejectModal i={i} onClose={() => setModal(null)} />}
      {modal === 'early' && <EarlyModal i={i} onClose={() => setModal(null)} />}
      {modal === 'decide' && <DecideModal i={i} onClose={() => setModal(null)} />}
      {modal === 'instruction' && <InstructionModal i={i} onClose={() => setModal(null)} />}
      {modal === 'decideInstruction' && <DecideInstructionModal i={i} onClose={() => setModal(null)} />}
      {modal?.pay && <PayModal payment={modal.pay} investor={i.investor} investmentNo={i.investmentNo} onClose={() => setModal(null)} />}
    </>
  );
}

function RejectModal({ i, onClose }) {
  const [reason, setReason] = useState('');
  const act = useAction(() => api.post(`/investments/${i.id}/reject`, { reason }), { success: `${i.investmentNo} rejected`, invalidate: inv, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Reject ${i.investmentNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={act.isPending} disabled={reason.trim().length < 5} onClick={() => act.mutate()}>Reject and return {money(i.amount)}</Button></>}>
      <p className="mb-3 text-sm text-slate-600">The {money(i.amount)} received ({METHOD[i.fundedBy].toLowerCase()}, receipt {i.receiptNo}) is handed back to the investor the same way.</p>
      <Field label="Reason *"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}

function QuoteTable({ q }) {
  return (
    <dl className="mb-3 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
      <div className="flex justify-between px-3 py-2"><dt>Held {q.days} days: interest at {q.earlyRatePct}% a year (instead of {q.fullRatePct}%)</dt><dd className="tabular-nums">{money(q.earned)}</dd></div>
      <div className="flex justify-between px-3 py-2"><dt>Less interest already credited</dt><dd className="tabular-nums">−{money(q.credited)}</dd></div>
      <div className="flex justify-between px-3 py-2"><dt>Interest adjustment</dt><dd className={`tabular-nums ${q.interest < 0 ? 'text-rose-700' : ''}`}>{money(q.interest)}</dd></div>
      <div className="flex justify-between px-3 py-2"><dt>Withholding tax on it</dt><dd className="tabular-nums">{money(-q.wht)}</dd></div>
      <div className="flex justify-between px-3 py-2"><dt>Principal returned</dt><dd className="tabular-nums">{money(q.principal)}</dd></div>
      {q.unpaidDue > 0 && <div className="flex justify-between px-3 py-2"><dt>Plus interest due and not yet paid</dt><dd className="tabular-nums">{money(q.unpaidDue)}</dd></div>}
      <div className="flex justify-between bg-slate-50 px-3 py-2 font-semibold"><dt>The investor receives</dt><dd className="tabular-nums">{money(q.totalToInvestor)}</dd></div>
    </dl>
  );
}

function EarlyModal({ i, onClose }) {
  const { can } = useAuth();
  const [f, setF] = useState({ date: todayIso(), reason: '' });
  const quote = useApi('investment-early-quote', `/investments/${i.id}/early-quote`, { date: f.date });
  const act = useAction(() => api.post(`/investments/${i.id}/early-close`, f), { success: 'Early closing sent for approval', invalidate: inv, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Close ${i.investmentNo} early`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={f.reason.trim().length < 5 || !quote.data} onClick={() => act.mutate()}>Ask for approval</Button></>}>
      {quote.data ? <QuoteTable q={quote.data} /> : quote.error ? <p className="mb-3 text-sm text-rose-700">{quote.error.message}</p> : <Loading />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Closing date" hint={can('transactions.backdate') ? undefined : 'Up to 3 days back'}><Input type="date" min={i.startDate} max={todayIso()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Reason *" className="sm:col-span-2"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Why the investor is closing early" /></Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">A branch manager or administrator (not you) approves it; the payout then waits on the payouts list.</p>
    </Modal>
  );
}

function DecideModal({ i, onClose }) {
  const { user } = useAuth();
  const r = i.earlyCloseRequest;
  const [notes, setNotes] = useState('');
  const decide = (approve) => api.post(`/investments/${i.id}/early-close/decide`, { approve, notes: notes || null });
  const yes = useAction(() => decide(true), { success: 'Early closing approved: the payout is on the payouts list', invalidate: inv, onSuccess: onClose });
  const no = useAction(() => decide(false), { success: 'Early closing declined: the investment runs on', invalidate: inv, onSuccess: onClose });
  const own = r.requestedBy === user.id;
  return (
    <Modal open onClose={onClose} title={`Early closing — ${i.investmentNo}`} footer={<><Button variant="secondary" loading={no.isPending} onClick={() => no.mutate()}>Decline</Button><Button loading={yes.isPending} disabled={own} onClick={() => yes.mutate()}>Approve</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Asked by {r.requestedByName}: <i>{r.reason}</i>. Closing date {date(r.date)}. The figures are worked out again on approval.</p>
      <QuoteTable q={r.quote} />
      {own && <p className="mb-3 text-sm text-amber-700">You asked for this closing, so someone else must approve it (you can still decline it).</p>}
      <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}

function InstructionModal({ i, onClose }) {
  const [f, setF] = useState({ instruction: Object.keys(INSTRUCTION).find((k) => k !== i.maturityInstruction), reason: '' });
  const act = useAction(() => api.post(`/investments/${i.id}/instruction`, f), { success: 'Change sent for approval', invalidate: inv, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Change what happens at maturity — ${i.investmentNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={f.reason.trim().length < 5} onClick={() => act.mutate()}>Ask for approval</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Now: <b>{INSTRUCTION[i.maturityInstruction]}</b>. It matures on {date(i.maturityDate)}; the change must be approved before then, by a branch manager or administrator other than you. The investor gets a text when it is approved.</p>
      <div className="grid gap-3">
        <Field label="At maturity *"><Select value={f.instruction} onChange={(e) => setF({ ...f, instruction: e.target.value })} options={Object.entries(INSTRUCTION).filter(([k]) => k !== i.maturityInstruction).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Reason *" hint="e.g. how the investor asked: phone call, letter, visit"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function DecideInstructionModal({ i, onClose }) {
  const { user } = useAuth();
  const c = i.instructionChange;
  const [notes, setNotes] = useState('');
  const decide = (approve) => api.post(`/investments/${i.id}/instruction/decide`, { approve, notes: notes || null });
  const yes = useAction(() => decide(true), { success: 'Change approved: the investor has been told', invalidate: inv, onSuccess: onClose });
  const no = useAction(() => decide(false), { success: 'Change declined: the instruction stays as it was', invalidate: inv, onSuccess: onClose });
  const own = c.requestedBy === user.id;
  return (
    <Modal open onClose={onClose} title={`Change at maturity — ${i.investmentNo}`} footer={<><Button variant="secondary" loading={no.isPending} onClick={() => no.mutate()}>Decline</Button><Button loading={yes.isPending} disabled={own} onClick={() => yes.mutate()}>Approve</Button></>}>
      <dl className="mb-3 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
        <div className="flex justify-between gap-4 px-3 py-2"><dt className="text-slate-600">Now</dt><dd>{INSTRUCTION[c.from]}</dd></div>
        <div className="flex justify-between gap-4 px-3 py-2"><dt className="text-slate-600">Change to</dt><dd className="font-semibold">{INSTRUCTION[c.to]}</dd></div>
        <div className="flex justify-between gap-4 px-3 py-2"><dt className="text-slate-600">Matures</dt><dd>{date(i.maturityDate)}</dd></div>
        <div className="flex justify-between gap-4 px-3 py-2"><dt className="text-slate-600">Asked by</dt><dd>{c.requestedByName}: <i>{c.reason}</i></dd></div>
      </dl>
      {own && <p className="mb-3 text-sm text-amber-700">You asked for this change, so someone else must approve it (you can still decline it).</p>}
      <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}
