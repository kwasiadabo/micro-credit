import { useState } from 'react';
import { AlertTriangle, BadgeCheck, Banknote, ClipboardCheck, Flag, Lock, Plus, RotateCcw, ScanSearch, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BUREAU_LABELS, BUREAU_RESULTS, BUREAUS, COLLATERAL_TYPES, CONSENT_KINDS, CONSENT_LABELS, CONSENT_METHODS, REQUIRED_CONSENTS, UPFRONT_PAYMENT_METHODS, KYC_STAGE_LABELS, ghanaCardProblem, needsEdd } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime, humanize, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Modal, Select, StatusBadge, Textarea } from '../../components/ui.jsx';
import { ReversalNote, doneOrAsked, mayReverse, useOnlyAsks, useReversalAsked } from '../loans/Requests.jsx';

export const STAGE_TONE = { INCOMPLETE: 'slate', PENDING: 'amber', ENHANCED_REVIEW: 'violet', RESTRICTED: 'red', VERIFIED: 'green' };
const AML_TONE = { CLEAR: 'green', NOT_CHECKED: 'slate', POSSIBLE_MATCH: 'amber', CONFIRMED_MATCH: 'red' };
const RESULT_TONE = { CLEAR: 'green', NO_RECORD: 'slate', MINOR_ISSUES: 'amber', ADVERSE: 'red' };
const METHOD_LABEL = { NIA_VERIFIER: 'NIA card verifier', NIA_ONLINE: 'NIA online check', IN_PERSON: 'Card seen in person' };
const opts = (list, label = humanize) => list.map((v) => ({ value: v, label: label(v) }));

