import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Wallet } from 'lucide-react';
import { WHT_CATEGORIES, computeWithholding } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, humanize, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Pagination, Select, Table, Tabs, pageStart } from '../../components/ui.jsx';

export const BillStatus = ({ b }) => {
  const [tone, text] = b.status === 'PENDING' ? ['amber', 'Awaiting approval'] : b.status === 'OPEN' ? (b.paid ? ['blue', 'Part paid'] : [b.dueDate < todayIso() ? 'red' : 'amber', b.dueDate < todayIso() ? 'Overdue' : 'Unpaid']) : b.status === 'PAID' ? ['green', 'Paid'] : ['slate', b.status === 'VOID' ? 'Void' : 'Rejected'];
  return <Badge tone={tone}>{text}</Badge>;
};
import { AccountSelect, toMinor, useFinanceSettings, useGlAccounts } from '../accounting/common.jsx';

const inv = ['bills', 'bill', 'suppliers', 'supplier-payments', 'accounting-dashboard', 'gl-accounts', 'journals'];
const whtLabel = { NONE: 'None', GOODS: 'Goods (3%)', WORKS: 'Works (5%)', SERVICES: 'Services (7.5%)', RENT_RESIDENTIAL: 'Rent – residential (8%)', RENT_COMMERCIAL: 'Rent – commercial (15%)' };

