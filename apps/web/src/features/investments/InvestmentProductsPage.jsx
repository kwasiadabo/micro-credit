import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { money, moneyPlain } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Table, Textarea } from '../../components/ui.jsx';
import { FREQ } from './common.jsx';

/** Investment products (terms and their rates, payout options, early-closing rate) and the withholding tax rate. */
export default function InvestmentProductsPage() {
  const { can } = useAuth();
  const edit = can('investments.products');
  const { data, isLoading } = useApi('investment-products', '/investments/products');
  const [open, setOpen] = useState(null);
  return (
    <>
      <PageHeader title="Investment products" subtitle="What investors can buy: each term with its yearly rate, how interest is paid, the smallest and largest amount, and the rate used when an investment is closed early." actions={edit && <Button icon={Plus} onClick={() => setOpen({})}>New product</Button>} />
      <Card bodyClassName="p-0">
        {isLoading ? <Loading /> : (
          <Table
            rows={data}
            onRowClick={edit ? (p) => setOpen(p) : undefined}
            columns={[
              { key: 'n', label: 'Product', primary: true, render: (p) => <span className="font-medium">{p.name}<span className="block text-xs font-normal text-slate-500">{p.code}</span></span> },
              { key: 't', label: 'Terms and rates (a year)', render: (p) => (p.terms ?? []).map((t) => `${t.months} mo · ${Number(t.ratePct)}%`).join('   ') },
              { key: 'o', label: 'Interest paid', render: (p) => p.payoutOptions.split(',').map((o) => FREQ[o]).join(', ') },
              { key: 'a', label: 'Amount', render: (p) => `${money(p.minAmount)}${p.maxAmount ? ` – ${money(p.maxAmount)}` : ' or more'}` },
              { key: 'e', label: 'Early closing', align: 'right', render: (p) => `${Number(p.earlyRatePct)}%` },
              { key: 'm', label: 'Agreed up to', align: 'right', render: (p) => (p.maxRatePct != null ? `${Number(p.maxRatePct)}%` : 'Any') },
              { key: 's', label: 'Status', render: (p) => <Badge tone={p.active ? 'green' : 'slate'}>{p.active ? 'Active' : 'Inactive'}</Badge> },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No investment products yet{edit ? ': add one to start taking investments' : ''}.</p>}
          />
        )}
      </Card>
      <TaxCard edit={edit} />
      {open && <ProductModal product={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function TaxCard({ edit }) {
  const { data } = useApi('investment-settings', '/investments/settings');
  const [v, setV] = useState(null);
  const save = useAction(() => api.put('/investments/settings', { whtPct: Number(v) }), { success: 'Withholding tax rate saved', invalidate: ['investment-settings'], onSuccess: () => setV(null) });
  if (!data) return null;
  return (
    <Card className="mt-4" title="Withholding tax on interest">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Rate (% of the interest)" hint="Deducted from each interest payment and owed to GRA. Applies to investments captured from now on; investors marked exempt pay none.">
          <Input className="w-32" inputMode="decimal" value={v ?? String(data.whtPct)} onChange={(e) => setV(e.target.value)} disabled={!edit} />
        </Field>
        {edit && v != null && <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}
      </div>
    </Card>
  );
}

function ProductModal({ product: p, onClose }) {
  const [f, setF] = useState({
    code: p.code ?? '', name: p.name ?? '', description: p.description ?? '',
    terms: (p.terms ?? [{ months: 3, ratePct: '' }, { months: 6, ratePct: '' }, { months: 12, ratePct: '' }]).map((t) => ({ months: String(t.months), ratePct: String(t.ratePct) })),
    payoutOptions: p.payoutOptions ? p.payoutOptions.split(',') : ['MATURITY', 'MONTHLY'],
    minAmount: p.minAmount != null ? moneyPlain(p.minAmount) : '1000', maxAmount: p.maxAmount ? moneyPlain(p.maxAmount) : '',
    earlyRatePct: p.earlyRatePct != null ? String(Number(p.earlyRatePct)) : '', maxRatePct: p.maxRatePct != null ? String(Number(p.maxRatePct)) : '', active: p.active ?? true,
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setTerm = (i, k) => (e) => setF({ ...f, terms: f.terms.map((t, j) => (j === i ? { ...t, [k]: e.target.value } : t)) });
  const toggle = (o) => setF({ ...f, payoutOptions: f.payoutOptions.includes(o) ? f.payoutOptions.filter((x) => x !== o) : [...f.payoutOptions, o] });
  const terms = f.terms.filter((t) => t.months && t.ratePct !== '');
  const body = { code: f.code || null, name: f.name, description: f.description || null, terms: terms.map((t) => ({ months: Number(t.months), ratePct: Number(t.ratePct) })), payoutOptions: f.payoutOptions, minAmount: f.minAmount || '0', maxAmount: f.maxAmount || null, earlyRatePct: Number(f.earlyRatePct || 0), maxRatePct: f.maxRatePct === '' ? null : Number(f.maxRatePct), active: f.active };
  const save = useAction(() => (p.id ? api.put(`/investments/products/${p.id}`, body) : api.post('/investments/products', body)), { success: (r) => `${r.name} saved`, invalidate: ['investment-products'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} wide title={p.id ? `Edit ${p.name}` : 'New investment product'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.name || !terms.length || !f.payoutOptions.length || f.earlyRatePct === ''} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name *" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} placeholder="e.g. Fixed Income Note" /></Field>
        <Field label="Code" hint={p.id ? undefined : 'Blank: made from the name'}><Input value={f.code} onChange={set('code')} readOnly={!!p.id} className="uppercase read-only:bg-slate-50" /></Field>
      </div>
      <h4 className="mt-4 mb-1 text-sm font-semibold text-slate-700">Terms and rates *</h4>
      <p className="mb-2 text-xs text-slate-500">Each term offered, with its interest rate a year. Interest = amount × rate × days ÷ 365. A change applies to new investments and rollovers; running ones keep their rate.</p>
      <div className="space-y-2">
        {f.terms.map((t, i) => (
          <div key={i} className="flex items-end gap-2">
            <Field label={i === 0 ? 'Months' : undefined}><Input className="w-24" type="number" min={1} max={120} value={t.months} onChange={setTerm(i, 'months')} aria-label={`Term ${i + 1} months`} /></Field>
            <Field label={i === 0 ? 'Rate (% a year)' : undefined}><Input className="w-32" inputMode="decimal" value={t.ratePct} onChange={setTerm(i, 'ratePct')} aria-label={`Term ${i + 1} rate`} /></Field>
            <Button variant="ghost" size="sm" icon={Trash2} aria-label="Remove term" onClick={() => setF({ ...f, terms: f.terms.filter((_, j) => j !== i) })} />
          </div>
        ))}
        <Button variant="ghost" size="sm" icon={Plus} onClick={() => setF({ ...f, terms: [...f.terms, { months: '', ratePct: '' }] })}>Add a term</Button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Field label="Interest can be paid *" className="sm:col-span-3">
          <div className="flex flex-wrap gap-4 text-sm">
            {Object.entries(FREQ).map(([k, label]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand-700" checked={f.payoutOptions.includes(k)} onChange={() => toggle(k)} />{label}</label>)}
          </div>
        </Field>
        <Field label="Smallest amount (GH₵)"><Input inputMode="decimal" value={f.minAmount} onChange={set('minAmount')} /></Field>
        <Field label="Largest amount (GH₵)" hint="Blank: no limit"><Input inputMode="decimal" value={f.maxAmount} onChange={set('maxAmount')} /></Field>
        <Field label="Early-closing rate (% a year) *" hint="Used for the days held when closed before maturity"><Input inputMode="decimal" value={f.earlyRatePct} onChange={set('earlyRatePct')} /></Field>
        <Field label="Highest rate staff may agree (% a year)" hint="Blank: any rate. An agreed rate needs a reason and is shown to the approver" className="sm:col-span-2"><Input inputMode="decimal" value={f.maxRatePct} onChange={set('maxRatePct')} /></Field>
        <Field label="Description" className="sm:col-span-3"><Textarea rows={2} value={f.description} onChange={set('description')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.active} onChange={set('active')} />Active (offered to investors)</label>
      </div>
    </Modal>
  );
}
