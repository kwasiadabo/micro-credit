import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Save } from 'lucide-react';
import { FEATURES, OFFERED_SAVINGS_KINDS, codeFromName } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime, fullName, humanize, money, moneyPlain, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, Tabs, Textarea } from '../../components/ui.jsx';
import { CustomerPicker } from '../loans/NewLoanPage.jsx';

const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
const KIND_LABEL = { SAVINGS: 'Collateral', FIXED_DEPOSIT: 'Fixed deposit', SUSU: 'Susu' };

// --- Fixed deposits ----------------------------------------------------------------------------------
function FixedDeposits() {
  const { can } = useAuth();
  const [status, setStatus] = useState('ACTIVE');
  const { data, isLoading } = useApi('fixed-deposits', '/savings/fixed-deposits', { status: status || undefined });
  const [open, setOpen] = useState(false);
  const [close, setClose] = useState(null);
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any status" options={['ACTIVE', 'PAID', 'BROKEN'].map((s) => ({ value: s, label: humanize(s) }))} />
        {FEATURES.fixedDeposits ? can('deposits.manage') && <Button className="ml-auto" icon={Plus} onClick={() => setOpen(true)}>New fixed deposit</Button> : <p className="text-xs text-slate-500">Fixed deposits are no longer offered. Pay out or break the ones still running.</p>}
      </div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data}
          columns={[
            { key: 'no', label: 'Deposit', render: (d) => <span className="font-mono text-xs">{d.depositNo}</span> },
            { key: 'c', label: 'Customer', primary: true, render: (d) => <Link to={`/customers/${d.customer.id}`} className="text-brand-700">{fullName(d.customer)}<span className="block text-xs text-slate-500">{d.product?.name}</span></Link> },
            { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (d) => money(d.amount) },
            { key: 'rate', label: 'Rate', align: 'right', render: (d) => `${Number(d.ratePct)}%` },
            { key: 'term', label: 'Term', render: (d) => `${d.termMonths} months` },
            { key: 'mat', label: 'Matures', render: (d) => <span className={d.status === 'ACTIVE' && d.maturityDate <= todayIso() ? 'font-semibold text-emerald-700' : ''}>{date(d.maturityDate)}</span> },
            { key: 'int', label: 'Interest', align: 'right', render: (d) => money(d.status === 'ACTIVE' ? d.interestAtMaturity : d.interestPaid) },
            { key: 's', label: 'Status', render: (d) => <StatusBadge status={d.status} /> },
            { key: 'a', label: '', align: 'right', render: (d) => d.status === 'ACTIVE' && can('deposits.manage') && <Button size="sm" variant="secondary" onClick={() => setClose(d)}>{d.maturityDate <= todayIso() ? 'Pay out' : 'Break'}</Button> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No fixed deposits.</p>}
        />
      )}
      {open && <NewDepositModal onClose={() => setOpen(false)} />}
      {close && <CloseDepositModal deposit={close} onClose={() => setClose(null)} />}
    </Card>
  );
}