export function SupplierModal({ supplier, onClose }) {
  const [f, setF] = useState(() => ({ name: '', tin: '', phone: '', email: '', address: '', bankName: '', bankAccount: '', momoNumber: '', whtCategory: 'NONE', ...Object.fromEntries(Object.entries(supplier ?? {}).map(([k, v]) => [k, v ?? ''])) }));
  const save = useAction(() => {
    const body = { name: f.name, tin: f.tin || null, phone: f.phone || null, email: f.email || null, address: f.address || null, bankName: f.bankName || null, bankAccount: f.bankAccount || null, momoNumber: f.momoNumber || null, whtCategory: f.whtCategory };
    return supplier?.id ? api.put(`/finance/suppliers/${supplier.id}`, body) : api.post('/finance/suppliers', body);
  }, { success: 'Supplier saved', invalidate: inv, onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={supplier?.id ? `Edit ${supplier.name}` : 'New supplier'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={f.name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name *" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} autoFocus /></Field>
        <Field label="TIN"><Input value={f.tin} onChange={set('tin')} /></Field>
        <Field label="Withholding tax" hint="What they supply decides the rate deducted when paying them"><Select value={f.whtCategory} onChange={set('whtCategory')} options={WHT_CATEGORIES.map((c) => ({ value: c, label: whtLabel[c] }))} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><Input value={f.email} onChange={set('email')} /></Field>
        <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        <Field label="Bank"><Input value={f.bankName} onChange={set('bankName')} /></Field>
        <Field label="Account number"><Input value={f.bankAccount} onChange={set('bankAccount')} /></Field>
        <Field label="Mobile money"><Input value={f.momoNumber} onChange={set('momoNumber')} /></Field>
      </div>
    </Modal>
  );
}

export function PayModal({ supplierId: initial, onClose }) {
  const suppliers = useApi('suppliers', '/finance/suppliers');
  const accounts = useGlAccounts();
  const settings = useFinanceSettings();
  const [supplierId, setSupplierId] = useState(initial ?? '');
  const bills = useList('bills', '/finance/bills', { supplierId: supplierId || undefined, status: 'OPEN', pageSize: 100 }, { enabled: !!supplierId });
  const [amounts, setAmounts] = useState({});
  const [f, setF] = useState({ cashAccountId: '', date: todayIso(), reference: '' });
  const supplier = suppliers.data?.find((s) => s.id === Number(supplierId));
  const open = bills.data?.data ?? [];
  const chosen = open.filter((b) => toMinor(amounts[b.id]) > 0);
  const total = chosen.reduce((a, b) => a + toMinor(amounts[b.id]), 0);
  const base = chosen.reduce((a, b) => a + Math.round((toMinor(amounts[b.id]) * b.subtotal) / b.total), 0);
  const wht = supplier && settings.data ? computeWithholding(base, supplier.whtCategory, settings.data.tax) : { amount: 0, ratePct: 0 };
  const pay = useAction(() => api.post('/finance/supplier-payments', { supplierId: Number(supplierId), cashAccountId: f.cashAccountId, date: f.date, reference: f.reference || null, allocations: chosen.map((b) => ({ billId: b.id, amount: amounts[b.id] })) }), {
    success: (p) => `${p.paymentNo}: paid ${money(p.netPaid)}${p.withholding ? `, withheld ${money(p.withholding)}` : ''}`,
    invalidate: inv,
    onSuccess: onClose,
  });
  return (
    <Modal open wide onClose={onClose} title="Pay a supplier" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!total || !f.cashAccountId} loading={pay.isPending} onClick={() => pay.mutate()}>Pay {money(total - wht.amount)}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Supplier *"><Select value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setAmounts({}); }} placeholder="Choose" options={(suppliers.data ?? []).filter((s) => s.owed > 0 || s.id === Number(supplierId)).map((s) => ({ value: s.id, label: `${s.name} (${money(s.owed)})` }))} /></Field>
        <Field label="Pay from *"><AccountSelect accounts={accounts.data} filter={(a) => a.isCash} value={f.cashAccountId} onChange={(v) => setF({ ...f, cashAccountId: v })} /></Field>
        <Field label="Date"><Input type="date" max={todayIso()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Reference" className="sm:col-span-3"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Cheque or transfer number" /></Field>
      </div>
      {supplierId && (
        <div className="mt-4 overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-2 text-left font-medium">Bill</th><th className="px-3 py-2 text-left font-medium">Due</th><th className="px-3 py-2 text-right font-medium">Owed</th><th className="px-3 py-2 text-right font-medium">Pay now</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {open.map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2"><span className="font-mono text-xs">{b.billNo}</span> {b.invoiceNo && <span className="text-xs text-slate-500">inv. {b.invoiceNo}</span>}</td>
                  <td className="px-3 py-2">{date(b.dueDate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(b.total - b.paid)}</td>
                  <td className="px-3 py-2 text-right">
                    <span className="inline-flex items-center gap-1">
                      <button type="button" className="text-xs text-brand-700 underline" onClick={() => setAmounts({ ...amounts, [b.id]: ((b.total - b.paid) / 100).toFixed(2) })}>All</button>
                      <Input className="w-28 text-right" inputMode="decimal" value={amounts[b.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [b.id]: e.target.value })} aria-label={`Pay ${b.billNo}`} />
                    </span>
                  </td>
                </tr>
              ))}
              {!open.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-500">No unpaid bills.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {total > 0 && (
        <dl className="mt-3 space-y-1 text-sm sm:max-w-sm sm:ml-auto">
          <div className="flex justify-between"><dt>Settles bills of</dt><dd className="tabular-nums">{money(total)}</dd></div>
          <div className="flex justify-between text-slate-600"><dt>Withholding tax {wht.ratePct ? `${wht.ratePct}% of ${money(base)}` : '(none)'}</dt><dd className="tabular-nums">−{money(wht.amount)}</dd></div>
          <div className="flex justify-between font-semibold"><dt>Paid to the supplier</dt><dd className="tabular-nums">{money(total - wht.amount)}</dd></div>
        </dl>
      )}
    </Modal>
  );
}

export default function PayablesPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'bills';
  const [params, setParams] = useState({ page: 1, status: '' });
  const bills = useList('bills', '/finance/bills', { ...params, status: params.status || undefined });
  const suppliers = useApi('suppliers', '/finance/suppliers', undefined, { enabled: tab === 'suppliers' });
  const payments = useApi('supplier-payments', '/finance/supplier-payments', undefined, { enabled: tab === 'payments' });
  const [modal, setModal] = useState(null);
  const post = can('accounting.post');
  return (
    <>
      <PageHeader
        title="Suppliers & bills"
        subtitle="Supplier bills with VAT and levies, what is owed, and payments with withholding tax."
        actions={post && (
          <>
            <Button variant="secondary" icon={Plus} onClick={() => setModal({ kind: 'supplier' })}>Supplier</Button>
            <Button variant="secondary" icon={Wallet} onClick={() => setModal({ kind: 'pay' })}>Pay a supplier</Button>
            <Button icon={Plus} onClick={() => nav('/finance/bills/new')}>New bill</Button>
          </>
        )}
      />
      <Tabs value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })} tabs={[{ value: 'bills', label: 'Bills' }, { value: 'suppliers', label: 'Suppliers' }, { value: 'payments', label: 'Payments' }]} />
      {tab === 'bills' && (
        <Card bodyClassName="p-0">
          <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
            <Select className="w-48" value={params.status} onChange={(e) => setParams({ page: 1, status: e.target.value })} placeholder="All bills" options={['PENDING', 'OPEN', 'PAID', 'VOID', 'REJECTED'].map((s) => ({ value: s, label: s === 'OPEN' ? 'Unpaid' : s === 'PENDING' ? 'Awaiting approval' : humanize(s) }))} />
          </div>
          <Table
            rows={bills.data?.data}
            startIndex={pageStart(bills.data?.meta)}
            onRowClick={(b) => nav(`/finance/bills/${b.id}`)}
            columns={[
              { key: 'no', label: 'Bill', render: (b) => <span className="font-mono text-xs">{b.billNo}</span> },
              { key: 'date', label: 'Date', render: (b) => date(b.billDate) },
              { key: 'supplier', label: 'Supplier', primary: true, render: (b) => <span>{b.supplier?.name}{b.description && <span className="block text-xs text-slate-500">{b.description}</span>}</span> },
              { key: 'due', label: 'Due', render: (b) => <span className={b.status === 'OPEN' && b.dueDate < todayIso() ? 'font-semibold text-rose-600' : ''}>{date(b.dueDate)}</span> },
              { key: 'total', label: 'Total', align: 'right', render: (b) => money(b.total) },
              { key: 'owed', label: 'Owed', align: 'right', emphasis: true, render: (b) => (b.status === 'OPEN' ? money(b.total - b.paid) : '—') },
              { key: 'status', label: 'Status', render: (b) => <BillStatus b={b} /> },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No bills yet.</p>}
          />
          <Pagination meta={bills.data?.meta} onPage={(page) => setParams((p) => ({ ...p, page }))} />
        </Card>
      )}
      {tab === 'suppliers' && (
        <Card bodyClassName="p-0">
          {suppliers.isLoading ? <Loading /> : (
            <Table
              rows={suppliers.data}
              columns={[
                { key: 'name', label: 'Supplier', primary: true, render: (s) => <span className={s.active ? '' : 'text-slate-400'}>{s.name}{s.tin && <span className="block text-xs text-slate-500">TIN {s.tin}</span>}</span> },
                { key: 'wht', label: 'Withholding', render: (s) => whtLabel[s.whtCategory] },
                { key: 'phone', label: 'Phone', hideOnMobile: true, render: (s) => s.phone || '—' },
                { key: 'owed', label: 'Owed', align: 'right', emphasis: true, render: (s) => money(s.owed) },
                { key: 'a', label: '', align: 'right', render: (s) => post && <span className="inline-flex gap-1">{s.owed > 0 && <Button size="sm" variant="secondary" onClick={() => setModal({ kind: 'pay', supplierId: s.id })}>Pay</Button>}<Button size="sm" variant="ghost" icon={Pencil} onClick={() => setModal({ kind: 'supplier', supplier: s })}>Edit</Button></span> },
              ]}
              empty={<p className="py-10 text-center text-sm text-slate-500">No suppliers yet.</p>}
            />
          )}
        </Card>
      )}
      {tab === 'payments' && (
        <Card bodyClassName="p-0">
          <Table
            rows={payments.data}
            onRowClick={(p) => p.journalId && nav(`/accounting/journals/${p.journalId}`)}
            columns={[
              { key: 'no', label: 'Payment', render: (p) => <span className="font-mono text-xs">{p.paymentNo}</span> },
              { key: 'date', label: 'Date', render: (p) => date(p.date) },
              { key: 'supplier', label: 'Supplier', primary: true, render: (p) => p.supplier?.name },
              { key: 'from', label: 'Paid from', hideOnMobile: true, render: (p) => p.cashAccount?.name },
              { key: 'amount', label: 'Bills settled', align: 'right', render: (p) => money(p.amount) },
              { key: 'wht', label: 'Withheld', align: 'right', render: (p) => (p.withholding ? money(p.withholding) : '—') },
              { key: 'net', label: 'Paid', align: 'right', emphasis: true, render: (p) => money(p.netPaid) },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No payments yet.</p>}
          />
        </Card>
      )}
      <p className="mt-3 text-xs text-slate-500">Reports: <Link className="text-brand-700 underline" to="/reports/ap-aging">amounts owed by age</Link> · <Link className="text-brand-700 underline" to="/reports/wht-return">withholding tax return</Link> · <Link className="text-brand-700 underline" to="/reports/vat-levies">VAT and levies</Link></p>
      {modal?.kind === 'supplier' && <SupplierModal supplier={modal.supplier} onClose={() => setModal(null)} />}
      {modal?.kind === 'pay' && <PayModal supplierId={modal.supplierId} onClose={() => setModal(null)} />}
    </>
  );
}

