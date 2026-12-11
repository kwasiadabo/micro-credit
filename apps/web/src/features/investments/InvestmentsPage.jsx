import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useBankAccounts, bankLabel } from '../../lib/lookups.js';
import { date, money, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, Modal, PageHeader, Pagination, Select, Table, Tabs, Textarea, pageStart } from '../../components/ui.jsx';
import { FREQ, INSTRUCTION, InvestmentStatus, METHOD, MONEY_METHODS } from './common.jsx';

const TABS = [
  { value: 'ACTIVE', label: 'Running' },
  { value: 'PENDING', label: 'Awaiting approval' },
  { value: 'EARLY', label: 'Early closing asked' },
  { value: 'CHANGE', label: 'Instruction changes' },
  { value: 'PAYOUT_DUE', label: 'Awaiting payout' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'ALL', label: 'All' },
];

export default function InvestmentsPage() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [tab, setTab] = useState('ACTIVE');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const params = { q: q || undefined, page, ...(tab === 'EARLY' ? { earlyClosePending: 'true' } : tab === 'CHANGE' ? { changePending: 'true' } : tab !== 'ALL' ? { status: tab } : {}) };
  const { data, isLoading } = useList('investments', '/investments', params);
  const summary = useApi('investment-summary', '/investments/summary');
  const [open, setOpen] = useState(false);
  const s = summary.data;
  return (
    <>
      <PageHeader title="Investments" subtitle="Investors' money placed for a fixed term. A new investment starts once someone other than the person who captured it approves it." actions={can('investments.capture') && <Button icon={Plus} onClick={() => setOpen(true)}>New investment</Button>} />
      {s && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Tile label="Funds held" value={money(s.fundsHeld)} />
          <Tile label="Awaiting approval" value={s.pendingApproval} onClick={() => setTab('PENDING')} warn={s.pendingApproval > 0} />
          <Tile label="Early closings / changes asked" value={`${s.earlyClosePending} / ${s.changePending}`} onClick={() => setTab(s.changePending && !s.earlyClosePending ? 'CHANGE' : 'EARLY')} warn={s.earlyClosePending + s.changePending > 0} />
          <Tile label="Payouts due" value={`${s.payoutsDue}${s.payoutsOverdue ? ` (${s.payoutsOverdue} overdue)` : ''}`} sub={money(s.payoutsAmount)} onClick={() => nav('/investments/payouts')} warn={s.payoutsOverdue > 0} />
        </div>
      )}
      <Tabs value={tab} onChange={(t) => { setTab(t); setPage(1); }} tabs={TABS} />
      <Card bodyClassName="p-0">
        <div className="border-b border-slate-100 p-3">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Investment no., investor name, phone" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search investments" />
          </div>
        </div>
        {isLoading ? <Loading /> : (
          <>
            <Table
              rows={data?.data}
              startIndex={pageStart(data?.meta)}
              onRowClick={(i) => nav(`/investments/${i.id}`)}
              columns={[
                { key: 'no', label: 'Investment', render: (i) => <span className="font-mono text-xs">{i.investmentNo}</span> },
                { key: 'inv', label: 'Investor', primary: true, render: (i) => <span>{i.investor?.name}<span className="block text-xs text-slate-500">{i.product?.name}</span></span> },
                { key: 'amt', label: 'Amount', align: 'right', emphasis: true, render: (i) => money(i.amount) },
                { key: 'rate', label: 'Rate', align: 'right', render: (i) => `${Number(i.ratePct)}%` },
                { key: 'term', label: 'Term', render: (i) => `${i.termMonths} mo · ${FREQ[i.payoutFrequency].toLowerCase()}` },
                { key: 'mat', label: 'Matures', render: (i) => date(i.maturityDate) },
                { key: 'earned', label: 'Earned to date', align: 'right', render: (i) => money(i.earnedToDate) },
                { key: 's', label: 'Status', render: (i) => <InvestmentStatus inv={i} /> },
              ]}
              empty={<p className="py-10 text-center text-sm text-slate-500">No investments here.</p>}
            />
            <Pagination meta={data?.meta} onPage={setPage} />
          </>
        )}
      </Card>
      {open && <NewInvestmentModal onClose={() => setOpen(false)} onSaved={(i) => nav(`/investments/${i.id}`)} />}
    </>
  );
}

