import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { bankLabel, useBankAccounts } from '../../lib/lookups.js';
import { date, fullName, humanize, money } from '../../lib/format.js';
import { CustomerPicker } from '../loans/NewLoanPage.jsx';
import { Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Stat, StatusBadge, Table } from '../../components/ui.jsx';

const METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE'];
const SOURCE_LABEL = { MOMO: 'MTN MoMo', COUNTER: 'At the counter', OTHER: 'Recorded later' };

/** Money customers paid beyond what they owed: held until refunded or moved to their savings. */
export default function OverpaymentsPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState('HELD');
  const [open, setOpen] = useState(null);
  const [recording, setRecording] = useState(false);
  const { data, isLoading } = useApi('overpayments', '/overpayments', { status: status || undefined });
  return (
    <div>
      <PageHeader title="Overpayments" subtitle="Money received beyond what customers owed: held for them until it is refunded or moved to their collateral." actions={can('repayments.post') && <Button onClick={() => setRecording(true)}>Record overpayment</Button>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Stat label="Held for customers" value={money(data?.heldAmount ?? 0)} />
        <Stat label="Overpayments held" value={data?.held ?? 0} />
      </div>
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'HELD', label: 'Held' }, { value: 'REFUNDED', label: 'Refunded' }, { value: 'TO_SAVINGS', label: 'Moved to collateral' }, { value: 'REVERSED', label: 'Reversed with its payment' }, { value: '', label: 'All' }]} />
        </div>
        {isLoading ? <Loading /> : (
          <Table
            rows={data?.rows}
            onRowClick={can('refunds.manage') ? (o) => o.status === 'HELD' && setOpen(o) : undefined}
            columns={[
              { key: 'no', label: 'Number', render: (o) => <span className="font-mono text-xs">{o.overpaymentNo}<span className="block font-sans text-slate-500">{date(o.receivedDate)}</span></span> },
              { key: 'customer', label: 'Customer', primary: true, render: (o) => <span>{o.customer ? <Link to={`/customers/${o.customer.id}`} className="link" onClick={(e) => e.stopPropagation()}>{fullName(o.customer)}</Link> : '—'}<span className="block text-xs text-slate-500">{o.customer?.customerNo}{o.loan ? ` · ${o.loan.loanNo}` : ''}</span></span> },
              { key: 'how', label: 'Received', render: (o) => <span className="text-sm">{humanize(o.method)}<span className="block text-xs text-slate-500">{SOURCE_LABEL[o.source]}{o.reference ? ` · ${o.reference}` : ''}</span></span> },
              { key: 'amount', label: 'Amount', align: 'right', render: (o) => <span className="tabular-nums">{money(o.amount)}</span> },
              { key: 'status', label: 'Status', render: (o) => <span><StatusBadge status={o.status} />{o.settledAt && <span className="block text-xs text-slate-500">{o.settler?.name} · {date(o.settledAt)}</span>}</span> },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No overpayments here.</p>}
          />
        )}
      </Card>
      {open && <SettleModal overpayment={open} onClose={() => setOpen(null)} />}
      {recording && <RecordModal onClose={() => setRecording(false)} />}
    </div>
  );
}

function SettleModal({ overpayment: o, onClose }) {
  const banks = useBankAccounts();
  const [f, setF] = useState({ method: 'CASH', bankAccountId: '', reference: '', notes: '' });
  const opts = { invalidate: ['overpayments', 'accounts', 'customer'], onSuccess: onClose };
  const refund = useAction(() => api.post(`/overpayments/${o.id}/refund`, { ...f, bankAccountId: f.bankAccountId ? Number(f.bankAccountId) : null }), { success: 'Overpayment refunded', ...opts });
  const toSavings = useAction(() => api.post(`/overpayments/${o.id}/to-savings`, { notes: f.notes || null }), { success: 'Moved to the customer\'s collateral', ...opts });
  const bank = ['BANK_TRANSFER', 'CHEQUE'].includes(f.method);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Overpayment ${o.overpaymentNo}: ${money(o.amount)}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="secondary" loading={toSavings.isPending} onClick={() => toSavings.mutate()}>Move to collateral</Button><Button loading={refund.isPending} disabled={bank && !f.bankAccountId} onClick={() => refund.mutate()}>Refund</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">{o.customer ? fullName(o.customer) : 'The customer'} paid {money(o.amount)} more than they owed ({SOURCE_LABEL[o.source].toLowerCase()}, {date(o.receivedDate)}). Pay it back, or put it in their collateral account. You can&apos;t settle one you recorded yourself.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Refund by"><Select value={f.method} onChange={set('method')} options={METHODS.map((m) => ({ value: m, label: humanize(m) }))} /></Field>
        {bank && <Field label="From company account *"><Select value={f.bankAccountId} onChange={set('bankAccountId')} placeholder="Choose" options={(banks.data ?? []).map((b) => ({ value: b.id, label: bankLabel(b) }))} /></Field>}
        <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="e.g. MoMo transaction ID, cheque number" /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}

/** Money found later to have been paid beyond what was owed (e.g. a transfer paid twice). */
function RecordModal({ onClose }) {
  const banks = useBankAccounts();
  const [customer, setCustomer] = useState(null);
  const [f, setF] = useState({ amount: '', method: 'BANK_TRANSFER', bankAccountId: '', reference: '', notes: '' });
  const save = useAction(() => api.post('/overpayments', { ...f, customerId: customer.id, bankAccountId: f.bankAccountId ? Number(f.bankAccountId) : null }), { success: (o) => `Overpayment ${o.overpaymentNo} recorded`, invalidate: ['overpayments'], onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title="Record overpayment" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!customer || !f.amount || f.notes.trim().length < 5} onClick={() => save.mutate()}>Record</Button></>}>
      <p className="mb-3 text-sm text-slate-600">For money a customer paid beyond what they owed that wasn&apos;t caught when it came in, such as a transfer paid twice. It is held for them until someone else refunds it or moves it to their collateral.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Customer *" className="sm:col-span-2"><CustomerPicker value={customer} onChange={setCustomer} autoFocus={false} /></Field>
        <Field label="Amount (GH₵) *"><Input inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Received by"><Select value={f.method} onChange={set('method')} options={METHODS.map((m) => ({ value: m, label: humanize(m) }))} /></Field>
        {['BANK_TRANSFER', 'CHEQUE'].includes(f.method) && <Field label="Into company account"><Select value={f.bankAccountId} onChange={set('bankAccountId')} placeholder="Not matched yet" options={(banks.data ?? []).map((b) => ({ value: b.id, label: bankLabel(b) }))} /></Field>}
        <Field label="Reference"><Input value={f.reference} onChange={set('reference')} /></Field>
        <Field label="Where it came from *" className="sm:col-span-2"><Input value={f.notes} onChange={set('notes')} placeholder="e.g. Paid the March instalment twice by transfer" /></Field>
      </div>
    </Modal>
  );
}