function NewDepositModal({ onClose }) {
  const products = useApi('savings-products', '/savings/products');
  const banks = useApi('bank-accounts', '/bank-accounts');
  const [customer, setCustomer] = useState(null);
  const [f, setF] = useState({ productId: '', amount: '', termMonths: '', fundedFrom: 'CASH', bankAccountId: '' });
  const fds = (products.data ?? []).filter((p) => p.kind === 'FIXED_DEPOSIT' && p.active);
  const p = fds.find((x) => String(x.id) === String(f.productId));
  const terms = String(p?.terms ?? '').split(',').filter(Boolean);
  const amount = Number(f.amount) || 0;
  const estimate = p && f.termMonths ? (amount * Number(p.ratePct) * Number(f.termMonths)) / 1200 : null;
  const act = useAction(() => api.post('/savings/fixed-deposits', { customerId: customer.id, productId: Number(f.productId), amount: f.amount, termMonths: Number(f.termMonths), fundedFrom: f.fundedFrom, bankAccountId: f.bankAccountId ? Number(f.bankAccountId) : null }), { success: (d) => `Fixed deposit ${d.depositNo} opened`, invalidate: ['fixed-deposits'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} wide title="New fixed deposit" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!customer || !p || !amount || !f.termMonths} onClick={() => act.mutate()}>Open deposit</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Customer" className="sm:col-span-2"><CustomerPicker value={customer} onChange={setCustomer} /></Field>
        <Field label="Product"><Select value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value, termMonths: '' })} placeholder="Select" options={fds.map((x) => ({ value: x.id, label: `${x.name} — ${Number(x.ratePct)}% a year` }))} /></Field>
        <Field label="Term"><Select value={f.termMonths} onChange={(e) => setF({ ...f, termMonths: e.target.value })} placeholder="Select" options={terms.map((t) => ({ value: t, label: `${t} months` }))} /></Field>
        <Field label="Amount (GH₵)" hint={p?.minBalance ? `At least ${money(p.minBalance)}` : undefined}><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Paid with"><Select value={f.fundedFrom} onChange={(e) => setF({ ...f, fundedFrom: e.target.value })} options={[{ value: 'CASH', label: 'Cash' }, { value: 'SAVINGS', label: "The customer's collateral" }, { value: 'MOBILE_MONEY', label: 'Mobile money' }, { value: 'BANK_TRANSFER', label: 'Bank transfer' }]} /></Field>
        {f.fundedFrom === 'BANK_TRANSFER' && <Field label="Into bank account"><Select value={f.bankAccountId} onChange={(e) => setF({ ...f, bankAccountId: e.target.value })} placeholder="Select" options={(banks.data ?? []).map((b) => ({ value: b.id, label: `${b.bankName} ${b.accountNumber}` }))} /></Field>}
      </div>
      {estimate != null && <p className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900 ring-1 ring-brand-100">About {money(Math.round(estimate * 100))} interest at maturity (worked out on the exact days). Broken early: interest for the days held, less {Number(p.breakPenaltyPct)}% of it.</p>}
    </Modal>
  );
}

