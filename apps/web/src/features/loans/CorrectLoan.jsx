import { useState } from 'react';
import { PencilRuler } from 'lucide-react';
import { FREQUENCIES, INTEREST_METHOD_LABELS, INTEREST_METHODS, RATE_BASES } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction } from '../../lib/hooks.js';
import { date, humanize, money, moneyPlain, todayIso } from '../../lib/format.js';
import { Button, ErrorBox, Field, Input, Modal, Select, Textarea } from '../../components/ui.jsx';

const PAID_INTO = { CASH: 'the branch cash', MOBILE_MONEY: 'mobile money', BANK_TRANSFER: 'the bank account', CHEQUE: 'the bank account', SAVINGS: "the customer's collateral" };
const TIMING = { UPFRONT_DEDUCTED: 'taken from the amount paid out', UPFRONT_PAID: 'paid at payout', CAPITALISED: 'spread over the instalments', PER_INSTALMENT: 'on every instalment' };
const chargeValue = (c) => (c.calcType === 'FIXED' ? moneyPlain(c.amount) : String(Number(c.ratePct ?? 0)));
const BASIS = { PER_ANNUM: 'a year', PER_MONTH: 'a month', PER_PERIOD: 'per instalment', PER_LOAN: 'for the whole loan' };

/**
 * Correct a running loan that was booked wrongly: principal, interest rate, instalments, frequency, disbursement
 * or first payment date. Preview what changes, then save with a reason.
 */
