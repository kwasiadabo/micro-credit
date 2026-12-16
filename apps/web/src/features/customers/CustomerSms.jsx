import { useState } from 'react';
import { MessageSquare, MessageSquareOff } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { dateTime } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Modal } from '../../components/ui.jsx';

const REASONS = ['Asked at the branch', 'Asked by phone', 'Asked the loan officer'];

/** The customer's own choice about text messages: staff switch them off or back on when the customer asks. */
export default function TextMessagesCard({ customer: c }) {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const on = !c.smsOptOut;
  const save = useAction(() => api.post(`/customers/${c.id}/sms`, { on: !on, reason }), {
    success: on ? 'Text messages switched off for this customer' : 'Text messages switched back on',
    invalidate: ['customer'],
    onSuccess: () => { setOpen(false); setReason(''); },
  });
  return (
    <Card
      title="Text messages"
      actions={can('customers.manage') && <Button size="sm" variant="secondary" icon={on ? MessageSquareOff : MessageSquare} onClick={() => setOpen(true)}>{on ? 'Switch off' : 'Switch on'}</Button>}
    >
      <p className="flex items-center gap-2 text-sm">
        {on ? <Badge tone="green">On</Badge> : <Badge tone="red">Off</Badge>}
        <span className="text-slate-600">{on ? 'Gets receipts, reminders and notices by SMS.' : 'Asked not to get text messages: none are sent.'}</span>
      </p>
      {c.smsChangedAt && (
        <p className="mt-2 text-xs text-slate-500">
          Switched {on ? 'on' : 'off'} by {c.smsChangedBy} on {dateTime(c.smsChangedAt)}{c.smsChangeReason ? ` — ${c.smsChangeReason}` : ''}
        </p>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={on ? 'Stop text messages to this customer?' : 'Send text messages to this customer again?'}
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant={on ? 'danger' : 'primary'} loading={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate()}>{on ? 'Switch off' : 'Switch on'}</Button></>}
      >
        <p className="mb-3 text-sm text-slate-600">
          {on
            ? 'Do this only when the customer asks. They will get no receipts, payment reminders, arrears notices or broadcasts by SMS until switched back on.'
            : 'Do this only when the customer asks to get text messages again.'}
        </p>
        <Field label="How did the customer ask?">
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Asked at the branch" list="sms-reasons" autoFocus />
          <datalist id="sms-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
      </Modal>
    </Card>
  );
}
