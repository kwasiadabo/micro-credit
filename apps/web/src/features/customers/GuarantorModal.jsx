import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { Button, Field, Input, Modal } from '../../components/ui.jsx';

const blank = { name: '', phone: '', relationship: '', idNumber: '', occupation: '', address: '' };

/**
 * Add a guarantor to a customer's record (customer page, and the new loan application when the product needs one).
 * `onSaved` gets the new guarantor, so the caller can choose it straight away.
 */
export default function GuarantorModal({ open, customerId, customerName, required = false, onClose, onSaved }) {
  const [g, setG] = useState(blank);
  const act = useAction((b) => api.post(`/customers/${customerId}/guarantors`, b), {
    success: (saved) => `Guarantor ${saved.name} added${customerName ? ` to ${customerName}` : ''}`,
    invalidate: ['customer'],
    onSuccess: (saved) => {
      setG(blank);
      onSaved?.(saved);
      onClose();
    },
  });
  const f = (k) => ({ value: g[k], onChange: (e) => setG({ ...g, [k]: e.target.value }) });
  const body = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.trim() || (k === 'name' || k === 'phone' ? '' : null)]));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={customerName ? `Add guarantor for ${customerName}` : 'Add guarantor'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={g.name.trim().length < 2 || g.phone.trim().length < 7} onClick={() => act.mutate(body)}>Save guarantor</Button></>}
    >
      {required && <p className="mb-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900">This product needs a guarantor. The guarantor is kept on the customer's record, so later loans can use them too.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name *"><Input autoFocus {...f('name')} /></Field>
        <Field label="Phone *"><Input inputMode="tel" {...f('phone')} /></Field>
        <Field label="Relationship"><Input placeholder="e.g. brother, employer" {...f('relationship')} /></Field>
        <Field label="ID number"><Input placeholder="Ghana Card" {...f('idNumber')} /></Field>
        <Field label="Occupation"><Input {...f('occupation')} /></Field>
        <Field label="Address"><Input {...f('address')} /></Field>
      </div>
    </Modal>
  );
}