/** New bill: supplier, lines to expense/asset accounts, VAT and levies. */
export function NewBillPage() {
  const nav = useNavigate();
  const suppliers = useApi('suppliers', '/finance/suppliers');
  const accounts = useGlAccounts();
  const settings = useFinanceSettings();
  const [f, setF] = useState({ supplierId: '', invoiceNo: '', billDate: todayIso(), dueDate: todayIso(), description: '', taxCodes: [] });
  const [lines, setLines] = useState([{ accountId: '', description: '', amount: '' }]);
  const [modal, setModal] = useState(false);
  const subtotal = lines.reduce((a, l) => a + toMinor(l.amount), 0);
  const taxes = useMemo(() => (settings.data?.tax.rates ?? []).filter((t) => f.taxCodes.includes(t.code)).map((t) => ({ ...t, amount: Math.round((subtotal * t.ratePct) / 100) })), [settings.data, f.taxCodes, subtotal]);
  const total = subtotal + taxes.reduce((a, t) => a + t.amount, 0);
  const save = useAction(() => api.post('/finance/bills', { ...f, supplierId: Number(f.supplierId), invoiceNo: f.invoiceNo || null, description: f.description || null, lines: lines.filter((l) => l.accountId && toMinor(l.amount) > 0).map((l) => ({ accountId: l.accountId, description: l.description || null, amount: l.amount })) }), {
    success: (b) => (b.status === 'PENDING' ? `${b.billNo} saved — waiting for approval` : `${b.billNo} posted`),
    invalidate: inv,
    onSuccess: (b) => nav(`/finance/bills/${b.id}`),
  });
  if (suppliers.isLoading || accounts.isLoading || settings.isLoading) return <Loading />;
  const setLine = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const lineAccount = (a) => !a.isCash && a.type !== 'INCOME' && !['LOAN_PORTFOLIO', 'SAVINGS', 'COLLATERAL_HELD', 'DISBURSEMENT_PAYABLE', 'ACCOUNTS_PAYABLE'].includes(a.systemKey);
  return (
    <>
      <PageHeader
        back={<Link to="/finance/bills" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">← Suppliers &amp; bills</Link>}
        title="New supplier bill"
        subtitle="Enter the invoice as received. Bills above the approval limit wait for a second person."
        actions={<Button disabled={!f.supplierId || !subtotal} loading={save.isPending} onClick={() => save.mutate()}>Save · {money(total)}</Button>}
      />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Bill" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier *" className="sm:col-span-2">
              <div className="flex gap-2">
                <Select className="flex-1" value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })} placeholder="Choose a supplier" options={(suppliers.data ?? []).filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))} />
                <Button variant="secondary" icon={Plus} aria-label="New supplier" onClick={() => setModal(true)} />
              </div>
            </Field>
            <Field label="Invoice number"><Input value={f.invoiceNo} onChange={(e) => setF({ ...f, invoiceNo: e.target.value })} /></Field>
            <Field label="Bill date"><Input type="date" max={todayIso()} value={f.billDate} onChange={(e) => setF({ ...f, billDate: e.target.value })} /></Field>
            <Field label="Due date"><Input type="date" min={f.billDate} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
            <Field label="Description" className="sm:col-span-2"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Office cleaning, December" /></Field>
          </div>
          <p className="mt-4 mb-2 text-sm font-medium text-slate-700">Taxes on the invoice</p>
          <div className="flex flex-wrap gap-3">
            {(settings.data?.tax.rates ?? []).map((t) => (
              <label key={t.code} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-brand-700" checked={f.taxCodes.includes(t.code)} onChange={(e) => setF({ ...f, taxCodes: e.target.checked ? [...f.taxCodes, t.code] : f.taxCodes.filter((c) => c !== t.code) })} /> {t.name} {t.ratePct}%
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">{settings.data?.tax.vatRegistered ? 'VAT and levies are recorded as claimable.' : 'The company is not VAT-registered (lending is exempt): VAT and levies are part of the cost.'}</p>
        </Card>
        <Card title="Lines (before tax)" className="lg:col-span-3" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setLines((ls) => [...ls, { accountId: '', description: '', amount: '' }])}>Add line</Button>}>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_8rem]">
                <AccountSelect className="col-span-2 sm:col-span-1" accounts={accounts.data} filter={lineAccount} value={l.accountId} onChange={(v) => setLine(i, { accountId: v })} aria-label={`Account, line ${i + 1}`} />
                <Input placeholder="Description" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} aria-label={`Description, line ${i + 1}`} />
                <Input inputMode="decimal" placeholder="Amount" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} aria-label={`Amount, line ${i + 1}`} />
              </div>
            ))}
          </div>
          <dl className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-sm sm:ml-auto sm:max-w-xs">
            <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
            {taxes.map((t) => <div key={t.code} className="flex justify-between text-slate-600"><dt>{t.name} {t.ratePct}%</dt><dd className="tabular-nums">{money(t.amount)}</dd></div>)}
            <div className="flex justify-between font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(total)}</dd></div>
          </dl>
        </Card>
      </div>
      {modal && <SupplierModal onClose={() => setModal(false)} />}
    </>
  );
}

