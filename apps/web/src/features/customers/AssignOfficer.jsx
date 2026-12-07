import { useState } from 'react';
import { UserCheck, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { useOfficers } from '../../lib/lookups.js';
import { Button, Field, Input, Modal, Select } from '../../components/ui.jsx';

/**
 * The bar shown while customers are ticked on the list, and the dialog that gives them all one loan officer.
 * `picked` maps customer id → { name, branchId, branch }.
 */
export default function AssignOfficerBar({ picked, onClear, onDone, extra }) {
  const [open, setOpen] = useState(false);
  const n = picked.size;
  if (!n) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50/60 px-3 py-2 text-sm">
        <span className="font-medium text-brand-900">{n} customer{n === 1 ? '' : 's'} selected</span>
        {extra}
        <Button size="sm" icon={UserCheck} onClick={() => setOpen(true)}>Assign officer</Button>
        <Button size="sm" variant="ghost" icon={X} onClick={onClear}>Clear</Button>
      </div>
      <AssignOfficerModal open={open} picked={picked} onClose={() => setOpen(false)} onDone={() => { setOpen(false); onDone(); }} />
    </>
  );
}

function AssignOfficerModal({ open, picked, onClose, onDone }) {
  const rows = [...picked.values()];
  const branchIds = [...new Set(rows.map((r) => r.branchId))];
  // Officers of the customers' branch (when they share one); otherwise all, and the server explains any mismatch.
  const officers = useOfficers(branchIds.length === 1 ? branchIds[0] : undefined);
  const [f, setF] = useState({ officerId: '', moveLoans: true, reason: '' });
  const act = useAction(
    () => api.post('/customers/assign-officer', { customerIds: [...picked.keys()], officerId: Number(f.officerId), moveLoans: f.moveLoans, reason: f.reason || null }),
    {
      success: (r) => `${r.assigned} customer${r.assigned === 1 ? '' : 's'} assigned to ${r.officer.name}${r.loansMoved ? `; ${r.loansMoved} open loan${r.loansMoved === 1 ? '' : 's'} moved` : ''}${r.alreadyAssigned ? ` (${r.alreadyAssigned} already theirs)` : ''}`,
      invalidate: ['customers', 'customer', 'loans', 'loan', 'nav-customers', 'collections', 'followup'],
      onSuccess: () => { setF({ officerId: '', moveLoans: true, reason: '' }); onDone(); },
    },
  );
  const names = rows.slice(0, 6).map((r) => r.name).join(', ') + (rows.length > 6 ? ` and ${rows.length - 6} more` : '');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign ${rows.length} customer${rows.length === 1 ? '' : 's'} to a loan officer`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!f.officerId} onClick={() => act.mutate()}>Assign</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">{names}.</p>
      {branchIds.length > 1 && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">These customers are in {branchIds.length} branches. An officer can only take customers of their own branch.</p>}
      <div className="space-y-3">
        <Field label="Loan officer *">
          <Select value={f.officerId} onChange={(e) => setF({ ...f, officerId: e.target.value })} placeholder="Choose an officer" options={(officers.data ?? []).map((o) => ({ value: o.id, label: o.branch?.name && branchIds.length !== 1 ? `${o.name} — ${o.branch.name}` : o.name }))} />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.moveLoans} onChange={(e) => setF({ ...f, moveLoans: e.target.checked })} />
          <span><b>Move their open loans too</b> — applications, approved and running loans go to the new officer, so collections, arrears and follow-up are theirs. Closed loans keep the officer who handled them.</span>
        </label>
        <Field label="Reason" hint="Optional; kept in the audit log"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Ama has left; Kofi takes over Makola market" /></Field>
      </div>
    </Modal>
  );
}
