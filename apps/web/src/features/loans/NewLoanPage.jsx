import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Lock, Plus, Receipt, Search, Wallet } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useProducts, toOptions } from '../../lib/lookups.js';
import { useAuth } from '../../lib/auth.jsx';
import GuarantorModal from '../customers/GuarantorModal.jsx';
import { date, dateDay, fullName, graceText, humanize, money, moneyPlain, todayIso, upfrontFor } from '../../lib/format.js';
import { BUSINESS_SECTORS, SECTOR_LABELS, RECOMMENDATION_LABELS, RECOMMENDATIONS, UPFRONT_PAYMENT_METHODS, affordability, monthlyEquivalent, toMinor } from '@mc/shared';
import { Button, Card, DescList, ErrorBox, Field, Input, PageHeader, Select, Spinner, Table, Textarea } from '../../components/ui.jsx';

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

const toMinorOr0 = (v) => { try { return v ? toMinor(v) : 0; } catch { return 0; } };

/** Income, expenses and other lenders' repayments a month, with the debt-to-income ratio worked out live. */
function AffordabilityCard({ value: a, onChange, instalment, frequency, maxDtiPct }) {
  const set = (k) => (e) => onChange({ ...a, [k]: e.target.value });
  const r = instalment && frequency ? affordability({ income: toMinorOr0(a.monthlyIncome), expenses: toMinorOr0(a.monthlyExpenses), otherDebts: toMinorOr0(a.otherDebts), instalmentMonthly: monthlyEquivalent(instalment, frequency) }, maxDtiPct) : null;
  return (
    <Card title="Affordability" className="mt-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Income a month (GH₵)"><Input inputMode="decimal" value={a.monthlyIncome} onChange={set('monthlyIncome')} /></Field>
        <Field label="Expenses a month (GH₵)"><Input inputMode="decimal" value={a.monthlyExpenses} onChange={set('monthlyExpenses')} /></Field>
        <Field label="Other lenders a month (GH₵)" hint="Blank = from the credit bureau check"><Input inputMode="decimal" value={a.otherDebts} onChange={set('otherDebts')} /></Field>
      </div>
      {r?.known ? (
        <p className={`mt-3 rounded-lg px-3 py-2 text-sm ring-1 ${r.withinLimit ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-rose-50 text-rose-900 ring-rose-200'}`}>
          Repayments would take <b>{r.dtiPct}%</b> of income (limit {maxDtiPct}%) and leave <b>{money(r.disposable)}</b> a month after expenses.
          {!r.withinLimit && ' The approver will have to give a reason to approve it.'} Loans already running with us are added when the application is saved.
        </p>
      ) : <p className="mt-3 text-xs text-slate-500">Enter the income to check the loan is affordable. The approver sees the result with the credit score.</p>}
    </Card>
  );
}

/**
 * Take the registration fee and collateral with the application (optional): the same payment as the loan page's
 * Record fee & collateral, dated today, saved with the application or not at all.
 */