export function BillDetailPage({ id }) {
  const nav = useNavigate();
  const { can, user } = useAuth();
  const { data: b, isLoading } = useApi('bill', `/finance/bills/${id}`);
  const [modal, setModal] = useState(null);
  const [reason, setReason] = useState('');
  const approve = useAction(() => api.post(`/finance/bills/${id}/approve`), { success: 'Bill approved and posted', invalidate: inv });
  const act = useAction((kind) => api.post(`/finance/bills/${id}/${kind}`, { reason }), { success: 'Bill updated', invalidate: inv, onSuccess: () => { setModal(null); setReason(''); } });
  if (isLoading) return <Loading />;
  const canDecide = b.status === 'PENDING' && can('accounting.approve') && b.createdBy !== user.id;
  return (
    <>
      <PageHeader
        back={<Link to="/finance/bills" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">← Suppliers &amp; bills</Link>}
        title={<span className="flex items-center gap-2">{b.billNo} <BillStatus b={b} /></span>}
        subtitle={`${b.supplier.name}${b.invoiceNo ? ` · invoice ${b.invoiceNo}` : ''} · ${date(b.billDate)} · due ${date(b.dueDate)}`}
        actions={
          <>
            {canDecide && <><Button variant="secondary" onClick={() => setModal('reject')}>Reject</Button><Button variant="success" loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button></>}
            {b.status === 'PENDING' && b.createdBy === user.id && <span className="max-w-64 text-right text-xs text-slate-500">You entered this bill, so someone else must approve it.</span>}
            {b.status === 'OPEN' && !b.paid && can('accounting.post') && <Button variant="secondary" onClick={() => setModal('void')}>Void</Button>}
            {b.status === 'OPEN' && can('accounting.post') && <Button icon={Wallet} onClick={() => setModal('pay')}>Pay</Button>}
            {b.journalId && <Button variant="secondary" onClick={() => nav(`/accounting/journals/${b.journalId}`)}>Ledger entry</Button>}
          </>
        }
      />
      {b.voidReason && <p className="mb-4 rounded-lg bg-rose-50 px-4 py-2.5 text-sm text-rose-800 ring-1 ring-rose-200">{b.status === 'VOID' ? 'Voided' : 'Rejected'}: {b.voidReason}</p>}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Lines" className="lg:col-span-2" bodyClassName="p-0">
          <Table dense numbered={false} rows={b.lines.map((l, i) => ({ ...l, id: i }))} columns={[{ key: 'account', label: 'Account', primary: true, render: (l) => <span><span className="font-mono text-xs text-slate-400">{l.account?.code}</span> {l.account?.name}{l.description && <span className="block text-xs text-slate-500">{l.description}</span>}</span> }, { key: 'amount', label: 'Amount', align: 'right', render: (l) => money(l.amount) }]} />
          <dl className="space-y-1 border-t border-slate-100 p-4 text-sm sm:ml-auto sm:max-w-xs">
            <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{money(b.subtotal)}</dd></div>
            {b.taxes.map((t) => <div key={t.code} className="flex justify-between text-slate-600"><dt>{t.name} {t.ratePct}%</dt><dd className="tabular-nums">{money(t.amount)}</dd></div>)}
            <div className="flex justify-between font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(b.total)}</dd></div>
            <div className="flex justify-between"><dt>Paid</dt><dd className="tabular-nums">{money(b.paid)}</dd></div>
            <div className="flex justify-between font-semibold"><dt>Owed</dt><dd className="tabular-nums">{money(['OPEN'].includes(b.status) ? b.total - b.paid : 0)}</dd></div>
          </dl>
        </Card>
        <Card title="Payments">
          {b.payments.length ? (
            <ul className="divide-y divide-slate-100 text-sm">{b.payments.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{p.paymentNo} · {date(p.date)}</span><span className="tabular-nums">{money(p.amount)}</span></li>)}</ul>
          ) : <p className="text-sm text-slate-500">Not paid yet.</p>}
          <p className="mt-3 text-xs text-slate-500">Entered by {b.creator?.name}{b.approver ? `; approved by ${b.approver.name}` : ''}.</p>
        </Card>
      </div>
      {modal === 'pay' && <PayModal supplierId={b.supplierId} onClose={() => setModal(null)} />}
      {(modal === 'void' || modal === 'reject') && (
        <Modal open onClose={() => setModal(null)} title={modal === 'void' ? `Void ${b.billNo}?` : `Reject ${b.billNo}?`} footer={<><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={act.isPending} onClick={() => act.mutate(modal)}>{modal === 'void' ? 'Void bill' : 'Reject bill'}</Button></>}>
          <Field label="Reason *"><Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
        </Modal>
      )}
    </>
  );
}
