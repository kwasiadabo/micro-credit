import { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction } from '../../lib/hooks.js';
import { date, money, todayIso } from '../../lib/format.js';
import { Button, ErrorBox, Field, Input, Modal, Textarea } from '../../components/ui.jsx';

/** Correct a running loan's disbursement date: preview the effect, then save. */
export default function CorrectDatesButton({ loan: l }) {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ disbursementDate: l.disbursementDate ?? '', firstRepaymentDate: '', reason: '' });
  const [pv, setPv] = useState(null);
  const body = () => ({ disbursementDate: f.disbursementDate, firstRepaymentDate: f.firstRepaymentDate || null, reason: f.reason || undefined });
  const preview = useAction(() => api.post(`/loans/${l.id}/correct-disbursement/preview`, body()), { onSuccess: setPv });
  const save = useAction(() => api.post(`/loans/${l.id}/correct-disbursement`, body()), {
    success: (r) => `Disbursement date corrected to ${date(r.to)}; schedule and penalties recalculated`,
    invalidate: ['loan', 'loans', 'schedule', 'ledger', 'repayments'],
    onSuccess: () => { setOpen(false); setPv(null); },
  });
  if (!can('loans.correct') || l.status !== 'ACTIVE' || l.groupLoan) return null;
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPv(null); };
  const rows = pv && [
    ['Paid out', date(pv.from), date(pv.to)],
    ['First payment', date(pv.before.firstDue), date(pv.after.firstDue)],
    ['Last payment', date(pv.before.maturity), date(pv.after.maturity)],
    ['Penalties charged', money(pv.before.penalties), money(pv.after.penalties)],
    ['Days late', pv.before.daysLate || '—', pv.after.daysLate || '—'],
    ['Arrears', money(pv.before.arrears), money(pv.after.arrears)],
  ];
  return (
    <>
      <Button variant="secondary" icon={CalendarClock} onClick={() => setOpen(true)}>Correct dates</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        wide
        title={`Correct the disbursement date — ${l.loanNo}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="secondary" loading={preview.isPending} disabled={!f.disbursementDate} onClick={() => preview.mutate()}>Preview</Button>
            <Button loading={save.isPending} disabled={!pv || f.reason.trim().length < 10} onClick={() => save.mutate()}>Save correction</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">
          Use this when the loan was paid out on a different day than recorded. The due dates are rebuilt from the right date, the payments already received are applied again in date order, and penalties are worked out as if the dates had always been right. Amounts and totals don&apos;t change, apart from penalties. Recorded in the audit log.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Actual disbursement date *" hint={`Recorded: ${date(l.disbursementDate)}`}><Input type="date" min={l.applicationDate} max={todayIso()} value={f.disbursementDate} onChange={set('disbursementDate')} /></Field>
          <Field label="First payment date" hint="Blank: worked out from the product's grace period"><Input type="date" value={f.firstRepaymentDate} onChange={set('firstRepaymentDate')} /></Field>
          <Field label="Reason *" className="sm:col-span-2" hint="At least 10 characters"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Cheque was collected on 14th Nov., not the 4th" /></Field>
        </div>
        {(preview.error || save.error) && <div className="mt-3"><ErrorBox error={save.error ?? preview.error} /></div>}
        {pv && (
          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead><tr className="bg-slate-50 text-left text-xs text-slate-500"><th className="px-3 py-2 font-medium"></th><th className="px-3 py-2 font-medium">Now</th><th className="px-3 py-2 font-medium">After correction</th></tr></thead>
              <tbody>
                {rows.map(([k, a, b]) => (
                  <tr key={k} className="border-t border-slate-100"><td className="px-3 py-2 text-slate-600">{k}</td><td className="px-3 py-2 tabular-nums">{a}</td><td className={`px-3 py-2 tabular-nums ${a !== b ? 'font-semibold text-brand-700' : ''}`}>{b}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </>
  );
}