export default function CorrectLoanButton({ loan: l }) {
  const { can } = useAuth();
  const start = () => ({ principal: moneyPlain(l.principal), ratePct: String(Number(l.ratePct)), rateBasis: l.rateBasis, interestMethod: l.interestMethod, instalments: String(l.instalments), frequency: l.frequency, applicationDate: l.applicationDate ?? '', charges: (l.terms?.charges ?? []).map((c) => ({ ...c, keep: true, value: chargeValue(c) })), disbursementDate: l.disbursementDate ?? '', firstRepaymentDate: '', paidBeforeImport: l.terms?.migration ? moneyPlain(l.terms.migration.amountPaid ?? 0) : '', recalculate: false, reason: '' });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(start);
  const [pv, setPv] = useState(null);
  // Only what differs from the loan is sent.
  const body = () => {
    const b = {};
    if (f.principal && Math.round(Number(f.principal) * 100) !== l.principal) b.principal = f.principal;
    if (f.ratePct !== '' && Number(f.ratePct) !== Number(l.ratePct)) b.ratePct = f.ratePct;
    if (f.rateBasis !== l.rateBasis) b.rateBasis = f.rateBasis;
    const kept = f.charges.filter((c) => c.keep);
    if (kept.length !== f.charges.length || kept.some((c) => c.value !== chargeValue(c))) {
      b.charges = kept.map((c) => (c.calcType === 'FIXED' ? { code: c.code, amount: c.value } : { code: c.code, ratePct: c.value }));
    }
    if (f.interestMethod !== l.interestMethod) b.interestMethod = f.interestMethod;
    if (f.instalments && Number(f.instalments) !== l.instalments) b.instalments = Number(f.instalments);
    if (f.frequency !== l.frequency) b.frequency = f.frequency;
    if (f.applicationDate && f.applicationDate !== l.applicationDate) b.applicationDate = f.applicationDate;
    if (f.disbursementDate && f.disbursementDate !== l.disbursementDate) b.disbursementDate = f.disbursementDate;
    if (f.firstRepaymentDate) b.firstRepaymentDate = f.firstRepaymentDate;
    if (l.terms?.migration && f.paidBeforeImport !== '' && Math.round(Number(f.paidBeforeImport) * 100) !== (l.terms.migration.amountPaid ?? 0)) b.paidBeforeImport = f.paidBeforeImport;
    if (f.recalculate) b.recalculate = true;
    if (f.reason.trim()) b.reason = f.reason.trim();
    return b;
  };
  const preview = useAction(() => api.post(`/loans/${l.id}/correct/preview`, body()), { onSuccess: setPv });
  const save = useAction(() => api.post(`/loans/${l.id}/correct`, body()), {
    success: (r) => `${r.loanNo} corrected: schedule, payments and books updated`,
    invalidate: ['loan', 'loans', 'schedule', 'ledger', 'repayments', 'receipts'],
    onSuccess: () => { setOpen(false); setPv(null); },
  });
  if (!can('loans.correct') || l.status !== 'ACTIVE' || l.groupLoan) return null;
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPv(null); };
  const rows = pv && [
    ['Principal', money(pv.before.principal), money(pv.after.principal)],
    ['Interest rate', `${pv.before.ratePct}% ${BASIS[pv.before.rateBasis] ?? ''}`, `${pv.after.ratePct}% ${BASIS[pv.after.rateBasis] ?? ''}`],
    ['Interest method', INTEREST_METHOD_LABELS[pv.before.interestMethod], INTEREST_METHOD_LABELS[pv.after.interestMethod]],
    ['Instalments', `${pv.before.instalments} × ${humanize(pv.before.frequency).toLowerCase()}`, `${pv.after.instalments} × ${humanize(pv.after.frequency).toLowerCase()}`],
    ['Each instalment', money(pv.before.instalment), money(pv.after.instalment)],
    ['Total interest', money(pv.before.interest), money(pv.after.interest)],
    ...[...new Map([...pv.before.chargeLines, ...pv.after.chargeLines].map((c) => [c.code, c.name])).entries()].map(([code, name]) => [
      `${name} (charge)`,
      money(pv.before.chargeLines.find((c) => c.code === code)?.total ?? 0),
      pv.after.chargeLines.some((c) => c.code === code) ? money(pv.after.chargeLines.find((c) => c.code === code).total) : 'Removed',
    ]),
    ['Total to repay', money(pv.before.repayable), money(pv.after.repayable)],
    ...(pv.paidBeforeImport ? [['Repaid before the import', money(pv.paidBeforeImport.before), money(pv.paidBeforeImport.after)]] : []),
    ['Paid out (after deducted fees)', money(pv.before.net), money(pv.after.net)],
    ['Applied for on', date(pv.before.applicationDate), date(pv.after.applicationDate)],
    ['Paid out on', date(pv.before.disbursementDate), date(pv.after.disbursementDate)],
    ['First payment', date(pv.before.firstDue), date(pv.after.firstDue)],
    ['Last payment', date(pv.before.maturity), date(pv.after.maturity)],
    ['Penalties charged', money(pv.before.penalties), money(pv.after.penalties)],
    ['Days late', pv.before.daysLate || '—', pv.after.daysLate || '—'],
    ['Arrears', money(pv.before.arrears), money(pv.after.arrears)],
  ];
  const nothing = Object.keys(body()).filter((k) => k !== 'reason' && k !== 'recalculate').length === 0 && !f.recalculate;
  return (
    <>
      <Button variant="secondary" icon={PencilRuler} onClick={() => { setF(start()); setPv(null); setOpen(true); }}>Correct loan</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        wide
        title={`Correct ${l.loanNo}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="secondary" loading={preview.isPending} disabled={nothing} onClick={() => preview.mutate()}>Preview</Button>
            <Button loading={save.isPending} disabled={!pv || f.reason.trim().length < 10} onClick={() => save.mutate()}>Save correction</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">
          Use this when a paid-out loan was booked with the wrong amount, rate, term or dates. Change only what is wrong. The schedule is rebuilt, the payments already received are applied again in date order, penalties are worked out again, and the books are adjusted. The loan keeps its number, payments and receipts. Recorded in the audit log.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Principal (GH₵)" hint={`Booked: ${money(l.principal)}`}><Input inputMode="decimal" value={f.principal} onChange={set('principal')} /></Field>
          <Field label="Interest rate (%)" hint={`Booked: ${Number(l.ratePct)}% ${BASIS[l.rateBasis] ?? ''}`}><Input inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></Field>
          <Field label="Rate is charged" hint={`Booked: ${BASIS[l.rateBasis] ?? l.rateBasis}`}><Select value={f.rateBasis} onChange={set('rateBasis')} options={RATE_BASES.map((v) => ({ value: v, label: BASIS[v][0].toUpperCase() + BASIS[v].slice(1) }))} /></Field>
          <Field label="Interest method" hint={`Booked: ${INTEREST_METHOD_LABELS[l.interestMethod]}`}><Select value={f.interestMethod} onChange={set('interestMethod')} options={INTEREST_METHODS.map((v) => ({ value: v, label: INTEREST_METHOD_LABELS[v] }))} /></Field>
          <Field label="Number of instalments" hint={`Booked: ${l.instalments}`}><Input inputMode="numeric" value={f.instalments} onChange={set('instalments')} /></Field>
          <Field label="Repayment frequency"><Select value={f.frequency} onChange={set('frequency')} options={FREQUENCIES.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
          <Field label="Application date" hint={`Booked: ${date(l.applicationDate)}. Move it back if the loan was entered late.`}><Input type="date" max={todayIso()} value={f.applicationDate} onChange={set('applicationDate')} /></Field>
          <Field label="Disbursement date" hint={`Booked: ${date(l.disbursementDate)}`}><Input type="date" min={f.applicationDate || undefined} max={todayIso()} value={f.disbursementDate} onChange={set('disbursementDate')} /></Field>
          <Field label="First payment date" hint="Blank: from the product's grace period"><Input type="date" value={f.firstRepaymentDate} onChange={set('firstRepaymentDate')} /></Field>
          {l.terms?.migration && (
            <Field label="Repaid before the import (GH₵)" className="sm:col-span-3" hint={`Now: ${money(l.terms.migration.amountPaid ?? 0)}. What the customer had really paid in the old system; the instalments it covers show as paid.`}>
              <Input inputMode="decimal" className="sm:max-w-48" value={f.paidBeforeImport} onChange={set('paidBeforeImport')} />
            </Field>
          )}
          {f.charges.length > 0 && (
            <fieldset className="rounded-lg p-3 ring-1 ring-slate-200 sm:col-span-3">
              <legend className="px-1 text-sm font-medium text-slate-700">Charges on this loan</legend>
              <p className="mb-2 text-xs text-slate-500">Untick a charge that should not be on this loan, or change its amount. Changes here affect only this loan; fix the product under Credit products for new loans.</p>
              <ul className="space-y-2">
                {f.charges.map((c, i) => {
                  const upd = (patch) => { setF({ ...f, charges: f.charges.map((x, j) => (j === i ? { ...x, ...patch } : x)) }); setPv(null); };
                  return (
                    <li key={c.code} className="flex flex-wrap items-center gap-3 text-sm">
                      <label className="flex min-w-48 flex-1 items-center gap-2"><input type="checkbox" className="size-4 accent-brand-700" checked={c.keep} onChange={(e) => upd({ keep: e.target.checked })} aria-label={`Keep ${c.name}`} /><span><b className={c.keep ? '' : 'text-slate-400 line-through'}>{c.name}</b> <span className="text-xs text-slate-500">{TIMING[c.timing] ?? c.timing}</span></span></label>
                      {c.keep && <Input className="w-32" inputMode="decimal" aria-label={`${c.name} ${c.calcType === 'FIXED' ? 'amount (GH₵)' : 'rate (%)'}`} value={c.value} onChange={(e) => upd({ value: e.target.value })} />}
                      {c.keep && <span className="text-xs text-slate-500">{c.calcType === 'FIXED' ? 'GH₵' : '%'}</span>}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
          <label className="flex items-start gap-2 text-sm sm:col-span-3"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.recalculate} onChange={(e) => { setF({ ...f, recalculate: e.target.checked }); setPv(null); }} /><span><b>Recalculate</b> — apply the payments again and work out penalties afresh, even if nothing above changes. Use it after entering payments with their earlier dates.</span></label>
          <Field label="Reason *" className="sm:col-span-3" hint="At least 10 characters"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Approved and paid out as GHS 1,500; keyed as 2,000" /></Field>
        </div>
        {(preview.error || save.error) && <div className="mt-3"><ErrorBox error={save.error ?? preview.error} /></div>}
        {pv && (
          <>
            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs">
                <thead><tr className="bg-slate-50 text-left text-xs text-slate-500"><th className="px-3 py-2 font-medium"></th><th className="px-3 py-2 font-medium">Now</th><th className="px-3 py-2 font-medium">After correction</th></tr></thead>
                <tbody>
                  {rows.map(([k, a, b]) => (
                    <tr key={k} className="border-t border-slate-100"><td className="px-3 py-2 text-slate-600">{k}</td><td className="px-3 py-2 tabular-nums">{a}</td><td className={`px-3 py-2 tabular-nums ${a !== b ? 'font-semibold text-brand-700' : ''}`}>{b}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pv.paidOutChange !== 0 && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                The books will show <b>{money(Math.abs(pv.paidOutChange))} {pv.paidOutChange > 0 ? 'more' : 'less'}</b> paid out from {PAID_INTO[pv.paidInto] ?? 'the account it was paid from'}. Save only if the corrected amount is what the customer really received; if not, settle the difference with the customer first.
              </p>
            )}
            {pv.migrated && pv.after.principal !== pv.before.principal && <p className="mt-3 text-xs text-slate-500">This loan was brought over from the old system: the difference adjusts Opening balance equity, not cash.</p>}
            {pv.collateralHeld > 0 && pv.after.principal !== pv.before.principal && <p className="mt-2 text-xs text-slate-500">Cash collateral held stays at {money(pv.collateralHeld)}; release or apply it on the loan if it should change.</p>}
          </>
        )}
      </Modal>
    </>
  );
}
