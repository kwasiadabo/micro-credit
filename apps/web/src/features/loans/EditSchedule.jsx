import { useState } from 'react';
import { ListOrdered, Plus, Trash2, Undo2 } from 'lucide-react';
import { addDays } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction } from '../../lib/hooks.js';
import { date, dateDay, money, moneyPlain } from '../../lib/format.js';
import { Button, ErrorBox, Field, Input, Modal, Textarea } from '../../components/ui.jsx';

const minor = (v) => Math.round(Number(String(v ?? '').replace(/,/g, '') || 0) * 100);

/**
 * Edit a running loan's instalments one by one: change a due date or the principal, interest or charges of an
 * instalment, remove one or add one. The principal must still add up to the loan's; payments already received
 * are applied again, penalties worked out afresh, and interest and charge differences go to the loan account.
 */
export default function EditScheduleButton({ loan: l, rows: current }) {
  const { can } = useAuth();
  const start = () => (current ?? []).map((r) => ({
    key: r.id, no: r.instalmentNo, dueDate: r.dueDate, principal: moneyPlain(r.principalDue), interest: moneyPlain(r.interestDue), charges: moneyPlain(r.chargesDue),
    paid: r.principalPaid + r.interestPaid + r.chargesPaid, removed: false,
  }));
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(start);
  const [reason, setReason] = useState('');
  const [pv, setPv] = useState(null);
  const kept = rows.filter((r) => !r.removed);
  const principal = kept.reduce((a, r) => a + minor(r.principal), 0);
  const gap = l.principal - principal;
  const total = kept.reduce((a, r) => a + minor(r.principal) + minor(r.interest) + minor(r.charges), 0);
  const upd = (key, patch) => { setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r))); setPv(null); };
  const body = () => ({ schedule: kept.map((r) => ({ dueDate: r.dueDate, principalDue: r.principal || '0', interestDue: r.interest || '0', chargesDue: r.charges || '0' })), ...(reason.trim() && { reason: reason.trim() }) });
  const preview = useAction(() => api.post(`/loans/${l.id}/correct/preview`, body()), { onSuccess: setPv });
  const save = useAction(() => api.post(`/loans/${l.id}/correct`, body()), {
    success: (r) => `${r.loanNo}: instalments updated; payments and books follow`,
    invalidate: ['loan', 'loans', 'schedule', 'ledger', 'repayments', 'receipts'],
    onSuccess: () => { setOpen(false); setPv(null); },
  });
  if (!can('loans.correct') || l.status !== 'ACTIVE' || l.groupLoan || !current?.length) return null;
  const moveGap = () => {
    const last = kept.at(-1);
    if (last) upd(last.key, { principal: moneyPlain(minor(last.principal) + gap) });
  };
  const add = () => {
    const last = rows.at(-1);
    setRows([...rows, { key: `new${Date.now()}`, no: null, dueDate: last ? addDays(last.dueDate, 7) : l.disbursementDate, principal: '0.00', interest: '0.00', charges: '0.00', paid: 0, removed: false }]);
    setPv(null);
  };
  const summary = pv && [
    ['Instalments', pv.before.instalments, pv.after.instalments],
    ['Total interest', money(pv.before.interest), money(pv.after.interest)],
    ['Charges with instalments', money(pv.before.charges), money(pv.after.charges)],
    ['Total to repay', money(pv.before.repayable), money(pv.after.repayable)],
    ['First payment', date(pv.before.firstDue), date(pv.after.firstDue)],
    ['Last payment', date(pv.before.maturity), date(pv.after.maturity)],
    ['Penalties charged', money(pv.before.penalties), money(pv.after.penalties)],
    ['Days late', pv.before.daysLate || '—', pv.after.daysLate || '—'],
    ['Arrears', money(pv.before.arrears), money(pv.after.arrears)],
  ];

  return (
    <>
      <Button size="sm" variant="secondary" icon={ListOrdered} onClick={() => { setRows(start()); setReason(''); setPv(null); setOpen(true); }}>Edit instalments</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        wide
        title={`Edit the instalments of ${l.loanNo}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="secondary" loading={preview.isPending} disabled={!kept.length || gap !== 0} onClick={() => preview.mutate()}>Preview</Button>
            <Button loading={save.isPending} disabled={!pv || reason.trim().length < 10 || gap !== 0} onClick={() => save.mutate()}>Save instalments</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">
          Change a due date or an amount, remove an instalment that should not be there, or add one. The principal must still add up to {money(l.principal)}: move a removed instalment's principal onto another. Payments already received are applied again in date order, penalties are worked out afresh and interest or charge differences go to the loan account. Recorded in the audit log.
        </p>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[640px] text-xs">
            <thead><tr className="bg-slate-50 text-left text-xs text-slate-500"><th className="px-2 py-2 font-medium">#</th><th className="px-2 py-2 font-medium">Due date</th><th className="px-2 py-2 text-right font-medium">Principal</th><th className="px-2 py-2 text-right font-medium">Interest</th><th className="px-2 py-2 text-right font-medium">Charges</th><th className="px-2 py-2 text-right font-medium">Paid now</th><th className="px-2 py-2" /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const label = r.no ? `instalment ${r.no}` : 'new instalment';
                return (
                  <tr key={r.key} className={`border-t border-slate-100 ${r.removed ? 'bg-rose-50/50 text-slate-400' : ''}`}>
                    <td className="px-2 py-1.5 text-xs">{r.no ?? <span className="font-semibold text-brand-700">New</span>}</td>
                    {r.removed ? (
                      <td colSpan={4} className="px-2 py-1.5 text-xs">{dateDay(r.dueDate)} · {money(minor(r.principal) + minor(r.interest) + minor(r.charges))} — <b>removed</b></td>
                    ) : (
                      <>
                        <td className="px-2 py-1.5"><Input type="date" className="w-40" aria-label={`Due date of ${label}`} value={r.dueDate} onChange={(e) => upd(r.key, { dueDate: e.target.value })} />{r.dueDate && <span className="mt-0.5 block text-[11px] text-slate-500">{dateDay(r.dueDate)}</span>}</td>
                        <td className="px-2 py-1.5"><Input inputMode="decimal" className="w-28 text-right" aria-label={`Principal of ${label}`} value={r.principal} onChange={(e) => upd(r.key, { principal: e.target.value })} /></td>
                        <td className="px-2 py-1.5"><Input inputMode="decimal" className="w-28 text-right" aria-label={`Interest of ${label}`} value={r.interest} onChange={(e) => upd(r.key, { interest: e.target.value })} /></td>
                        <td className="px-2 py-1.5"><Input inputMode="decimal" className="w-24 text-right" aria-label={`Charges of ${label}`} value={r.charges} onChange={(e) => upd(r.key, { charges: e.target.value })} /></td>
                      </>
                    )}
                    <td className="px-2 py-1.5 text-right tabular-nums text-xs">{r.paid ? money(r.paid) : '—'}</td>
                    <td className="px-2 py-1.5 text-right">
                      {r.removed
                        ? <Button size="sm" variant="ghost" icon={Undo2} onClick={() => upd(r.key, { removed: false })} aria-label={`Keep ${label}`}>Keep</Button>
                        : <Button size="sm" variant="ghost" icon={Trash2} onClick={() => (r.no ? upd(r.key, { removed: true }) : (setRows(rows.filter((x) => x.key !== r.key)), setPv(null)))} aria-label={`Remove ${label}`}>Remove</Button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 text-xs">
                <td className="px-2 py-2" colSpan={2}><Button size="sm" variant="ghost" icon={Plus} onClick={add}>Add instalment</Button></td>
                <td className={`px-2 py-2 text-right font-semibold tabular-nums ${gap ? 'text-rose-700' : ''}`}>{money(principal)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{money(kept.reduce((a, r) => a + minor(r.interest), 0))}</td>
                <td className="px-2 py-2 text-right tabular-nums">{money(kept.reduce((a, r) => a + minor(r.charges), 0))}</td>
                <td className="px-2 py-2 text-right font-semibold tabular-nums" colSpan={2}>Total {money(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {gap !== 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">
            The principal is {gap > 0 ? 'short' : 'over'} by {money(Math.abs(gap))}: it must add up to {money(l.principal)}.
            {kept.length > 0 && <Button size="sm" variant="secondary" onClick={moveGap}>Put the difference on the last instalment</Button>}
          </p>
        )}
        <Field label="Reason *" className="mt-3" hint="At least 10 characters"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Instalment 12 was entered twice" /></Field>
        {(preview.error || save.error) && <div className="mt-3"><ErrorBox error={save.error ?? preview.error} /></div>}
        {pv && (
          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs">
              <thead><tr className="bg-slate-50 text-left text-xs text-slate-500"><th className="px-3 py-2 font-medium"></th><th className="px-3 py-2 font-medium">Now</th><th className="px-3 py-2 font-medium">After the change</th></tr></thead>
              <tbody>
                {summary.map(([k, a, b]) => (
                  <tr key={k} className="border-t border-slate-100"><td className="px-3 py-2 text-slate-600">{k}</td><td className="px-3 py-2 tabular-nums">{a}</td><td className={`px-3 py-2 tabular-nums ${a !== b ? 'font-semibold text-brand-700' : ''}`}>{b}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">A later Correct loan that changes the terms (amount, rate, instalments, dates) builds the instalments from the terms again; Recalculate keeps these.</p>
      </Modal>
    </>
  );
}