/** Ghana Card verification, sanctions / PEP screening, risk rating, and reporting a suspicion. */
export function IdentityCard({ customer: c }) {
  const { can } = useAuth();
  const [modal, setModal] = useState(null);
  const screen = useAction(() => api.post(`/compliance/customers/${c.id}/screen`), { success: (r) => (r.amlStatus === 'CLEAR' ? 'No match on the sanctions and PEP lists' : 'Possible match: compliance will review it'), invalidate: ['customer'] });
  const v = c.idVerification;
  const cardProblem = c.idType === 'GHANA_CARD' && c.idNumber ? ghanaCardProblem(c.idNumber) : null;
  return (
    <Card title="Identity & screening">
      <dl className="space-y-3 text-sm">
        {c.kycStage && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-600">KYC stage</dt>
            <dd><Badge tone={STAGE_TONE[c.kycStage]}>{KYC_STAGE_LABELS[c.kycStage]}</Badge></dd>
          </div>
        )}
        <div className="flex items-start justify-between gap-3">
          <dt className="text-slate-600">{humanize(c.idType)}</dt>
          <dd className="text-right">
            {c.idVerifiedAt ? <Badge tone="green"><BadgeCheck className="mr-1 size-3" />Verified</Badge> : v?.result === 'MISMATCH' ? <Badge tone="red">Did not match</Badge> : <Badge tone="amber">Not verified</Badge>}
            {v && <span className="mt-0.5 block text-xs text-slate-500">{METHOD_LABEL[v.method] ?? humanize(v.method)} · {v.by} · {date(v.at)}</span>}
            {cardProblem && <span className="mt-0.5 block text-xs text-rose-600">{cardProblem}</span>}
          </dd>
        </div>
        <div className="flex items-start justify-between gap-3">
          <dt className="text-slate-600">Sanctions / PEP lists</dt>
          <dd className="text-right"><Badge tone={AML_TONE[c.amlStatus]}>{humanize(c.amlStatus)}</Badge>{c.amlCheckedAt && <span className="mt-0.5 block text-xs text-slate-500">Checked {dateTime(c.amlCheckedAt)}</span>}</dd>
        </div>
        <div className="flex items-start justify-between gap-3">
          <dt className="text-slate-600">ID expiry</dt>
          <dd className="text-right">{c.idExpiryDate ? <span className={c.idExpiryDate < todayIso() ? 'font-medium text-rose-700' : ''}>{date(c.idExpiryDate)}{c.idExpiryDate < todayIso() && ' · expired'}</span> : <span className="text-slate-400">Not recorded</span>}</dd>
        </div>
        <div className="flex items-start justify-between gap-3">
          <dt className="text-slate-600">Next KYC review</dt>
          <dd className="text-right">
            {c.kycReviewDue ? <span className={c.kycReviewDue < todayIso() ? 'font-medium text-rose-700' : ''}>{date(c.kycReviewDue)}{c.kycReviewDue < todayIso() && ' · overdue'}</span> : <span className="text-slate-400">{c.kycStatus === 'VERIFIED' ? 'Not set: review now' : 'Once KYC is verified'}</span>}
            {c.kycReviewedAt && <span className="mt-0.5 block text-xs text-slate-500">Last reviewed {date(c.kycReviewedAt)}</span>}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-600">Risk rating</dt>
          <dd className="flex gap-1"><Badge tone={c.riskRating === 'HIGH' ? 'red' : c.riskRating === 'MEDIUM' ? 'amber' : 'slate'}>{humanize(c.riskRating)}</Badge>{c.isPep && <Badge tone="violet">PEP</Badge>}</dd>
        </div>
        {(needsEdd(c) || c.eddApprovedAt) && (
          <div className="flex items-start justify-between gap-3">
            <dt className="text-slate-600">Enhanced due diligence</dt>
            <dd className="text-right">
              {c.eddApprovedAt ? <Badge tone="green">Approved</Badge> : <Badge tone="violet">Needed</Badge>}
              {c.eddApprovedAt && <span className="mt-0.5 block text-xs text-slate-500">{c.eddApprover?.name} · {date(c.eddApprovedAt)}</span>}
              {c.sourceOfWealth && <span className="mt-0.5 block text-xs text-slate-500">Wealth: {c.sourceOfWealth}</span>}
            </dd>
          </div>
        )}
        {c.relatedParty && (
          <div className="flex items-start justify-between gap-3">
            <dt className="text-slate-600">Related party</dt>
            <dd className="text-right"><Badge tone="violet">{humanize(c.relatedParty)}</Badge>{c.relatedTo && <span className="mt-0.5 block text-xs text-slate-500">{c.relatedTo}</span>}<span className="mt-0.5 block text-xs text-slate-500">Loans approved by head office</span></dd>
          </div>
        )}
      </dl>
      {c.kycStage === 'ENHANCED_REVIEW' && <p className="mt-3 flex gap-2 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-900 ring-1 ring-violet-200"><ShieldAlert className="size-4 shrink-0" />{c.isPep ? 'A politically exposed person' : 'A high-risk customer'}: record the source of wealth; a compliance manager approves the enhanced due diligence before loans go ahead.</p>}
      {c.amlStatus === 'POSSIBLE_MATCH' && <p className="mt-3 flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200"><ShieldAlert className="size-4 shrink-0" />The name is similar to one on a sanctions or PEP list. No loan can be given until compliance reviews it.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {can('customers.verify') && c.idNumber && <Button size="sm" variant="secondary" icon={BadgeCheck} onClick={() => setModal('verify')}>Verify ID</Button>}
        {can('customers.verify') && c.kycStatus !== 'PENDING' && <Button size="sm" variant="secondary" icon={ClipboardCheck} onClick={() => setModal('review')}>Review KYC</Button>}
        {can('compliance.manage') && needsEdd(c) && c.kycStatus === 'VERIFIED' && <Button size="sm" variant="secondary" icon={ShieldAlert} onClick={() => setModal('edd')}>{c.eddApprovedAt ? 'Renew EDD' : 'Approve EDD'}</Button>}
        {can('customers.manage') && <Button size="sm" variant="secondary" icon={ScanSearch} loading={screen.isPending} onClick={() => screen.mutate()}>Screen now</Button>}
        {can('aml.raise') && <Button size="sm" variant="ghost" icon={Flag} onClick={() => setModal('str')}>Report suspicion</Button>}
      </div>
      <VerifyIdModal open={modal === 'verify'} customer={c} onClose={() => setModal(null)} />
      <SuspicionModal open={modal === 'str'} customer={c} onClose={() => setModal(null)} />
      {modal === 'review' && <KycReviewModal customer={c} onClose={() => setModal(null)} />}
      {modal === 'edd' && <EddModal customer={c} onClose={() => setModal(null)} />}
    </Card>
  );
}

