import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Search, Wallet } from 'lucide-react';
import { upfrontDue } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useProducts, toOptions } from '../../lib/lookups.js';
import { date, fullName, graceText, humanize, money, todayIso } from '../../lib/format.js';
import { Button, Card, DescList, ErrorBox, Field, Input, PageHeader, Select, Spinner, Table } from '../../components/ui.jsx';

export function useDebounced(value, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** `params` narrows the search (e.g. { branchId }); `exclude` hides customers already chosen. */
export function CustomerPicker({ value, onChange, params, exclude = [], autoFocus = true }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const { data } = useQuery({ queryKey: ['customer-search', dq, params], queryFn: () => api.list('/customers', { q: dq, pageSize: 8, status: 'ACTIVE', ...params }), enabled: dq.length >= 2 });
  if (value) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
        <div>
          <p className="text-sm font-medium">{fullName(value)}</p>
          <p className="text-xs text-slate-500">{value.customerNo} · {value.phone}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
      <Input className="pl-9" placeholder="Type at least 2 letters of name, phone or customer no." value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus} />
      {dq.length >= 2 && data && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          {data.data.filter((c) => !exclude.includes(c.id)).length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No active customer found</li>}
          {data.data.filter((c) => !exclude.includes(c.id)).map((c) => (
            <li key={c.id}>
              <button type="button" className="w-full px-3 py-2 text-left hover:bg-brand-50" onClick={() => onChange(c)}>
                <span className="text-sm font-medium">{fullName(c)}</span> <span className="text-xs text-slate-500">{c.customerNo} · {c.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function NewLoanPage() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const products = useProducts();
  const preset = useApi('customer', `/customers/${sp.get('customerId')}`, undefined, { enabled: !!sp.get('customerId') });
  const [customer, setCustomer] = useState(null);
  const [f, setF] = useState({ productId: '', principal: '', instalments: '', frequency: '', firstRepaymentDate: '', guarantorId: '', purpose: '' });
  useEffect(() => preset.data && setCustomer(preset.data), [preset.data]);

  const detail = useApi('customer', `/customers/${customer?.id}`, undefined, { enabled: !!customer?.id });
  // Top-up: this loan will settle the customer's current loan when it is paid out.
  const topUpOf = sp.get('topUpOf');
  const quote = useApi('settle-quote', `/loans/${topUpOf}/settlement-quote`, undefined, { enabled: !!topUpOf });
  const product = useMemo(() => products.data?.find((p) => String(p.id) === String(f.productId)), [products.data, f.productId]);
  const freqs = product?.frequencies.split(',') ?? [];
  useEffect(() => {
    if (product) setF((x) => ({ ...x, frequency: freqs.includes(x.frequency) ? x.frequency : freqs[0], instalments: x.instalments || String(product.minInstalments) }));
  }, [product]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const terms = useDebounced({ productId: Number(f.productId), principal: f.principal, instalments: Number(f.instalments), frequency: f.frequency, firstRepaymentDate: f.firstRepaymentDate || undefined });
  const ready = terms.productId && Number(terms.principal) > 0 && terms.instalments > 0 && terms.frequency;
  const settings = useApi('settings', '/calendar/settings');
  const preview = useQuery({
    queryKey: ['preview', terms],
    queryFn: () => api.post('/loans/preview-schedule', { ...terms, disbursementDate: todayIso() }),
    enabled: !!ready,
    retry: false,
  });

  const apply = useAction(
    () => api.post('/loans', { ...terms, customerId: customer.id, guarantorId: f.guarantorId ? Number(f.guarantorId) : null, purpose: f.purpose || null, topUpOfLoanId: topUpOf ? Number(topUpOf) : null }),
    { success: (l) => `Loan ${l.loanNo} submitted for approval`, invalidate: ['loans', 'dashboard', 'customer'], onSuccess: (l) => nav(`/loans/${l.id}`) },
  );

  const s = preview.data;
  const upfront = s && settings.data ? upfrontDue(s.totals.principal, settings.data) : null;
  return (
    <>
      <PageHeader
        back={<Link to="/loans" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Loans</Link>}
        title={topUpOf ? 'Top-up loan application' : 'New loan application'}
        subtitle={topUpOf && quote.data ? `Settles the current loan (about ${money(quote.data.total)} today, after the ${quote.data.rebatePct}% rebate on interest not yet due) when paid out; the customer receives the rest.` : 'The schedule below is a preview from today; it is recalculated from the actual disbursement date.'}
        actions={<Button disabled={!customer || !ready || preview.isError} loading={apply.isPending} onClick={() => apply.mutate()}>Submit for approval</Button>}
      />
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Borrower">
            <CustomerPicker value={customer} onChange={setCustomer} />
            {customer && (
              <Field label="Guarantor" className="mt-3" hint={product?.requireGuarantor ? 'Required for this product' : 'Optional'}>
                <Select value={f.guarantorId} onChange={set('guarantorId')} placeholder="None" options={toOptions(detail.data?.guarantors, (g) => `${g.name} (${g.phone})`)} />
              </Field>
            )}
          </Card>
          <Card title="Loan terms">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Credit product *" className="sm:col-span-2">
                <Select value={f.productId} onChange={set('productId')} placeholder="Select product" options={toOptions(products.data, (p) => `${p.name} (${p.code})`)} />
              </Field>
              {product && (
                <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800 sm:col-span-2">
                  Flat {Number(product.ratePct)}% {humanize(product.rateBasis).toLowerCase()} · {money(product.minPrincipal)}–{money(product.maxPrincipal)} · {product.minInstalments}–{product.maxInstalments} instalments
                  {` · grace: ${graceText(product.graceDays, product.graceUnit).toLowerCase()}`}
                  {product.charges?.length > 0 && ` · charges: ${product.charges.map((c) => c.name).join(', ')}`}
                </p>
              )}
              <Field label="Principal (GH₵) *"><Input inputMode="decimal" value={f.principal} onChange={set('principal')} placeholder="0.00" /></Field>
              <Field label="Repayment frequency *">
                <Select value={f.frequency} onChange={set('frequency')} options={freqs.map((v) => ({ value: v, label: humanize(v) }))} placeholder={product ? undefined : '—'} />
              </Field>
              <Field label="Number of instalments *"><Input type="number" min={product?.minInstalments} max={product?.maxInstalments} value={f.instalments} onChange={set('instalments')} /></Field>
              <Field label="First payment date (optional)" hint="Leave blank — calculated from the product's grace period"><Input type="date" value={f.firstRepaymentDate} onChange={set('firstRepaymentDate')} /></Field>
              <Field label="Purpose" className="sm:col-span-2"><Input value={f.purpose} onChange={set('purpose')} placeholder="e.g. Restock provisions shop" /></Field>
            </div>
          </Card>
        </div>
        <div className="lg:col-span-3">
          <Card title="Schedule preview" actions={preview.isFetching && <Spinner className="size-4" />} bodyClassName={s ? 'p-0' : undefined}>
            {!ready && <p className="text-sm text-slate-500">Choose a product and enter the principal to see the repayment schedule.</p>}
            {preview.isError && <ErrorBox error={preview.error} />}
            {s && (
              <>
                <div className="border-b border-slate-100 p-4">
                  <DescList
                    cols={4}
                    items={[
                      ['Total interest', money(s.totals.interest)],
                      ['Instalment charges', money(s.totals.instalmentCharges)],
                      ['Upfront fees', money(s.totals.upfrontCharges)],
                      ['Net to customer', money(s.netDisbursement)],
                      ['Total repayable', money(s.totals.repayable)],
                      ['Instalment', money(s.rows[0].totalDue)],
                      ['First payment', date(s.firstDueDate)],
                      s.graceEndDate !== todayIso() && !f.firstRepaymentDate ? ['Grace ends', date(s.graceEndDate)] : null,
                      ['Maturity', date(s.maturityDate)],
                    ]}
                  />
                  {upfront?.total > 0 && (
                    <p className="mt-3 flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                      <Wallet className="mt-0.5 size-4 shrink-0" />
                      <span>Before approval the customer pays a processing fee of <strong>{money(upfront.fee)}</strong> and cash collateral of <strong>{money(upfront.collateral)}</strong> (total {money(upfront.total)}). The collateral is held in their savings until the loan is repaid.</span>
                    </p>
                  )}
                </div>
                <div className="max-h-[28rem] overflow-y-auto">
                  <Table
                    dense
                    numbered={false}
                    rowKey="instalmentNo"
                    rows={s.rows}
                    columns={[
                      { key: 'instalmentNo', label: '#', hideOnMobile: true },
                      { key: 'dueDate', label: 'Due date', primary: true, render: (r) => <span>{date(r.dueDate)} <span className="text-xs text-slate-400">{new Date(`${r.dueDate}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span></span> },
                      { key: 'principalDue', label: 'Principal', align: 'right', render: (r) => money(r.principalDue) },
                      { key: 'interestDue', label: 'Interest', align: 'right', render: (r) => money(r.interestDue) },
                      { key: 'chargesDue', label: 'Charges', align: 'right', hideOnMobile: true, render: (r) => money(r.chargesDue) },
                      { key: 'totalDue', label: 'Total', align: 'right', emphasis: true, render: (r) => <span className="font-medium">{money(r.totalDue)}</span> },
                      { key: 'principalBalance', label: 'Balance', align: 'right', render: (r) => money(r.principalBalance) },
                    ]}
                  />
                </div>
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
