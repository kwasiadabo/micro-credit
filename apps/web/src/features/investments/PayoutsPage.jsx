import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileDown, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { useBankAccounts, bankLabel } from '../../lib/lookups.js';
import { date, dateDay, money, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs } from '../../components/ui.jsx';
import { KIND, METHOD, MONEY_METHODS, PaymentStatus, payoutDetails } from './common.jsx';

/** Interest and payouts due to investors, oldest first; a cashier pays each and records how. */
export default function PayoutsPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState('DUE');
  const [q, setQ] = useState('');
  const { data, isLoading } = useApi('investment-payouts', '/investments/payouts', { status: tab, q: q || undefined });
  const [paying, setPaying] = useState(null);
  const today = todayIso();
  const rows = data ?? [];
  const total = rows.reduce((t, p) => t + p.net, 0);
  return (
    <>
      <PageHeader title="Investment payouts" subtitle="Interest, maturities and early closings due to investors. Pay each one the way the investor is paid, then record it: the investor gets a text and the payment advice prints from here." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'DUE', label: 'Due' }, { value: 'PAID', label: 'Paid' }]} />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3 text-sm">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Investor or investment no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search payouts" />
          </div>
          <span className="text-slate-600"><b>{rows.length}</b> {tab === 'DUE' ? 'due' : 'paid'} · {money(total)}</span>
        </div>
        {isLoading ? <Loading /> : (
          <Table
            rows={rows}
            columns={[
              { key: 'due', label: tab === 'DUE' ? 'Due' : 'Paid', render: (p) => (tab === 'DUE' ? dateDay(p.dueDate) : date(p.paidDate)) },
              { key: 'inv', label: 'Investor', primary: true, render: (p) => <span>{p.investment.investor.name}<span className="block text-xs text-slate-500"><Link to={`/investments/${p.investment.id}`} className="font-mono text-brand-700" onClick={(e) => e.stopPropagation()}>{p.investment.investmentNo}</Link> · {payoutDetails(p.investment.investor)}</span></span> },
              { key: 'kind', label: 'Payment', render: (p) => KIND[p.kind] },
              { key: 'int', label: 'Interest', align: 'right', render: (p) => money(p.interest) },
              { key: 'wht', label: 'Tax', align: 'right', render: (p) => money(p.wht) },
              { key: 'prin', label: 'Principal', align: 'right', render: (p) => (p.principal ? money(p.principal) : '—') },
              { key: 'net', label: 'To pay', align: 'right', emphasis: true, render: (p) => money(p.net) },
              { key: 's', label: 'Status', render: (p) => (tab === 'PAID' ? <span className="text-xs">{METHOD[p.method]} · {p.adviceNo}</span> : <PaymentStatus p={p} today={today} />) },
              {
                key: 'a', label: '', align: 'right',
                render: (p) => (tab === 'DUE'
                  ? can('investments.pay') && <Button size="sm" onClick={() => setPaying(p)}>Pay</Button>
                  : <Button size="sm" variant="ghost" icon={FileDown} onClick={() => api.file(`/investments/payments/${p.id}/advice`)}>Advice</Button>),
              },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">{tab === 'DUE' ? 'Nothing is due to investors.' : 'No payments yet.'}</p>}
          />
        )}
      </Card>
      {paying && <PayModal payment={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

/** Record a payment to an investor. */
export function PayModal({ payment: p, investor, investmentNo, onClose }) {
  const banks = useBankAccounts();
  const who = investor ?? p.investment?.investor;
  const [f, setF] = useState({ method: who?.payoutMethod ?? 'CASH', bankAccountId: '', reference: '', paidDate: todayIso() });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const needBank = f.method === 'BANK_TRANSFER' || f.method === 'CHEQUE';
  const act = useAction(() => api.post(`/investments/payments/${p.id}/pay`, { ...f, bankAccountId: f.bankAccountId ? Number(f.bankAccountId) : null, reference: f.reference || null }), {
    success: (r) => `${money(r.net)} paid (advice ${r.adviceNo})`,
    invalidate: ['investment-payouts', 'investment', 'investments', 'investment-summary', 'investor'],
    onSuccess: (r) => { onClose(); api.file(`/investments/payments/${r.id}/advice`); },
  });
  return (
    <Modal open onClose={onClose} title={`Pay ${who?.name ?? ''} — ${investmentNo ?? p.investment?.investmentNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={needBank && !f.bankAccountId} onClick={() => act.mutate()}>Paid {money(p.net)}</Button></>}>
      <dl className="mb-3 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
        <div className="flex justify-between px-3 py-2"><dt>{KIND[p.kind]}{p.periodFrom ? ` ${date(p.periodFrom)} – ${date(p.periodTo)}` : ''}</dt><dd className="tabular-nums">{p.interest < 0 ? 'interest overpaid' : ''}</dd></div>
        <div className="flex justify-between px-3 py-2"><dt>Interest (gross)</dt><dd className="tabular-nums">{money(p.interest)}</dd></div>
        <div className="flex justify-between px-3 py-2"><dt>Withholding tax</dt><dd className="tabular-nums">−{money(p.wht)}</dd></div>
        {p.principal > 0 && <div className="flex justify-between px-3 py-2"><dt>Principal returned</dt><dd className="tabular-nums">{money(p.principal)}</dd></div>}
        <div className="flex justify-between bg-slate-50 px-3 py-2 font-semibold"><dt>Pay the investor</dt><dd className="tabular-nums">{money(p.net)}</dd></div>
      </dl>
      {who && payoutDetails(who) && <p className="mb-3 text-sm text-slate-600">Usually paid by {METHOD[who.payoutMethod]?.toLowerCase()}: <b>{payoutDetails(who)}</b></p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Paid by"><Select value={f.method} onChange={set('method')} options={MONEY_METHODS.map((m) => ({ value: m, label: METHOD[m] }))} /></Field>
        {needBank && <Field label="From bank account *"><Select value={f.bankAccountId} onChange={set('bankAccountId')} placeholder="Choose" options={(banks.data ?? []).map((b) => ({ value: String(b.id), label: bankLabel(b) }))} /></Field>}
        <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="MoMo / transfer / cheque no." /></Field>
        <Field label="Date paid"><Input type="date" min={p.dueDate} max={todayIso()} value={f.paidDate} onChange={set('paidDate')} /></Field>
      </div>
    </Modal>
  );
}