/** Enhanced due diligence: source of wealth and funds, what was checked; approved by a compliance manager. */
function EddModal({ customer: c, onClose }) {
  const [f, setF] = useState({ sourceOfWealth: c.sourceOfWealth ?? '', sourceOfFunds: c.sourceOfFunds ?? '', notes: '' });
  const act = useAction(() => api.post(`/compliance/customers/${c.id}/edd`, { ...f, sourceOfFunds: f.sourceOfFunds || null }), { success: 'Enhanced due diligence approved', invalidate: ['customer', 'kyc-due'], onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={`Enhanced due diligence: ${c.firstName} ${c.lastName}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!f.sourceOfWealth.trim() || f.notes.trim().length < 10} onClick={() => act.mutate()}>Approve</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{c.isPep ? 'This customer is a politically exposed person.' : 'This customer is rated high risk.'} Before approving, establish where their wealth and the money to repay come from, and check it against what you can see (documents, the business, assets). You approve the relationship as a senior officer; the person who registered the customer can&apos;t.</p>
      <div className="grid gap-3">
        <Field label="Source of wealth *" hint="How the customer came by what they own: e.g. inherited farmland, 20 years of trading, a salary and property"><Textarea rows={2} value={f.sourceOfWealth} onChange={set('sourceOfWealth')} /></Field>
        <Field label="Source of funds" hint="Where the money to repay this relationship comes from"><Input value={f.sourceOfFunds} onChange={set('sourceOfFunds')} /></Field>
        <Field label="What was checked *"><Textarea rows={3} value={f.notes} onChange={set('notes')} placeholder="e.g. Visited the farm; saw the land title and 12 months of bank statements" /></Field>
      </div>
    </Modal>
  );
}

const REVIEW_OUTCOMES = [
  { value: 'CONFIRMED', label: 'Confirmed: nothing has changed' },
  { value: 'UPDATED', label: 'Updated: details or risk changed' },
  { value: 'REJECTED', label: 'Rejected: KYC no longer acceptable' },
];

/** Periodic KYC review: look at the customer again, confirm or change the risk rating; the next review follows. */
function KycReviewModal({ customer: c, onClose }) {
  const [f, setF] = useState({ outcome: 'CONFIRMED', riskRating: c.riskRating, idExpiryDate: c.idExpiryDate ?? '', notes: '' });
  const past = useApi('kyc-reviews', `/compliance/customers/${c.id}/kyc-reviews`);
  const act = useAction(() => api.post(`/compliance/customers/${c.id}/kyc-review`, { ...f, idExpiryDate: f.idExpiryDate || null }), {
    success: (r) => (r.nextReviewDate ? `Review recorded. Next review ${date(r.nextReviewDate)}` : 'Review recorded: KYC rejected'),
    invalidate: ['customer', 'kyc-reviews', 'kyc-due'],
    onSuccess: onClose,
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={`Review KYC: ${c.firstName} ${c.lastName}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={f.notes.trim().length < 5} onClick={() => act.mutate()}>Record review</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Check the customer&apos;s ID (and its expiry), address, business and source of funds are still right, and whether the risk rating still fits. Edit the customer first for changed details. The next review is set from today by the risk rating.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Outcome" className="sm:col-span-2"><Select value={f.outcome} onChange={set('outcome')} options={REVIEW_OUTCOMES} /></Field>
        <Field label="Risk rating"><Select value={f.riskRating} onChange={set('riskRating')} options={['LOW', 'MEDIUM', 'HIGH'].map((v) => ({ value: v, label: humanize(v) }))} /></Field>
        <Field label="ID expiry date"><Input type="date" value={f.idExpiryDate} onChange={set('idExpiryDate')} /></Field>
        <Field label="What was checked *" className="sm:col-span-2"><Textarea rows={3} value={f.notes} onChange={set('notes')} placeholder="e.g. Visited the shop; Ghana Card seen, valid to 2031; income unchanged" /></Field>
      </div>
      {past.data?.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Past reviews</p>
          <ul className="space-y-1.5 text-xs text-slate-600">
            {past.data.map((r) => <li key={r.id}><b>{date(r.createdAt)}</b> · {humanize(r.outcome)} · {humanize(r.riskRating)} risk · {r.reviewer?.name}: {r.notes}</li>)}
          </ul>
        </div>
      )}
    </Modal>
  );
}

function VerifyIdModal({ open, customer: c, onClose }) {
  const [f, setF] = useState({ method: 'NIA_VERIFIER', result: 'MATCH', reference: '', nameOnId: '', notes: '' });
  const act = useAction(() => api.post(`/compliance/customers/${c.id}/verify-id`, { ...f, reference: f.reference || null, nameOnId: f.nameOnId || null, notes: f.notes || null }), { success: 'Verification recorded', invalidate: ['customer'], onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={`Verify ${humanize(c.idType)} ${c.idNumber ?? ''}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Record</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Check the card against the customer in person and with the National Identification Authority (NIA). The person who registered the customer can&apos;t verify them.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="How it was checked"><Select value={f.method} onChange={set('method')} options={[{ value: 'NIA_VERIFIER', label: 'NIA card verifier / biometric' }, { value: 'NIA_ONLINE', label: 'NIA online check' }, { value: 'IN_PERSON', label: 'Card seen in person only' }]} /></Field>
        <Field label="Result"><Select value={f.result} onChange={set('result')} options={[{ value: 'MATCH', label: 'Matches the customer' }, { value: 'MISMATCH', label: 'Does not match' }]} /></Field>
        <Field label="NIA reference"><Input value={f.reference} onChange={set('reference')} /></Field>
        <Field label="Name on the card"><Input value={f.nameOnId} onChange={set('nameOnId')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
      {f.result === 'MISMATCH' && <p className="mt-2 text-xs text-rose-600">KYC will be marked rejected and the customer rated high risk.</p>}
    </Modal>
  );
}

function SuspicionModal({ open, customer: c, onClose }) {
  const [f, setF] = useState({ grounds: '', amount: '' });
  const act = useAction(() => api.post('/compliance/suspicious', { customerId: c.id, grounds: f.grounds, amount: f.amount || null }), { success: (r) => `Report ${r.reportNo} sent to compliance`, onSuccess: () => { setF({ grounds: '', amount: '' }); onClose(); } });
  return (
    <Modal open={open} onClose={onClose} title="Report a suspicion" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={f.grounds.trim().length < 20} onClick={() => act.mutate()}>Send to compliance</Button></>}>
      <p className="mb-3 flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200"><AlertTriangle className="size-4 shrink-0" />Do not tell the customer. Warning a customer that they are being reported (tipping off) is an offence under the Anti-Money Laundering Act.</p>
      <Field label="What made you suspicious? *" hint="At least 20 characters: what happened, when, amounts"><Textarea rows={4} value={f.grounds} onChange={(e) => setF({ ...f, grounds: e.target.value })} /></Field>
      <Field label="Amount involved (GH₵)" className="mt-3"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
    </Modal>
  );
}

/** Credit bureau checks, newest first, and recording a new one. */
export function CreditChecksCard({ customer: c }) {
  const { can } = useAuth();
  const { data } = useApi('credit-checks', `/compliance/customers/${c.id}/credit-checks`);
  const [open, setOpen] = useState(false);
  return (
    <Card title="Credit bureau" actions={can('creditcheck.record') && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setOpen(true)}>Record check</Button>}>
      {!data?.length ? <p className="text-sm text-slate-500">No credit bureau check yet.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {data.slice(0, 5).map((k) => (
            <li key={k.id} className="py-2">
              <div className="flex items-center justify-between gap-2"><span className="font-medium">{BUREAU_LABELS[k.bureau]}</span><Badge tone={RESULT_TONE[k.result]}>{humanize(k.result)}</Badge></div>
              <p className="text-xs text-slate-500">{date(k.checkedDate)}{k.bureauScore != null ? ` · score ${k.bureauScore}` : ''}{k.activeLoans != null ? ` · ${k.activeLoans} other loan(s)` : ''}{k.monthlyRepayments ? ` · ${money(k.monthlyRepayments)}/month` : ''}{k.loan ? ` · for ${k.loan.loanNo}` : ''}</p>
            </li>
          ))}
        </ul>
      )}
      <CreditCheckModal open={open} customer={c} onClose={() => setOpen(false)} />
    </Card>
  );
}

function CreditCheckModal({ open, customer: c, onClose }) {
  const blank = { bureau: 'XDS', checkedDate: todayIso(), reference: '', consentGiven: false, result: 'CLEAR', bureauScore: '', activeLoans: '', outstandingBalance: '', monthlyRepayments: '', worstStatus: '', notes: '', loanId: '' };
  const [f, setF] = useState(blank);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const pending = (c.loans ?? []).filter((l) => ['PENDING', 'APPROVED'].includes(l.status));
  const nul = (v) => (v === '' ? null : v);
  const act = useAction(() => api.post(`/compliance/customers/${c.id}/credit-checks`, { ...f, reference: nul(f.reference), bureauScore: nul(f.bureauScore), activeLoans: nul(f.activeLoans), outstandingBalance: nul(f.outstandingBalance), monthlyRepayments: nul(f.monthlyRepayments), worstStatus: nul(f.worstStatus), notes: nul(f.notes), loanId: nul(f.loanId) }), {
    success: 'Credit check recorded',
    invalidate: ['credit-checks', 'loan', 'customer'],
    onSuccess: () => { setF(blank); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} wide title="Record a credit bureau check" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!f.consentGiven} onClick={() => act.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Bureau"><Select value={f.bureau} onChange={set('bureau')} options={opts(BUREAUS, (b) => BUREAU_LABELS[b])} /></Field>
        <Field label="Date of the report"><Input type="date" max={todayIso()} value={f.checkedDate} onChange={set('checkedDate')} /></Field>
        <Field label="Report reference"><Input value={f.reference} onChange={set('reference')} /></Field>
        <Field label="Overall result"><Select value={f.result} onChange={set('result')} options={opts(BUREAU_RESULTS)} /></Field>
        <Field label="Bureau score"><Input inputMode="numeric" value={f.bureauScore} onChange={set('bureauScore')} /></Field>
        <Field label="Loans with other lenders"><Input inputMode="numeric" value={f.activeLoans} onChange={set('activeLoans')} /></Field>
        <Field label="Owed to other lenders (GH₵)"><Input inputMode="decimal" value={f.outstandingBalance} onChange={set('outstandingBalance')} /></Field>
        <Field label="Their repayments a month (GH₵)" hint="Used in the affordability check"><Input inputMode="decimal" value={f.monthlyRepayments} onChange={set('monthlyRepayments')} /></Field>
        <Field label="Worst status shown"><Input value={f.worstStatus} onChange={set('worstStatus')} placeholder="e.g. 60 days late in 2025" /></Field>
        {pending.length > 0 && <Field label="For loan application"><Select value={f.loanId} onChange={set('loanId')} placeholder="—" options={pending.map((l) => ({ value: l.id, label: l.loanNo }))} /></Field>}
        <Field label="Notes" className="sm:col-span-3"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.consentGiven} onChange={set('consentGiven')} />The customer gave written consent for this credit search (Credit Reporting Act, 2007).</label>
    </Modal>
  );
}

export const CASH_STATE = {
  AWAITING: { label: 'Not paid yet', tone: 'amber' },
  HELD: { label: 'Held as collateral', tone: 'green' },
  APPLIED: { label: 'Applied to the loan', tone: 'slate' },
  RELEASED: { label: 'Released', tone: 'slate' },
};

/** Cash collateral by loan: required, held in savings, applied to the loan or released. */
function CashCollateral({ customerId, loanId }) {
  const { data } = useApi('cash-collateral', '/compliance/cash-collateral', loanId ? { loanId } : { customerId });
  if (!data) return null;
  if (!data.rows.length) return <p className="text-sm text-slate-500">No cash collateral {loanId ? 'on this loan' : 'on this customer\'s loans'}.</p>;
  return (
    <>
      {!loanId && <p className="mb-2 text-sm"><Lock className="mr-1 inline size-3.5 align-[-2px] text-slate-500" /><b>{money(data.totals.held)}</b> held as collateral{data.totals.awaiting ? <> · <span className="text-amber-700">{money(data.totals.awaiting)} not paid yet</span></> : ''}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {data.rows.map((r) => (
          <li key={r.loanId} className="flex items-start justify-between gap-2 py-2">
            <span>
              <span className="font-medium">{money(r.state === 'AWAITING' ? r.required : r.held || r.required)}</span>
              <span className="block text-xs text-slate-500">
                {!loanId && <><Link to={`/loans/${r.loanId}`} className="font-mono text-brand-700">{r.loanNo}</Link> · </>}
                required {money(r.required)}{r.paidDate ? ` · paid ${date(r.paidDate)}${r.migrated ? ' (previous system)' : ''}` : ''}{r.applied ? ` · ${money(r.applied)} applied to the loan` : ''}{r.releasedDate ? ` · released ${date(r.releasedDate)}` : ''}
              </span>
            </span>
            <Badge tone={CASH_STATE[r.state].tone}>{CASH_STATE[r.state].label}</Badge>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Collateral is usually cash, held in the customer's savings against the loan: shown first. Other security
 * (vehicles, land documents, equipment ...) is recorded in the register below it.
 */
export function CollateralCard({ customerId, loanId, loan, loans = [], title = 'Collateral' }) {
  const { can } = useAuth();
  const { data } = useApi('collateral', '/compliance/collateral', loanId ? { loanId } : { customerId });
  const [add, setAdd] = useState(false);
  const [addCash, setAddCash] = useState(false);
  const [close, setClose] = useState(null);
  const canAddCash = loan && ['APPROVED', 'ACTIVE'].includes(loan.status) && can('repayments.post');
  return (
    <Card title={title}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><Banknote className="size-3.5" />Cash collateral</h4>
        {canAddCash && <Button size="sm" variant="ghost" icon={Plus} onClick={() => setAddCash(true)}>Add cash collateral</Button>}
      </div>
      <CashCollateral customerId={customerId} loanId={loanId} />
      {loan && <CollateralPayments loan={loan} />}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Other security (items)</h4>
        {can('collateral.manage') && <Button size="sm" variant="ghost" icon={Plus} onClick={() => setAdd(true)}>Add item</Button>}
      </div>
      {!data?.length ? <p className="text-sm text-slate-500">None — only needed when a vehicle, land documents or other items are pledged as well.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {data.map((k) => (
            <li key={k.id} className="py-2">
              <div className="flex items-start justify-between gap-2">
                <span><span className="font-medium">{k.description}</span><span className="block text-xs text-slate-500">{k.collateralNo} · {humanize(k.type)}{k.identifier ? ` · ${k.identifier}` : ''}{k.loan ? ` · ${k.loan.loanNo}` : ''}</span></span>
                <StatusBadge status={k.status} />
              </div>
              <p className="mt-0.5 text-xs text-slate-600">Market {money(k.marketValue)} · forced sale {money(k.forcedSaleValue)}{k.storageLocation ? ` · kept at ${k.storageLocation}` : ''}</p>
              {k.documentsHeld && <p className="text-xs text-slate-500">Documents: {k.documentsHeld}</p>}
              {k.status === 'HELD' && can('collateral.release') && <div className="mt-1 flex gap-2"><Button size="sm" variant="ghost" onClick={() => setClose({ item: k, action: 'RELEASE' })}>Release</Button><Button size="sm" variant="ghost" onClick={() => setClose({ item: k, action: 'REALISE' })}>Sold to recover</Button></div>}
              {k.status !== 'HELD' && <p className="text-xs text-slate-500">{humanize(k.status)} {date(k.releasedDate)} by {k.releaser?.name}{k.releaseNotes ? `: ${k.releaseNotes}` : ''}</p>}
            </li>
          ))}
        </ul>
      )}
      {canAddCash && <AddCashCollateralModal open={addCash} loan={loan} onClose={() => setAddCash(false)} />}
      <AddCollateralModal open={add} customerId={customerId} loanId={loanId} loans={loans} onClose={() => setAdd(false)} />
      <CloseCollateralModal state={close} onClose={() => setClose(null)} />
    </Card>
  );
}

/**
 * Each cash collateral payment added to this loan after the application stage, with Reverse for one recorded
 * in error (managers and administrators): the deposit leaves savings again, as if it was never taken.
 */
function CollateralPayments({ loan }) {
  const { can } = useAuth();
  const { data } = useApi('collateral-payments', `/loans/${loan.id}/collateral-payments`);
  const [undo, setUndo] = useState(null);
  if (!data?.length) return null;
  return (
    <div className="mt-3">
      <h5 className="text-xs font-medium text-slate-500">Collateral payments added to this loan</h5>
      <ul className="divide-y divide-slate-100 text-sm">
        {data.map((p) => (
          <li key={p.receiptNo} className="flex items-start justify-between gap-2 py-2">
            <span className={p.reversed ? 'text-slate-400' : ''}>
              <span className={`font-medium ${p.reversed ? 'line-through' : ''}`}>{money(p.amount)}</span>
              <span className="block text-xs text-slate-500">
                <span className="font-mono">{p.receiptNo}</span> · {p.method === 'SAVINGS' ? 'locked from collateral' : humanize(p.method).toLowerCase()} · {date(p.paymentDate)}{p.recordedBy ? ` · by ${p.recordedBy}` : ''}
              </span>
              {p.reversed && <span className="block text-xs text-rose-700">Reversed {dateTime(p.reversed.at)}{p.reversed.by ? ` by ${p.reversed.by}` : ''}: {p.reversed.reason}</span>}
            </span>
            {!p.reversed && mayReverse(can) && <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setUndo(p)}>{can('repayments.reverse') ? 'Reverse' : 'Ask to reverse'}</Button>}
          </li>
        ))}
      </ul>
      <ReverseCollateralModal loan={loan} payment={undo} onClose={() => setUndo(null)} />
    </div>
  );
}

function ReverseCollateralModal({ loan, payment: p, onClose }) {
  const [reason, setReason] = useState('');
  const ask = useReversalAsked();
  const onlyAsks = useOnlyAsks();
  const act = useAction(() => api.post(`/loans/${loan.id}/collateral-payments/${p.receiptNo}/reverse`, { reason }), {
    success: doneOrAsked(() => `Collateral payment ${p.receiptNo} reversed`),
    invalidate: ['approval-requests', 'loan', 'loans', 'cash-collateral', 'collateral-payments', 'security', 'accounts', 'customer', 'receipts', 'ledger'],
    onSuccess: () => { setReason(''); onClose(); },
  });
  if (!p) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={`${onlyAsks ? 'Ask to reverse' : 'Reverse'} collateral ${p.receiptNo}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={act.isPending} disabled={reason.trim().length < 5} onClick={() => act.mutate()}>{ask ? 'Ask to reverse' : `Reverse ${money(p.amount)}`}</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">
        {p.method === 'SAVINGS'
          ? <>The {money(p.amount)} was locked from the customer's own collateral. Reversing it unlocks it: it stays in their collateral account as free collateral.</>
          : <>The {money(p.amount)} taken on {date(p.paymentDate)} ({humanize(p.method).toLowerCase()}) comes out of the customer's collateral again and its accounting entry is reversed, as if it had never been taken. If the money was really received, pay it back to the customer.</>}
        {' '}The payment stays on record, marked reversed with your reason.
      </p>
      {ask && <ReversalNote />}
      <Field label="Reason *" hint="At least 5 characters; kept in the audit log"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Recorded on the wrong customer" /></Field>
    </Modal>
  );
}

const CASH_METHOD_LABEL = { SAVINGS: "From the customer's free collateral (lock money already paid in)" };

/** Cash collateral on a loan already approved or paid out: brought in now, or locked from savings. */
function AddCashCollateralModal({ open, loan, onClose }) {
  const blank = { amount: '', method: 'CASH', paymentDate: todayIso(), reference: '' };
  const [f, setF] = useState(blank);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const act = useAction(() => api.post(`/loans/${loan.id}/collateral`, { amount: f.amount, method: f.method, paymentDate: f.paymentDate || undefined, reference: f.reference || null }), {
    success: (r) => `${money(Math.round(Number(f.amount) * 100))} cash collateral recorded (receipt ${r.collateralReceiptNo})`,
    invalidate: ['loan', 'loans', 'cash-collateral', 'collateral-payments', 'security', 'accounts', 'customer', 'receipts', 'ledger'],
    onSuccess: () => { setF(blank); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title={`Add cash collateral — ${loan.loanNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!(Number(f.amount) > 0)} onClick={() => act.mutate()}>Record collateral</Button></>}>
      <p className="mb-3 text-sm text-slate-600">
        For a loan paid out (or brought over) without its collateral. Cash, mobile money or bank: the money goes into the customer's collateral account and is locked against this loan. From collateral: that much of what the customer has already saved is locked. Held now: <b>{money(loan.collateralHeld ?? 0)}</b>.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (GH₵) *"><Input inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="How it was paid"><Select value={f.method} onChange={set('method')} options={UPFRONT_PAYMENT_METHODS.map((m) => ({ value: m, label: CASH_METHOD_LABEL[m] ?? humanize(m) }))} /></Field>
        <Field label="Date received"><Input type="date" max={todayIso()} value={f.paymentDate} onChange={set('paymentDate')} /></Field>
        <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="e.g. MoMo transaction ID" /></Field>
      </div>
    </Modal>
  );
}

function AddCollateralModal({ open, customerId, loanId, loans, onClose }) {
  const blank = { type: 'VEHICLE', description: '', ownerName: '', identifier: '', documentsHeld: '', storageLocation: '', marketValue: '', forcedSaleValue: '', valuationDate: '', valuer: '', insuredUntil: '', loanId: loanId ?? '', notes: '' };
  const [f, setF] = useState(blank);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const nul = (v) => (v === '' ? null : v);
  const act = useAction(() => api.post('/compliance/collateral', { customerId, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, nul(v)])), forcedSaleValue: f.forcedSaleValue || '0' }), {
    success: (r) => `Collateral ${r.collateralNo} recorded`,
    invalidate: ['collateral', 'security'],
    onSuccess: () => { setF(blank); onClose(); },
  });
  const open_ = loans.filter((l) => ['PENDING', 'APPROVED', 'ACTIVE'].includes(l.status));
  return (
    <Modal open={open} onClose={onClose} wide title="Record other security (an item)" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!f.description || !f.marketValue} onClick={() => act.mutate()}>Save</Button></>}>
      <p className="mb-3 text-sm text-slate-600">For items pledged as well as cash: a vehicle, land documents, equipment. Cash collateral needs no entry here — it is paid with the registration fee and held in the customer's collateral.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Type"><Select value={f.type} onChange={set('type')} options={opts(COLLATERAL_TYPES)} /></Field>
        <Field label="Description *" className="sm:col-span-2"><Input value={f.description} onChange={set('description')} placeholder="e.g. Toyota Corolla 2012, silver" /></Field>
        <Field label="Registration / plot / serial no."><Input value={f.identifier} onChange={set('identifier')} /></Field>
        <Field label="Owner (if not the customer)"><Input value={f.ownerName} onChange={set('ownerName')} /></Field>
        {!loanId && open_.length > 0 && <Field label="Secures loan"><Select value={f.loanId} onChange={set('loanId')} placeholder="Not linked" options={open_.map((l) => ({ value: l.id, label: l.loanNo }))} /></Field>}
        <Field label="Market value (GH₵) *"><Input inputMode="decimal" value={f.marketValue} onChange={set('marketValue')} /></Field>
        <Field label="Forced-sale value (GH₵)" hint="What it would fetch if sold quickly"><Input inputMode="decimal" value={f.forcedSaleValue} onChange={set('forcedSaleValue')} /></Field>
        <Field label="Valued on"><Input type="date" max={todayIso()} value={f.valuationDate} onChange={set('valuationDate')} /></Field>
        <Field label="Valuer"><Input value={f.valuer} onChange={set('valuer')} /></Field>
        <Field label="Insured until"><Input type="date" value={f.insuredUntil} onChange={set('insuredUntil')} /></Field>
        <Field label="Documents held" className="sm:col-span-2"><Input value={f.documentsHeld} onChange={set('documentsHeld')} placeholder="e.g. Original DVLA registration, spare key" /></Field>
        <Field label="Kept at"><Input value={f.storageLocation} onChange={set('storageLocation')} placeholder="e.g. Branch safe, box 4" /></Field>
        <Field label="Notes" className="sm:col-span-3"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}

function CloseCollateralModal({ state, onClose }) {
  const [notes, setNotes] = useState('');
  const act = useAction(() => api.post(`/compliance/collateral/${state.item.id}/close`, { action: state.action, notes: notes || null }), { success: state?.action === 'RELEASE' ? 'Collateral released' : 'Collateral marked as sold', invalidate: ['collateral', 'security'], onSuccess: () => { setNotes(''); onClose(); } });
  if (!state) return null;
  return (
    <Modal open onClose={onClose} title={`${state.action === 'RELEASE' ? 'Release' : 'Sold to recover'} — ${state.item.collateralNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Confirm</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{state.action === 'RELEASE' ? 'Return the item and its documents to the owner, and have them sign for it.' : 'Record that the item was sold to recover the debt. Post the money received as a repayment or recovery on the loan.'}</p>
      <Field label="Notes" hint={state.item.loan && ['ACTIVE', 'APPROVED'].includes(state.item.loan.status) ? 'The loan is still running: say why (at least 10 characters)' : undefined}><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}

/** The customer's consents and declarations (Data Protection Act; credit bureau; texts): current state and history. */
export function ConsentCard({ customer: c }) {
  const { can } = useAuth();
  const { data } = useApi('consents', `/compliance/customers/${c.id}/consents`);
  const [open, setOpen] = useState(null); // 'give' | 'withdraw'
  return (
    <Card
      title="Consent & declaration"
      actions={can('customers.manage') && (
        <span className="flex gap-1">
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => setOpen('give')}>Record</Button>
          {Object.values(data?.current ?? {}).some((r) => r.given) && <Button size="sm" variant="ghost" onClick={() => setOpen('withdraw')}>Withdraw</Button>}
        </span>
      )}
    >
      <ul className="space-y-2 text-sm">
        {CONSENT_KINDS.map((k) => {
          const r = data?.current?.[k];
          return (
            <li key={k} className="flex items-start justify-between gap-3">
              <span className="text-slate-600">{CONSENT_LABELS[k]}{REQUIRED_CONSENTS.includes(k) && <span className="text-rose-600"> *</span>}</span>
              <span className="shrink-0 text-right">
                {!r ? <Badge tone="amber">Not recorded</Badge> : r.given ? <Badge tone="green">Given</Badge> : <Badge tone="red">Withdrawn</Badge>}
                {r && <span className="mt-0.5 block text-xs text-slate-500">{humanize(r.method)} · {date(r.createdAt)}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {data?.missing?.length > 0 && <p className="mt-3 text-xs text-amber-800">* Needed before a loan can be approved.</p>}
      {data?.history?.length > 0 && (
        <details className="mt-3 text-xs text-slate-600">
          <summary className="cursor-pointer text-slate-500">History ({data.history.length})</summary>
          <ul className="mt-1.5 space-y-1">
            {data.history.map((r) => (
              <li key={r.id}>{dateTime(r.createdAt)} · {r.given ? 'Given' : 'Withdrawn'}: {CONSENT_LABELS[r.kind]} · {humanize(r.method)} · {r.recorder?.name}{r.document ? ` · ${r.document.fileName}` : ''}{r.notes ? ` · ${r.notes}` : ''}</li>
            ))}
          </ul>
        </details>
      )}
      {open && <ConsentModal customer={c} given={open === 'give'} current={data?.current ?? {}} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function ConsentModal({ customer: c, given, current, onClose }) {
  const choices = CONSENT_KINDS.filter((k) => (given ? !current[k]?.given : current[k]?.given));
  const [f, setF] = useState({ kinds: given ? choices : [], method: 'SIGNED_FORM', documentId: '', notes: '' });
  const act = useAction(() => api.post(`/compliance/customers/${c.id}/consents`, { kinds: f.kinds, given, method: f.method, documentId: f.documentId ? Number(f.documentId) : null, notes: f.notes || null }), {
    success: given ? 'Consent recorded' : 'Refund recorded',
    invalidate: ['consents', 'customer'],
    onSuccess: onClose,
  });
  const toggle = (k) => setF({ ...f, kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] });
  const forms = (c.documents ?? []).filter((d) => d.docType !== 'PHOTO');
  return (
    <Modal open onClose={onClose} title={given ? 'Record consent' : 'Record a withdrawal of consent'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={given ? 'primary' : 'danger'} loading={act.isPending} disabled={!f.kinds.length} onClick={() => act.mutate()}>Record</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{given ? 'Tick what the customer has agreed to, and how. Upload the signed form under Documents (type Consent form) to link it.' : 'Tick what the customer has taken back. Withdrawing the use of personal data or the declaration stops new loans; withdrawing texts stops text messages.'}</p>
      <div className="space-y-2">
        {choices.length === 0 && <p className="text-sm text-slate-500">Nothing to record.</p>}
        {choices.map((k) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={f.kinds.includes(k)} onChange={() => toggle(k)} /> {CONSENT_LABELS[k]}</label>)}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="How"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} options={CONSENT_METHODS.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
        <Field label="Signed form"><Select value={f.documentId} onChange={(e) => setF({ ...f, documentId: e.target.value })} placeholder="None" options={forms.map((d) => ({ value: d.id, label: `${humanize(d.docType)}: ${d.fileName}` }))} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