function Tile({ label, value, sub, onClick, warn }) {
  const El = onClick ? 'button' : 'div';
  return (
    <El type={onClick ? 'button' : undefined} onClick={onClick} className={`rounded-xl bg-white p-4 text-left ring-1 ${warn ? 'ring-amber-300' : 'ring-slate-200'} ${onClick ? 'hover:ring-brand-300' : ''}`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-lg font-semibold ${warn ? 'text-amber-700' : 'text-slate-900'}`}>{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </El>
  );
}

function InvestorPicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const { data } = useList('investors', '/investments/investors', { q, status: 'ACTIVE', pageSize: 8 }, { enabled: q.trim().length >= 2 });
  if (value) return <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm"><span><b>{value.name}</b> <span className="text-slate-500">{value.investorNo}</span></span><Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button></div>;
  return (
    <div>
      <Input placeholder="Type the investor's name, number or phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find investor" />
      {q.trim().length >= 2 && (
        <ul className="mt-1 max-h-48 overflow-auto rounded-lg border border-slate-200 text-sm">
          {(data?.data ?? []).map((i) => <li key={i.id}><button type="button" className="w-full px-3 py-2 text-left hover:bg-slate-50" onClick={() => onChange(i)}>{i.name} <span className="text-slate-500">{i.investorNo} · {i.phone}</span></button></li>)}
          {data && !data.data.length && <li className="px-3 py-2 text-slate-500">No investor found: register them first.</li>}
        </ul>
      )}
    </div>
  );
}

/** Capture an investment: the money received, the term and how interest is paid; shows what it will earn. */
export function NewInvestmentModal({ investor: fixed, onClose, onSaved }) {
  const { can } = useAuth();
  const products = useApi('investment-products', '/investments/products');
  const banks = useBankAccounts();
  const [investor, setInvestor] = useState(fixed ?? null);
  const [f, setF] = useState({ productId: '', termMonths: '', amount: '', payoutFrequency: '', maturityInstruction: 'PAYOUT', fundedBy: 'CASH', bankAccountId: '', reference: '', receivedDate: todayIso(), notes: '', ratePct: '', rateReason: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const active = (products.data ?? []).filter((p) => p.active);
  const p = active.find((x) => String(x.id) === f.productId);
  const options = p ? p.payoutOptions.split(',').filter((o) => o !== 'QUARTERLY' || Number(f.termMonths || 99) >= 3) : [];
  // The rate: the product's for the term unless a different one is agreed with the investor (with a reason).
  const standard = p && f.termMonths ? Number((p.terms ?? []).find((t) => String(t.months) === f.termMonths)?.ratePct) : null;
  const rate = f.ratePct === '' ? standard : Number(f.ratePct);
  const agreed = standard != null && f.ratePct !== '' && Number.isFinite(rate) && rate !== standard;
  const overCap = agreed && p?.maxRatePct != null && rate > Number(p.maxRatePct);
  const rateOk = !agreed || (f.rateReason.trim().length >= 3 && !overCap && rate >= 0);
  const ready = investor && p && f.termMonths && Number(f.amount) > 0 && f.payoutFrequency && Number.isFinite(rate);
  const preview = useApi('investment-preview', '/investments/preview', ready ? { productId: p.id, termMonths: f.termMonths, amount: f.amount, payoutFrequency: f.payoutFrequency, startDate: f.receivedDate, investorId: investor.id, ratePct: agreed ? rate : undefined } : undefined, { enabled: !!ready && !overCap });
  const pv = preview.data;
  const save = useAction(() => api.post('/investments', { investorId: investor.id, productId: p.id, termMonths: Number(f.termMonths), amount: f.amount, payoutFrequency: f.payoutFrequency, maturityInstruction: f.maturityInstruction, fundedBy: f.fundedBy, bankAccountId: f.bankAccountId ? Number(f.bankAccountId) : null, reference: f.reference || null, receivedDate: f.receivedDate, notes: f.notes || null, ...(agreed && { ratePct: rate, rateReason: f.rateReason }) }), {
    success: (r) => `${r.investmentNo} captured (receipt ${r.receiptNo}). It starts once approved.`,
    invalidate: ['investments', 'investor', 'investment-summary', 'investors'],
    onSuccess: (r) => { onClose(); onSaved?.(r); },
  });
  const needBank = f.fundedBy === 'BANK_TRANSFER' || f.fundedBy === 'CHEQUE';
  return (
    <Modal open onClose={onClose} wide title="New investment" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!ready || !rateOk || (needBank && !f.bankAccountId)} onClick={() => save.mutate()}>Capture {f.amount ? money(Math.round(Number(f.amount) * 100)) : ''}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Investor *" className="sm:col-span-3">{fixed ? <p className="text-sm font-medium">{fixed.name} <span className="text-slate-500">{fixed.investorNo}</span></p> : <InvestorPicker value={investor} onChange={setInvestor} />}</Field>
        <Field label="Product *"><Select value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value, termMonths: '', payoutFrequency: '' })} placeholder={active.length ? 'Choose' : 'No active products'} options={active.map((x) => ({ value: String(x.id), label: x.name }))} /></Field>
        <Field label="Term *"><Select value={f.termMonths} onChange={(e) => setF({ ...f, termMonths: e.target.value, ratePct: '', rateReason: '' })} placeholder={p ? 'Choose' : 'Choose a product'} disabled={!p} options={(p?.terms ?? []).map((t) => ({ value: String(t.months), label: `${t.months} months — ${Number(t.ratePct)}% a year` }))} /></Field>
        <Field label="Amount (GH₵) *" hint={p ? `${money(p.minAmount)}${p.maxAmount ? ` to ${money(p.maxAmount)}` : ' or more'}` : undefined}><Input inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Rate (% a year) *" hint={standard == null ? 'Choose the term' : agreed ? `Standard ${standard}%${p.maxRatePct != null ? ` · at most ${Number(p.maxRatePct)}%` : ''}` : `Standard for the term${p.maxRatePct != null ? ` · up to ${Number(p.maxRatePct)}% if agreed` : '; change it if agreed'}`}>
          <Input inputMode="decimal" value={f.ratePct === '' && standard != null ? String(standard) : f.ratePct} onChange={(e) => setF({ ...f, ratePct: e.target.value })} disabled={standard == null} aria-label="Rate (% a year)" />
        </Field>
        {agreed && <Field label="Why this rate was agreed *" className="sm:col-span-2" error={overCap ? `${p.name} allows at most ${Number(p.maxRatePct)}% a year` : undefined}><Input value={f.rateReason} onChange={set('rateReason')} placeholder="e.g. large amount, long-standing investor, approved by the MD" /></Field>}
        <Field label="Interest paid *"><Select value={f.payoutFrequency} onChange={set('payoutFrequency')} placeholder="Choose" disabled={!p} options={options.map((o) => ({ value: o, label: FREQ[o] }))} /></Field>
        <Field label="At maturity" className="sm:col-span-2"><Select value={f.maturityInstruction} onChange={set('maturityInstruction')} options={Object.entries(INSTRUCTION).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Money received by *"><Select value={f.fundedBy} onChange={set('fundedBy')} options={MONEY_METHODS.map((m) => ({ value: m, label: METHOD[m] }))} /></Field>
        {needBank && <Field label="Into bank account *"><Select value={f.bankAccountId} onChange={set('bankAccountId')} placeholder="Choose" options={(banks.data ?? []).map((b) => ({ value: String(b.id), label: bankLabel(b) }))} /></Field>}
        <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="MoMo / transfer / cheque ref." /></Field>
        <Field label="Date received" hint={can('transactions.backdate') ? undefined : 'Up to 3 days back'}><Input type="date" max={todayIso()} value={f.receivedDate} onChange={set('receivedDate')} /></Field>
        <Field label="Notes" className="sm:col-span-3"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
      {pv && (
        <div className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-900 ring-1 ring-brand-100">
          <p><b>{pv.ratePct}% a year</b> from {date(f.receivedDate)} to <b>{date(pv.maturityDate)}</b>: interest {money(pv.interest)}, tax withheld {pv.whtPct ? `${money(pv.wht)} (${pv.whtPct}%)` : 'none (exempt)'}, the investor receives <b>{money(pv.interest - pv.wht)}</b> in interest{pv.rows.length > 1 ? ` over ${pv.rows.length} payments (${money(pv.rows[0].net)} the first)` : ' at maturity'}.</p>
          {agreed && <p className="mt-1 font-medium">Agreed rate: {rate}% a year instead of the standard {standard}%. The approver sees both and your reason.</p>}
          {p && <p className="mt-1 text-xs">Closed early: interest for the days held at {Math.min(Number(p.earlyRatePct), rate)}% a year instead; interest already paid above that is taken off what is returned.</p>}
        </div>
      )}
    </Modal>
  );
}
