import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, CheckCheck, Search } from 'lucide-react';
import { useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBankAccounts, toOptions } from '../../lib/lookups.js';
import { date, fullName, money } from '../../lib/format.js';
import { Button, Card, Field, Input, PageHeader, Pagination, Select, Stat, Table, Tabs, pageStart } from '../../components/ui.jsx';
import { CancelChequeModal, ChequeBadge, ClearChequesModal } from './ChequeModals.jsx';

const plural = (n) => `${n} cheque${n === 1 ? '' : 's'}`;

export default function ChequesPage() {
  const { can } = useAuth();
  const bank = useBankAccounts('');
  const [p, setP] = useState({ page: 1, status: 'ISSUED', q: '', bankAccountId: '', from: '', to: '' });
  const { data } = useList('cheques', '/cheques', p);
  const [selected, setSelected] = useState(new Set());
  const [clearing, setClearing] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const set = (k) => (e) => {
    setSelected(new Set());
    setP((x) => ({ ...x, [k]: e?.target ? e.target.value : e, page: 1 }));
  };
  const rows = data?.data ?? [];
  const issued = rows.filter((c) => c.status === 'ISSUED');
  const t = data?.meta.totals;
  const toggle = (id) => setSelected((s) => {
    const n = new Set(s);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const canClear = can('cheques.clear');

  return (
    <>
      <PageHeader
        title="Cheque register"
        subtitle="Disbursement cheques and whether they have cleared"
        actions={canClear && selected.size > 0 && <Button variant="success" icon={CheckCheck} onClick={() => setClearing(rows.filter((c) => selected.has(c.id)))}>Mark {selected.size} cleared</Button>}
      />
      {t && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Issued — not yet cleared" value={money(t.ISSUED.amount)} sub={plural(t.ISSUED.count)} />
          <Stat label="Cleared" value={money(t.CLEARED.amount)} sub={plural(t.CLEARED.count)} tone="green" />
          <Stat label="Cancelled" value={money(t.CANCELLED.amount)} sub={plural(t.CANCELLED.count)} />
        </div>
      )}
      <Tabs
        value={p.status}
        onChange={set('status')}
        tabs={[
          { value: 'ISSUED', label: 'Issued', count: t?.ISSUED.count },
          { value: 'CLEARED', label: 'Cleared', count: t?.CLEARED.count },
          { value: 'CANCELLED', label: 'Cancelled', count: t?.CANCELLED.count },
          { value: '', label: 'All' },
        ]}
      />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Cheque no., payee or loan no." value={p.q} onChange={set('q')} />
          </div>
          <Field label="Bank account"><Select className="w-56" value={p.bankAccountId} onChange={set('bankAccountId')} placeholder="All bank accounts" options={toOptions(bank.data, (b) => `${b.bankName} — ${b.accountNumber}`)} /></Field>
          <Field label="Cheque date from"><Input type="date" value={p.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={p.to} onChange={set('to')} /></Field>
        </div>
        <Table
          rows={rows}
          startIndex={pageStart(data?.meta)}
          columns={[
            ...(canClear && issued.length
              ? [{
                  key: 'sel',
                  label: (
                    <input
                      type="checkbox"
                      aria-label="Select all issued cheques"
                      className="size-4 rounded border-slate-300"
                      checked={issued.length > 0 && issued.every((c) => selected.has(c.id))}
                      onChange={(e) => setSelected(e.target.checked ? new Set(issued.map((c) => c.id)) : new Set())}
                    />
                  ),
                  render: (c) => c.status === 'ISSUED' && <input type="checkbox" aria-label={`Select cheque ${c.chequeNumber}`} className="size-4 rounded border-slate-300" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />,
                }]
              : []),
            { key: 'chequeNumber', label: 'Cheque no.', render: (c) => <span className="font-mono text-xs font-medium">{c.chequeNumber}</span> },
            { key: 'chequeDate', label: 'Date', render: (c) => date(c.chequeDate) },
            { key: 'payeeName', label: 'Payee', primary: true, render: (c) => <span className="font-medium">{c.payeeName}</span> },
            { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (c) => money(c.amount) },
            { key: 'bank', label: 'Drawn on', render: (c) => <span className="text-xs">{c.bankAccount.bankName} · {c.bankAccount.accountNumber}</span> },
            { key: 'loan', label: 'Loan', render: (c) => <Link className="font-mono text-xs text-brand-600 hover:underline" to={`/loans/${c.loan.id}`}>{c.loan.loanNo}</Link> },
            { key: 'customer', label: 'Customer', render: (c) => fullName(c.loan.customer) },
            { key: 'status', label: 'Status', render: (c) => <ChequeBadge status={c.status} /> },
            {
              key: 'when',
              label: 'Cleared / cancelled',
              render: (c) =>
                c.status === 'ISSUED' ? '—' : (
                  <span className="text-xs text-slate-500" title={c.cancelReason ?? ''}>
                    {date(c.clearedDate ?? c.cancelledDate)} · {c.statusUser?.name}
                    {c.cancelReason && <span className="block max-w-56 truncate">{c.cancelReason}</span>}
                  </span>
                ),
            },
            {
              key: 'a',
              label: '',
              align: 'right',
              render: (c) =>
                c.status === 'ISSUED' && (
                  <span className="inline-flex gap-1">
                    {canClear && <Button size="sm" variant="secondary" icon={CheckCheck} onClick={() => setClearing([c])}>Clear</Button>}
                    {can('cheques.cancel') && <Button size="sm" variant="ghost" icon={Ban} onClick={() => setCancelling(c)}>Cancel</Button>}
                  </span>
                ),
            },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No cheques match these filters.</p>}
        />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
      <ClearChequesModal cheques={clearing} onClose={() => setClearing(null)} onDone={() => setSelected(new Set())} />
      <CancelChequeModal cheque={cancelling} onClose={() => setCancelling(null)} />
    </>
  );
}