function CloseDepositModal({ deposit: d, onClose }) {
  const quote = useApi(`fd-quote-${d.id}`, `/savings/fixed-deposits/${d.id}/quote`);
  const [f, setF] = useState({ paidTo: 'SAVINGS', rollover: false });
  const act = useAction(() => api.post(`/savings/fixed-deposits/${d.id}/close`, f), { success: (r) => (r.rolledInto ? `Rolled over into ${r.rolledInto.depositNo}` : `Paid out ${money(r.quote.total)}`), invalidate: ['fixed-deposits'], onSuccess: onClose });
  const q = quote.data;
  return (
    <Modal open onClose={onClose} title={`${q?.matured ? 'Pay out' : 'Break'} ${d.depositNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!q} onClick={() => act.mutate()}>Confirm</Button></>}>
      {!q ? <Loading /> : (
        <>
          <dl className="mb-3 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
            <div className="flex justify-between px-3 py-2"><dt>Deposit</dt><dd className="tabular-nums">{money(d.amount)}</dd></div>
            <div className="flex justify-between px-3 py-2"><dt>Interest {q.matured ? '' : 'earned so far'}</dt><dd className="tabular-nums">{money(q.earned)}</dd></div>
            {!q.matured && <div className="flex justify-between px-3 py-2 text-rose-700"><dt>Early break penalty ({q.breakPenaltyPct}%)</dt><dd className="tabular-nums">−{money(q.penalty)}</dd></div>}
            <div className="flex justify-between bg-slate-50 px-3 py-2 font-semibold"><dt>Customer receives</dt><dd className="tabular-nums">{money(q.total)}</dd></div>
          </dl>
          <div className="grid gap-3 sm:grid-cols-2">
            {q.matured && FEATURES.fixedDeposits && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="size-4 accent-brand-700" checked={f.rollover} onChange={(e) => setF({ ...f, rollover: e.target.checked })} />Roll over: deposit {money(q.total)} again for {d.termMonths} months</label>}
            {!f.rollover && <Field label="Pay to"><Select value={f.paidTo} onChange={(e) => setF({ ...f, paidTo: e.target.value })} options={[{ value: 'SAVINGS', label: "The customer's collateral" }, { value: 'CASH', label: 'Cash' }]} /></Field>}
          </div>
        </>
      )}
    </Modal>
  );
}

// --- Susu collection sheet ---------------------------------------------------------------------------
function SusuSheet() {
  const { data, isLoading } = useApi('susu-sheet', '/savings/susu/sheet');
  const [amounts, setAmounts] = useState({});
  useEffect(() => {
    if (data) setAmounts(Object.fromEntries(data.map((a) => [a.id, a.paidToday ? '' : moneyPlain(a.dailyAmount ?? 0)])));
  }, [data]);
  const items = Object.entries(amounts).filter(([, v]) => Number(v) > 0).map(([accountId, amount]) => ({ accountId: Number(accountId), amount }));
  const total = items.reduce((t, i) => t + Number(i.amount), 0);
  const ref = useMemo(() => `susu-${Date.now().toString(36)}`, [data]); // a resend of the same sheet is ignored
  const save = useAction(() => api.post('/savings/susu/collect', { clientRef: ref, items }), { success: (r) => `${r.filter((x) => !x.duplicate).length} contributions recorded`, invalidate: ['susu-sheet'] });
  if (isLoading) return <Loading />;
  return (
    <Card bodyClassName="p-0" title={`Today's susu collection · ${date(todayIso())}`} actions={<Button size="sm" icon={Save} loading={save.isPending} disabled={!items.length} onClick={() => save.mutate()}>Record {items.length} (GH₵{total.toFixed(2)})</Button>}>
      <Table
        rows={data}
        columns={[
          { key: 'c', label: 'Customer', primary: true, render: (a) => <Link to={`/customers/${a.customer.id}`} className="text-brand-700">{fullName(a.customer)}<span className="block text-xs text-slate-500">{a.accountNo} · {a.product} · {a.customer.phone}</span></Link> },
          { key: 'day', label: 'Cycle day', render: (a) => `${a.cycleDay} of ${a.cycleDays}` },
          { key: 'daily', label: 'Daily', align: 'right', render: (a) => money(a.dailyAmount) },
          { key: 'cycle', label: 'This cycle', align: 'right', render: (a) => money(a.contributedThisCycle) },
          { key: 'bal', label: 'Balance', align: 'right', render: (a) => money(a.balance) },
          { key: 'today', label: 'Today (GH₵)', align: 'right', render: (a) => (a.paidToday ? <Badge tone="green">Paid {money(a.paidToday)}</Badge> : <Input className="ml-auto w-24 text-right" inputMode="decimal" value={amounts[a.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [a.id]: e.target.value })} aria-label={`Amount for ${fullName(a.customer)}`} />) },
        ]}
        empty={<p className="py-10 text-center text-sm text-slate-500">No susu accounts to collect from. Open a susu account on the customer&apos;s page.</p>}
      />
    </Card>
  );
}