function UpfrontNowCard({ value: p, onChange, upfront: u, reuse: r }) {
  const set = (k) => (e) => onChange({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const reusing = !!(r?.usable > 0 && p.useHeld);
  const usedHere = !reusing ? 0 : p.method === 'SAVINGS' ? r.carry : r.usable;
  return (
    <Card title="Fee & collateral" className="mt-4">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={p.now} onChange={set('now')} />
        <span><b>Take the payment now</b>: {money(u.total - usedHere)} ({[u.fee > 0 && `fees ${money(u.fee)}`, u.collateral > 0 && `collateral ${money(Math.max(0, u.collateral - usedHere))}`].filter(Boolean).join(' + ')}). Leave unticked to record it later on the loan page.</span>
      </label>
      {p.now && (
        <>
          {r?.usable > 0 && (
            <label className="mt-3 flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={p.useHeld} onChange={set('useHeld')} />
              <span>Use the <b>{money(r.usable)}</b> the customer already has as collateral{r.topUp > 0 ? <> and collect a top-up of <b>{money(r.topUp)}</b></> : ''}.</span>
            </label>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Method"><Select value={p.method} onChange={set('method')} options={UPFRONT_PAYMENT_METHODS.map((m) => ({ value: m, label: m === 'SAVINGS' ? "From the customer's collateral" : humanize(m) }))} /></Field>
            {p.method !== 'CASH' && p.method !== 'SAVINGS' && <Field label="Reference"><Input value={p.reference} onChange={set('reference')} placeholder="MoMo / transfer / cheque ref." /></Field>}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {p.method === 'SAVINGS'
              ? 'The fee is taken from the free collateral balance and the collateral is locked where it is.'
              : 'The collateral goes into the customer\'s collateral account (opened if they have none) and is locked until the loan is repaid.'}
            {' '}Dated today, with a receipt under Receipts. If the payment can't be taken, the application isn't saved either.
          </p>
        </>
      )}
    </Card>
  );
}

export default function NewLoanPage() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const products = useProducts();
  const preset = useApi('customer', `/customers/${sp.get('customerId')}`, undefined, { enabled: !!sp.get('customerId') });
  const [customer, setCustomer] = useState(null);
  const [f, setF] = useState({ productId: '', principal: '', instalments: '', frequency: '', firstRepaymentDate: '', guarantorId: '', purpose: '', sector: '', recommendation: '', recommendationNotes: '' });
  const [aff, setAff] = useState({ monthlyIncome: '', monthlyExpenses: '', otherDebts: '' });
  const [pay, setPay] = useState({ now: false, method: 'CASH', reference: '', useHeld: true });
  const compliance = useApi('compliance-settings', '/compliance/settings');
  useEffect(() => {
    if (customer) setAff((a) => ({ ...a, monthlyIncome: customer.monthlyIncome != null ? moneyPlain(customer.monthlyIncome) : '', monthlyExpenses: customer.monthlyExpenses != null ? moneyPlain(customer.monthlyExpenses) : '' }));
  }, [customer?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => preset.data && setCustomer(preset.data), [preset.data]);

  const detail = useApi('customer', `/customers/${customer?.id}`, undefined, { enabled: !!customer?.id });
  // A loan can only be booked for a customer who has a loan officer.
  const noOfficer = !!customer && !(detail.data ?? customer).officerId;
  // Top-up: this loan will settle the customer's current loan when it is paid out.
  const topUpOf = sp.get('topUpOf');
  const quote = useApi('settle-quote', `/loans/${topUpOf}/settlement-quote`, undefined, { enabled: !!topUpOf });
  const product = useMemo(() => products.data?.find((p) => String(p.id) === String(f.productId)), [products.data, f.productId]);
  const freqs = product?.frequencies.split(',') ?? [];
  useEffect(() => {
    if (product) setF((x) => ({ ...x, frequency: freqs.includes(x.frequency) ? x.frequency : freqs[0], instalments: x.instalments || String(product.minInstalments) }));
  }, [product]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  // Guarantor: pick one on the customer's record, or add one here (kept on the customer for later loans too).
  const { can } = useAuth();
  const canAddGuarantor = can('customers.manage');
  const guarantors = detail.data?.guarantors;
  const needsGuarantor = !!product?.requireGuarantor;
  const [guarantorPopup, setGuarantorPopup] = useState(false);
  const [askedFor, setAskedFor] = useState(null); // customer + product the popup already opened for by itself
  useEffect(() => {
    const key = `${customer?.id}:${product?.id}`;
    if (needsGuarantor && canAddGuarantor && guarantors && guarantors.length === 0 && askedFor !== key) {
      setAskedFor(key);
      setGuarantorPopup(true);
    }
  }, [needsGuarantor, guarantors, customer?.id, product?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only one guarantor on file and the product needs one: choose them.
  useEffect(() => {
    if (needsGuarantor && !f.guarantorId && guarantors?.length === 1) setF((x) => ({ ...x, guarantorId: String(guarantors[0].id) }));
  }, [needsGuarantor, guarantors]); // eslint-disable-line react-hooks/exhaustive-deps
  const guarantorMissing = needsGuarantor && !f.guarantorId;
  const terms = useDebounced({ productId: Number(f.productId), principal: f.principal, instalments: Number(f.instalments), frequency: f.frequency, firstRepaymentDate: f.firstRepaymentDate || undefined });
  const ready = terms.productId && Number(terms.principal) > 0 && terms.instalments > 0 && terms.frequency;
  const settings = useApi('settings', '/calendar/settings');
  const preview = useQuery({
    queryKey: ['preview', terms],
    queryFn: () => api.post('/loans/preview-schedule', { ...terms, disbursementDate: todayIso() }),
    enabled: !!ready,
    retry: false,
  });

  const s = preview.data;
  const upfront = s && settings.data ? upfrontFor(s.totals.principal, settings.data, product) : null;
  // Collateral the customer already has (free savings; held on the loan being topped up) counts towards it.
  const reuse = useApi('reusable-collateral', '/loans/reusable-collateral', { customerId: customer?.id, amount: upfront?.collateral, topUpOf: topUpOf || undefined }, { enabled: !!(customer?.id && upfront?.collateral > 0) }).data;
  const canTakePayment = can('repayments.post') && upfront?.total > 0;
  const payNow = canTakePayment && pay.now;
  const apply = useAction(
    () => api.post('/loans', { ...terms, customerId: customer.id, guarantorId: f.guarantorId ? Number(f.guarantorId) : null, purpose: f.purpose || null, sector: f.sector || null, recommendation: f.recommendation || null, recommendationNotes: f.recommendation ? f.recommendationNotes || null : null, topUpOfLoanId: topUpOf ? Number(topUpOf) : null, monthlyIncome: aff.monthlyIncome || null, monthlyExpenses: aff.monthlyExpenses || null, otherDebts: aff.otherDebts || null, upfrontPayment: payNow ? { method: pay.method, reference: pay.reference || null, useHeld: !!(reuse?.usable > 0 && pay.useHeld) } : null }),
    {
      success: (l) => (l.upfront?.paid ? `Loan ${l.loanNo} submitted for approval, fee and collateral recorded (receipt ${l.upfront.receiptNo})` : `Loan ${l.loanNo} submitted for approval`),
      invalidate: ['loans', 'dashboard', 'customer', 'accounts', 'receipts'],
      onSuccess: (l) => nav(`/loans/${l.id}`),
    },
  );

  return (
    <>
      <PageHeader
        back={<Link to="/loans" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Loans</Link>}
        title={topUpOf ? 'Top-up loan application' : 'New loan application'}
        subtitle={topUpOf && quote.data ? `Settles the current loan (about ${money(quote.data.total)} today, after the ${quote.data.rebatePct}% rebate on interest not yet due) when paid out; the customer receives the rest.` : 'The schedule below is a preview from today; it is recalculated from the actual disbursement date.'}
        actions={<Button disabled={!customer || noOfficer || !ready || preview.isError || guarantorMissing} title={guarantorMissing ? 'This product needs a guarantor' : undefined} loading={apply.isPending} icon={payNow ? Receipt : undefined} onClick={() => apply.mutate()}>{payNow ? 'Submit and record payment' : 'Submit for approval'}</Button>}
      />
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Borrower">
            <CustomerPicker value={customer} onChange={setCustomer} />
            {customer && compliance.data?.kycBeforeLoan !== false && (detail.data ?? customer).kycStatus && (detail.data ?? customer).kycStatus !== 'VERIFIED' && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <strong>KYC {(detail.data ?? customer).kycStatus === 'REJECTED' ? 'rejected' : 'not verified'}.</strong> You can submit the application, but it can't be approved or paid out until a manager verifies {customer.firstName}'s identity.
              </p>
            )}
            {noOfficer && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <strong>No loan officer.</strong> A loan can't be booked until this customer is assigned to a loan officer.{' '}
                <Link to={`/customers/${customer.id}/edit`} className="font-medium underline">Edit customer</Link> to choose one, or tick them on Customers → <b>Assign officer</b>.
              </p>
            )}
            {customer && (
              <div className="mt-3 flex items-end gap-2">
                <Field
                  label={needsGuarantor ? 'Guarantor *' : 'Guarantor'}
                  className="flex-1"
                  error={guarantorMissing && guarantors?.length === 0 ? `This product needs a guarantor and ${customer.firstName} has none on file${canAddGuarantor ? ': add one' : ''}.` : undefined}
                  hint={needsGuarantor ? 'Required for this product' : 'Optional'}
                >
                  <Select value={f.guarantorId} onChange={set('guarantorId')} placeholder={needsGuarantor ? 'Choose the guarantor…' : 'None'} options={toOptions(guarantors, (g) => `${g.name} (${g.phone})${g.relationship ? ` — ${g.relationship}` : ''}`)} />
                </Field>
                {canAddGuarantor && (
                  <Button variant="secondary" icon={Plus} className="mb-5" onClick={() => setGuarantorPopup(true)}>
                    Add guarantor
                  </Button>
                )}
              </div>
            )}
            {customer && (
              <GuarantorModal
                open={guarantorPopup}
                customerId={customer.id}
                customerName={fullName(customer)}
                required={needsGuarantor}
                onClose={() => setGuarantorPopup(false)}
                onSaved={(g) => setF((x) => ({ ...x, guarantorId: String(g.id) }))}
              />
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
              <Field label="Purpose"><Input value={f.purpose} onChange={set('purpose')} placeholder="e.g. Restock provisions shop" /></Field>
              <Field label="Sector" hint="What the loan is for, for the Bank of Ghana sector analysis">
                <Select value={f.sector} onChange={set('sector')} placeholder={customer?.sector ? `Customer's: ${SECTOR_LABELS[customer.sector]}` : '—'} options={BUSINESS_SECTORS.map((v) => ({ value: v, label: SECTOR_LABELS[v] }))} />
              </Field>
            </div>
          </Card>
          <Card title="Loan officer's recommendation">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Recommendation" hint="Can also be given later, while the loan is pending"><Select value={f.recommendation} onChange={set('recommendation')} placeholder="Not yet" options={RECOMMENDATIONS.map((v) => ({ value: v, label: RECOMMENDATION_LABELS[v] }))} /></Field>
              {f.recommendation && <Field label="Why" className="sm:col-span-2"><Textarea rows={2} value={f.recommendationNotes} onChange={set('recommendationNotes')} placeholder="What you saw of the business, the customer's character and capacity" /></Field>}
            </div>
          </Card>
          <AffordabilityCard value={aff} onChange={setAff} instalment={s?.rows?.[0]?.totalDue} frequency={f.frequency} maxDtiPct={compliance.data?.maxDtiPct ?? 50} />
          {canTakePayment && <UpfrontNowCard value={pay} onChange={setPay} upfront={upfront} reuse={reuse} />}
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
                      s.disclosure?.apr != null ? ['APR (all costs)', `${s.disclosure.apr.toFixed(2)}%`] : null,
                      s.disclosure ? ['Total cost of credit', money(s.disclosure.totalCostOfCredit)] : null,
                      ['Instalment', money(s.rows[0].totalDue)],
                      ['First payment', date(s.firstDueDate)],
                      s.graceEndDate !== todayIso() && !f.firstRepaymentDate ? ['Grace ends', date(s.graceEndDate)] : null,
                      ['Maturity', date(s.maturityDate)],
                    ]}
                  />
                  {upfront?.total > 0 && (
                    <p className="mt-3 flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                      <Wallet className="mt-0.5 size-4 shrink-0" />
                      <span>Before approval the customer pays <strong>{money(upfront.fee)}</strong> in fees (registration {money(upfront.registrationFee)}{upfront.supportFee ? ` + software support ${money(upfront.supportFee)}` : ''}){upfront.collateral ? <> and cash collateral of <strong>{money(upfront.collateral)}</strong>, held in their collateral account until the loan is repaid</> : ''} — total {money(upfront.total)}.</span>
                    </p>
                  )}
                  {upfront?.collateral > 0 && reuse?.usable > 0 && (
                    <p className="mt-2 flex gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
                      <Lock className="mt-0.5 size-4 shrink-0" />
                      <span>
                        The customer already has <strong>{money(reuse.usable)}</strong> that can be used as collateral for this loan
                        {' '}({[reuse.carry > 0 && `${money(reuse.carry)} held on ${reuse.carriedFrom.loanNo}`, reuse.fromSavings > 0 && `${money(reuse.fromSavings)} free in collateral`].filter(Boolean).join('; ')}).{' '}
                        {reuse.topUp > 0 ? <>Ask them to use it, with a <strong>collateral top-up of {money(reuse.topUp)}</strong>.</> : <>Ask them to use it: no new collateral is needed.</>}
                        {' '}You choose this when recording the fee &amp; collateral.
                      </span>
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
                      { key: 'dueDate', label: 'Due date', primary: true, render: (r) => dateDay(r.dueDate) },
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
