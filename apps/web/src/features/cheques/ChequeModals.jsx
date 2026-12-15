import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { bankLabel, useBankAccounts } from '../../lib/lookups.js';
import { date, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Field, Input, Modal, Select, Textarea } from '../../components/ui.jsx';

export const CHEQUE_TONE = { ISSUED: 'amber', CLEARED: 'green', CANCELLED: 'red' };
export const ChequeBadge = ({ status }) => <Badge tone={CHEQUE_TONE[status]}>{status[0] + status.slice(1).toLowerCase()}</Badge>;

const invalidate = ['cheques', 'loan', 'loans', 'report'];

/** Mark one or more issued cheques as cleared by the bank. */
export function ClearChequesModal({ cheques, onClose, onDone }) {
  const [clearedDate, setClearedDate] = useState(todayIso());
  const total = (cheques ?? []).reduce((a, c) => a + c.amount, 0);
  const act = useAction(() => api.post('/cheques/clear', { ids: cheques.map((c) => c.id), clearedDate }), {
    success: (r) => `${r.length} cheque${r.length === 1 ? '' : 's'} marked cleared`,
    invalidate,
    onSuccess: () => {
      onDone?.();
      onClose();
    },
  });
  return (
    <Modal
      open={!!cheques?.length}
      onClose={onClose}
      title={cheques?.length === 1 ? `Clear cheque ${cheques[0].chequeNumber}` : `Clear ${cheques?.length} cheques`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="success" loading={act.isPending} onClick={() => act.mutate()}>Mark cleared</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">
        {cheques?.length === 1 ? `${money(total)} payable to ${cheques[0].payeeName}, dated ${date(cheques[0].chequeDate)}.` : `Total ${money(total)}.`} Record the date the bank paid the cheque{cheques?.length === 1 ? '' : 's'}.
      </p>
      <Field label="Cleared on"><Input type="date" max={todayIso()} value={clearedDate} onChange={(e) => setClearedDate(e.target.value)} /></Field>
    </Modal>
  );
}

function ReplacementFields({ value, onChange, accounts }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Draw on" className="sm:col-span-2">
        <Select value={value.bankAccountId} onChange={set('bankAccountId')} options={accounts.map((a) => ({ value: a.id, label: bankLabel(a) }))} />
      </Field>
      <Field label="New cheque number *"><Input value={value.number} onChange={set('number')} inputMode="numeric" /></Field>
      <Field label="Cheque date"><Input type="date" value={value.date} onChange={set('date')} /></Field>
      <Field label="Payee name" className="sm:col-span-2"><Input value={value.payeeName} onChange={set('payeeName')} /></Field>
    </div>
  );
}

/** Cancel an issued cheque, optionally writing its replacement straight away. */
export function CancelChequeModal({ cheque, onClose }) {
  const bank = useBankAccounts();
  const [reason, setReason] = useState('');
  const [reissue, setReissue] = useState(true);
  const [rep, setRep] = useState(null);
  const r = rep ?? (cheque && { bankAccountId: cheque.bankAccountId, number: '', date: todayIso(), payeeName: cheque.payeeName });
  const act = useAction(
    () => api.post(`/cheques/${cheque.id}/cancel`, { reason, replacement: reissue ? { ...r, bankAccountId: Number(r.bankAccountId) } : null }),
    {
      success: (res) => (res.replacement ? `Cheque ${cheque.chequeNumber} cancelled; ${res.replacement.chequeNumber} issued` : `Cheque ${cheque.chequeNumber} cancelled`),
      invalidate,
      onSuccess: () => {
        setReason('');
        setRep(null);
        onClose();
      },
    },
  );
  return (
    <Modal
      open={!!cheque}
      onClose={onClose}
      title={cheque ? `Cancel cheque ${cheque.chequeNumber}` : ''}
      footer={<><Button variant="secondary" onClick={onClose}>Keep cheque</Button><Button variant="danger" loading={act.isPending} disabled={reason.trim().length < 3 || (reissue && !r?.number)} onClick={() => act.mutate()}>{reissue ? 'Cancel & reissue' : 'Cancel cheque'}</Button></>}
    >
      {cheque && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">{money(cheque.amount)} payable to {cheque.payeeName}, dated {date(cheque.chequeDate)}. The cheque number stays on the register as cancelled and cannot be used again. The loan balance is not affected.</p>
          <Field label="Reason *"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Payee name misspelt, cheque lost, stale" /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reissue} onChange={(e) => setReissue(e.target.checked)} className="size-4 rounded border-slate-300" /> Issue a replacement cheque now</label>
          {reissue && <ReplacementFields value={r} onChange={setRep} accounts={(bank.data ?? []).filter((a) => !a.branchId || a.branchId === cheque.loan?.branchId)} />}
        </div>
      )}
    </Modal>
  );
}

/** Issue a replacement for a loan whose cheque was cancelled earlier without one. */
export function ReissueChequeModal({ loan, last, onClose }) {
  const bank = useBankAccounts();
  const [rep, setRep] = useState(null);
  const r = rep ?? (last && { bankAccountId: last.bankAccountId, number: '', date: todayIso(), payeeName: last.payeeName });
  const act = useAction(() => api.post(`/loans/${loan.id}/cheques`, { ...r, bankAccountId: Number(r.bankAccountId), replacesChequeId: last.id }), {
    success: 'Replacement cheque issued',
    invalidate,
    onSuccess: () => {
      setRep(null);
      onClose();
    },
  });
  return (
    <Modal open={!!last} onClose={onClose} title="Issue replacement cheque" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!r?.number} onClick={() => act.mutate()}>Issue {last && money(last.amount)}</Button></>}>
      {last && (
        <>
          <p className="mb-3 text-sm text-slate-600">Replaces cancelled cheque {last.chequeNumber}.</p>
          <ReplacementFields value={r} onChange={setRep} accounts={(bank.data ?? []).filter((a) => !a.branchId || a.branchId === loan.branchId)} />
        </>
      )}
    </Modal>
  );
}