// --- Interest and commission runs ---------------------------------------------------------------------
function Runs() {
  const [period, setPeriod] = useState(lastMonth());
  const preview = useApi('interest-preview', '/savings/interest/preview', { period });
  const runs = useApi('savings-runs', '/savings/runs');
  const pay = useAction(() => api.post('/savings/interest', { period }), { success: (r) => `Interest of ${money(r.total)} paid to ${r.accounts} accounts`, invalidate: ['savings-runs', 'interest-preview'] });
  const susu = useAction(() => api.post('/savings/susu/commission'), { success: (r) => (r.alreadyRun ? 'Already done today' : `Susu commission ${money(r.total)} from ${r.accounts} accounts`), invalidate: ['savings-runs'] });
  const done = runs.data?.some((r) => r.kind === 'INTEREST' && r.period === period);
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Interest on cash collateral" className="lg:col-span-2" bodyClassName="p-0" actions={<Button size="sm" loading={pay.isPending} disabled={done || !preview.data?.lines.length} onClick={() => window.confirm(`Pay ${money(preview.data.total)} interest for ${period}?`) && pay.mutate()}>{done ? 'Paid' : 'Pay interest'}</Button>}>
        <div className="filter-bar flex flex-wrap items-end gap-3 border-b border-slate-100 p-3">
          <Field label="Month"><Input type="month" max={lastMonth()} value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
          <p className="text-xs text-slate-500">The yearly rate ÷ 12 on each account&apos;s lowest balance in the month; nothing if it fell below the product minimum.</p>
        </div>
        {preview.isLoading ? <Loading /> : (
          <Table
            dense
            rows={preview.data.lines.map((l) => ({ ...l, id: l.accountId }))}
            columns={[
              { key: 'a', label: 'Account', render: (l) => <span className="font-mono text-xs">{l.accountNo}</span> },
              { key: 'c', label: 'Customer', primary: true, render: (l) => l.customer },
              { key: 'p', label: 'Product', render: (l) => `${l.product} (${l.ratePct}%)` },
              { key: 'low', label: 'Lowest balance', align: 'right', render: (l) => money(l.lowestBalance) },
              { key: 'i', label: 'Interest', align: 'right', emphasis: true, render: (l) => money(l.interest) },
            ]}
            footer={<tr><td className="td" colSpan={5}>Total</td><td className="td num">{money(preview.data.total)}</td></tr>}
            empty={<p className="py-8 text-center text-sm text-slate-500">No interest due for {period}.</p>}
          />
        )}
      </Card>
      <div className="space-y-5">
        {FEATURES.susu && (
          <Card title="Susu commission" actions={<Button size="sm" variant="secondary" loading={susu.isPending} onClick={() => susu.mutate()}>Run now</Button>}>
            <p className="text-sm text-slate-600">Taken automatically at end of day when a susu account finishes its cycle: one day&apos;s contribution (as set on the product).</p>
          </Card>
        )}
        <Card title="History" bodyClassName="p-0">
          <ul className="divide-y divide-slate-100 text-sm">
            {(runs.data ?? []).slice(0, 12).map((r) => <li key={r.id} className="flex justify-between px-4 py-2"><span>{r.kind === 'INTEREST' ? `Interest ${r.period}` : `Susu commission ${date(r.period)}`}<span className="block text-xs text-slate-500">{r.accounts} accounts · {dateTime(r.createdAt)}</span></span><span className="tabular-nums">{money(r.total)}</span></li>)}
            {!runs.data?.length && <li className="px-4 py-6 text-center text-slate-500">Nothing yet.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

// --- Products ----------------------------------------------------------------------------------------
function Products() {
  const { can } = useAuth();
  const { data, isLoading } = useApi('savings-products', '/savings/products');
  const [edit, setEdit] = useState(null);
  if (isLoading) return <Loading />;
  return (
    <Card bodyClassName="p-0" actions={can('savings.products') && <Button size="sm" icon={Plus} onClick={() => setEdit({})}>New product</Button>} title="Collateral products">
      <Table
        rows={data}
        onRowClick={can('savings.products') ? (p) => setEdit(p) : undefined}
        columns={[
          { key: 'n', label: 'Product', primary: true, render: (p) => <span className="font-medium">{p.name}<span className="block text-xs font-normal text-slate-500">{p.code}</span></span> },
          { key: 'k', label: 'Kind', render: (p) => KIND_LABEL[p.kind] },
          { key: 'r', label: 'Interest', align: 'right', render: (p) => (Number(p.ratePct) ? `${Number(p.ratePct)}% a year` : '—') },
          { key: 'd', label: 'Terms', render: (p) => (p.kind === 'FIXED_DEPOSIT' ? `${p.terms} months · break penalty ${Number(p.breakPenaltyPct)}%` : p.kind === 'SUSU' ? `${p.susuCommissionDays} day(s) commission per ${p.susuCycleDays} days` : p.minBalance ? `Minimum ${money(p.minBalance)}` : '') },
          { key: 's', label: 'Status', render: (p) => <StatusBadge status={p.active ? 'ACTIVE' : 'INACTIVE'} /> },
        ]}
        empty={<p className="py-10 text-center text-sm text-slate-500">No products yet. Collateral accounts earn no interest until one is set up.{FEATURES.susu && ' Susu accounts can only be opened on a susu product.'}</p>}
      />
      {edit && <ProductModal product={edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function ProductModal({ product: p, onClose }) {
  const [f, setF] = useState({
    code: p.code ?? '', name: p.name ?? '', kind: p.kind ?? 'SAVINGS', ratePct: p.ratePct != null ? String(Number(p.ratePct)) : '0', minBalance: p.minBalance ? moneyPlain(p.minBalance) : '0',
    terms: p.terms ?? '3,6,12', breakPenaltyPct: p.breakPenaltyPct != null ? String(Number(p.breakPenaltyPct)) : '50', susuCommissionDays: String(p.susuCommissionDays ?? 1), susuCycleDays: String(p.susuCycleDays ?? 31), description: p.description ?? '', active: p.active ?? true,
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const body = { ...f, code: f.code || null, ratePct: Number(f.ratePct || 0), breakPenaltyPct: Number(f.breakPenaltyPct || 0), susuCommissionDays: Number(f.susuCommissionDays), susuCycleDays: Number(f.susuCycleDays), terms: f.kind === 'FIXED_DEPOSIT' ? f.terms : null, description: f.description || null };
  const save = useAction(() => (p.id ? api.put(`/savings/products/${p.id}`, body) : api.post('/savings/products', body)), { success: (r) => `Product ${r.code} saved`, invalidate: ['savings-products'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} wide title={p.id ? `Edit ${p.name}` : 'New collateral product'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.name} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Code" hint={p.id ? undefined : 'Blank: made from the name'}><Input value={f.code} onChange={set('code')} readOnly={!!p.id} placeholder={codeFromName(f.name) || 'Automatic'} className="uppercase read-only:bg-slate-50" /></Field>
        <Field label="Name" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="Kind"><Select value={f.kind} onChange={set('kind')} disabled={!!p.id} options={(p.id ? [p.kind] : OFFERED_SAVINGS_KINDS).map((k) => ({ value: k, label: KIND_LABEL[k] }))} /></Field>
        {f.kind !== 'SUSU' && <Field label="Interest (% a year)"><Input inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></Field>}
        {f.kind !== 'SUSU' && <Field label={f.kind === 'FIXED_DEPOSIT' ? 'Smallest deposit (GH₵)' : 'Minimum balance (GH₵)'}><Input inputMode="decimal" value={f.minBalance} onChange={set('minBalance')} /></Field>}
        {f.kind === 'FIXED_DEPOSIT' && <Field label="Terms (months)" hint="e.g. 3,6,12"><Input value={f.terms} onChange={set('terms')} /></Field>}
        {f.kind === 'FIXED_DEPOSIT' && <Field label="Interest lost if broken early (%)"><Input inputMode="decimal" value={f.breakPenaltyPct} onChange={set('breakPenaltyPct')} /></Field>}
        {f.kind === 'SUSU' && <Field label="Cycle (days)"><Input type="number" min={7} max={62} value={f.susuCycleDays} onChange={set('susuCycleDays')} /></Field>}
        {f.kind === 'SUSU' && <Field label="Commission (days' contribution per cycle)"><Input type="number" min={0} max={5} value={f.susuCommissionDays} onChange={set('susuCommissionDays')} /></Field>}
        <Field label="Description" className="sm:col-span-3"><Textarea rows={2} value={f.description} onChange={set('description')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.active} onChange={set('active')} />Active</label>
      </div>
    </Modal>
  );
}

export default function SavingsPage() {
  const { can } = useAuth();
  // Fixed deposits are switched off: the tab stays only while some are still running, to pay them out.
  const running = useApi('fixed-deposits-running', '/savings/fixed-deposits', { status: 'ACTIVE' }, { enabled: !FEATURES.fixedDeposits });
  const tabs = [
    (FEATURES.fixedDeposits || running.data?.length > 0) && { value: 'fd', label: FEATURES.fixedDeposits ? 'Fixed deposits' : 'Fixed deposits still running' },
    FEATURES.susu && can('susu.collect') && { value: 'susu', label: 'Susu collection' },
    can('savings.runs') && { value: 'runs', label: FEATURES.susu ? 'Interest & commission' : 'Interest' },
    { value: 'products', label: 'Products' },
  ].filter(Boolean);
  const [sp] = useSearchParams(); // ?tab=products opens a tab directly (e.g. from "set up a susu product")
  const [chosen, setTab] = useState(sp.get('tab'));
  const tab = tabs.some((t) => t.value === chosen) ? chosen : tabs[0]?.value;
  return (
    <>
      <PageHeader title="Cash collateral" subtitle={FEATURES.susu ? 'Fixed deposits, daily susu collection, interest on cash collateral and the collateral products.' : 'Fixed deposits, interest on cash collateral and the collateral products.'} />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'fd' && <FixedDeposits />}
      {tab === 'susu' && FEATURES.susu && <SusuSheet />}
      {tab === 'runs' && <Runs />}
      {tab === 'products' && <Products />}
    </>
  );
}
