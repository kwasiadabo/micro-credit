import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useFieldArray, useForm } from 'react-hook-form';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { CHARGE_TIMINGS, PROCESSING_FEE, isProcessingFee, COMPONENTS, DEFAULT_CALENDAR, FREQUENCIES, GRACE_LIMITS, GRACE_UNITS, INTEREST_METHODS, INTEREST_METHOD_LABELS, PENALTY_MODES, RATE_BASES, firstPaymentDate, graceEndDate, codeFromName, companyFeeChargeProblem } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, graceText, humanize, moneyPlain, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, PageHeader, Select, StatusBadge, Textarea } from '../../components/ui.jsx';

const opts = (list) => list.map((v) => ({ value: v, label: humanize(v) }));
const BASIS_HELP = {
  PER_ANNUM: 'Yearly rate, pro-rated to the loan term',
  PER_MONTH: 'Monthly rate × number of months in the term',
  PER_PERIOD: 'Rate charged for every instalment period',
  PER_LOAN: 'One flat rate for the whole loan',
};

const METHOD_HELP = {
  FLAT: 'Interest on the full amount borrowed for the whole term; every instalment is the same',
  REDUCING: 'Interest only on what is still owed; equal instalments, cheaper for the customer at the same rate',
  REDUCING_PRINCIPAL: 'Interest only on what is still owed; the same principal each time, so instalments fall',
};

/** Form fields for a product's processing fee, from its PROC charge (if any). */
const procFrom = (c) =>
  c
    ? { procFee: true, procCalc: c.calcType, procRate: c.ratePct == null ? '' : String(Number(c.ratePct)), procAmount: c.amount ? moneyPlain(c.amount) : '' }
    : { procFee: false, procCalc: 'PERCENT', procRate: '', procAmount: '' };

export default function ProductFormPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const existing = useApi('product', `/products/${id}`, undefined, { enabled: !!id });
  const { register, handleSubmit, reset, watch, control } = useForm({
    defaultValues: {
      code: '', name: '', description: '', minPrincipal: '', maxPrincipal: '', minInstalments: 1, maxInstalments: 12,
      frequencies: ['MONTHLY'], interestMethod: 'FLAT', ratePct: '', rateBasis: 'PER_MONTH', graceDays: 0, graceUnit: 'DAYS', penaltyMode: 'NONE', penaltyAmount: '', penaltyRatePct: '',
      penaltyGraceDays: 0, penaltyCapPct: '', collateralPct: '0', defaultDpdThreshold: 30, allocationOrder: ['PENALTY', 'CHARGES', 'INTEREST', 'PRINCIPAL'], requireGuarantor: false, active: true, charges: [],
      procFee: false, procCalc: 'PERCENT', procRate: '', procAmount: '', effectiveFrom: '', changeReason: '',
    },
  });
  const charges = useFieldArray({ control, name: 'charges' });

  useEffect(() => {
    const p = existing.data;
    if (!p) return;
    reset({
      ...p,
      description: p.description ?? '',
      minPrincipal: moneyPlain(p.minPrincipal),
      maxPrincipal: moneyPlain(p.maxPrincipal),
      ratePct: String(Number(p.ratePct)),
      penaltyAmount: p.penaltyAmount ? moneyPlain(p.penaltyAmount) : '',
      penaltyRatePct: p.penaltyRatePct == null ? '' : String(Number(p.penaltyRatePct)),
      penaltyCapPct: p.penaltyCapPct == null ? '' : String(Number(p.penaltyCapPct)),
      collateralPct: String(Number(p.collateralPct ?? 0)),
      frequencies: p.frequencies.split(','),
      allocationOrder: p.allocationOrder.split(','),
      charges: (p.charges ?? []).filter((c) => !isProcessingFee(c)).map((c) => ({ ...c, amount: c.amount ? moneyPlain(c.amount) : '', ratePct: c.ratePct == null ? '' : String(Number(c.ratePct)) })),
      ...procFrom((p.charges ?? []).find(isProcessingFee)),
      effectiveFrom: '',
      changeReason: '',
    });
  }, [existing.data, reset]);

  const save = useAction((b) => (id ? api.put(`/products/${id}`, b) : api.post('/products', b)), {
    success: (p) => (p.change?.status === 'SCHEDULED' ? `Version ${p.change.versionNo} of ${p.code} scheduled from ${date(p.change.effectiveFrom)}` : p.change ? `Product ${p.code} saved as version ${p.change.versionNo}` : `Product ${p.code} saved`),
    invalidate: ['products', 'product', 'product-versions'],
    onSuccess: () => nav('/products'),
  });

  const submit = (v) => {
    const nul = (x) => (x === '' || x == null ? null : String(x));
    save.mutate({
      code: v.code, name: v.name, description: v.description || null, minPrincipal: v.minPrincipal, maxPrincipal: v.maxPrincipal,
      minInstalments: Number(v.minInstalments), maxInstalments: Number(v.maxInstalments), frequencies: v.frequencies, interestMethod: v.interestMethod, ratePct: String(v.ratePct), rateBasis: v.rateBasis,
      graceDays: Number(v.graceDays || 0), graceUnit: v.graceUnit, penaltyMode: v.penaltyMode, penaltyAmount: v.penaltyAmount || '0', penaltyRatePct: nul(v.penaltyRatePct), penaltyGraceDays: Number(v.penaltyGraceDays),
      penaltyCapPct: nul(v.penaltyCapPct), collateralPct: Number(v.collateralPct || 0), defaultDpdThreshold: Number(v.defaultDpdThreshold), allocationOrder: v.allocationOrder, requireGuarantor: !!v.requireGuarantor, active: !!v.active,
      charges: [
        ...(v.procFee ? [{ ...PROCESSING_FEE, calcType: v.procCalc, amount: v.procCalc === 'FIXED' ? v.procAmount : '0', ratePct: v.procCalc === 'PERCENT' ? String(v.procRate) : null }] : []),
        ...v.charges.map((c) => ({ code: c.code, name: c.name, calcType: c.calcType, timing: c.timing, amount: c.calcType === 'FIXED' ? c.amount : '0', ratePct: c.calcType === 'PERCENT' ? String(c.ratePct) : null })),
      ],
      ...(id && { effectiveFrom: v.effectiveFrom || null, changeReason: v.changeReason || null }),
    });
  };

  if (id && existing.isLoading) return <Loading />;
  const mode = watch('penaltyMode');
  const basis = watch('rateBasis');
  const method = watch('interestMethod');
  const feeCharge = (watch('charges') ?? []).some((c) => companyFeeChargeProblem(c.name));
  const order = watch('allocationOrder');
  const procFee = watch('procFee');
  const procCalc = watch('procCalc');

  return (
    <form onSubmit={handleSubmit(submit)}>
      <PageHeader
        back={<Link to="/products" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Products</Link>}
        title={id ? `Edit ${existing.data?.name}` : 'New credit product'}
        actions={<Button type="submit" loading={save.isPending} disabled={feeCharge} title={feeCharge ? 'Remove the registration fee charge first' : undefined}>Save product</Button>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {id && (
          <Card title="When the changes take effect" className="lg:col-span-2">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Takes effect from" hint="Blank = now. A later date schedules the change: it is applied on that day."><Input type="date" min={todayIso()} {...register('effectiveFrom')} /></Field>
              <Field label="Reason for the change" className="sm:col-span-2"><Input {...register('changeReason')} placeholder="e.g. New pricing approved by the board on 2 Dec." /></Field>
            </div>
            <p className="mt-2 text-xs text-slate-500">Every change to the terms is kept as a new version (below). Loans already applied for keep their own terms; new loans use the version in force on the day they are applied for. Offering or withdrawing the product and its description change at once.</p>
          </Card>
        )}
        <Card title="Product">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Code" hint={id ? 'Used on reports and imports' : 'Leave blank: made from the name'}><Input {...register('code')} readOnly={!!id} placeholder={codeFromName(watch('name')) || 'Automatic'} className="uppercase read-only:bg-slate-50" /></Field>
            <Field label="Name *" className="sm:col-span-2"><Input {...register('name', { required: true })} /></Field>
            <Field label="Description" className="sm:col-span-3"><Textarea {...register('description')} /></Field>
            <Field label="Min principal (GH₵) *"><Input inputMode="decimal" {...register('minPrincipal', { required: true })} /></Field>
            <Field label="Max principal (GH₵) *"><Input inputMode="decimal" {...register('maxPrincipal', { required: true })} /></Field>
            <div />
            <Field label="Min instalments"><Input type="number" min={1} {...register('minInstalments')} /></Field>
            <Field label="Max instalments"><Input type="number" min={1} {...register('maxInstalments')} /></Field>
            <div />
          </div>
          <fieldset className="mt-4">
            <legend className="label">Repayment frequencies</legend>
            <div className="flex flex-wrap gap-4">
              {FREQUENCIES.map((f) => (
                <label key={f} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" value={f} {...register('frequencies')} className="size-4 rounded border-slate-300" /> {humanize(f)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-4 flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register('requireGuarantor')} className="size-4 rounded border-slate-300" /> Guarantor required</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register('active')} className="size-4 rounded border-slate-300" /> Active</label>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Interest">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Method" hint={METHOD_HELP[method]} className="sm:col-span-2"><Select {...register('interestMethod')} options={INTEREST_METHODS.map((m) => ({ value: m, label: INTEREST_METHOD_LABELS[m] }))} /></Field>
              <Field label="Rate (%) *"><Input inputMode="decimal" {...register('ratePct', { required: true })} /></Field>
              <Field label="Rate basis" hint={method !== 'FLAT' && basis === 'PER_LOAN' ? 'Reducing balance needs a rate per year, month or period' : BASIS_HELP[basis]}><Select {...register('rateBasis')} options={opts(RATE_BASES)} /></Field>
            </div>
          </Card>
          <Card title="Cash collateral">
            <Field label="Collateral (% of the loan)" hint="Paid into the customer's collateral and locked before approval. 0 = no collateral for this product"><Input inputMode="decimal" {...register('collateralPct')} /></Field>
          </Card>
          <GraceCard register={register} watch={watch} />
          <Card title="Late payment & default">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Penalty" className="sm:col-span-3"><Select {...register('penaltyMode')} options={opts(PENALTY_MODES)} /></Field>
              {mode === 'FIXED_ONCE' && <Field label="Penalty amount (GH₵)"><Input inputMode="decimal" {...register('penaltyAmount')} /></Field>}
              {mode?.startsWith('PERCENT') && <Field label="Penalty rate (%)" hint="Of the overdue instalment"><Input inputMode="decimal" {...register('penaltyRatePct')} /></Field>}
              {mode !== 'NONE' && <Field label="Grace days"><Input type="number" min={0} {...register('penaltyGraceDays')} /></Field>}
              {mode !== 'NONE' && <Field label="Cap (% of instalment)" hint="Blank = no cap"><Input inputMode="decimal" {...register('penaltyCapPct')} /></Field>}
              <Field label="Defaulter after (days past due)"><Input type="number" min={1} {...register('defaultDpdThreshold')} /></Field>
            </div>
          </Card>
          <Card title="Repayment allocation order">
            <div className="grid grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((i) => (
                <Field key={i} label={`${i + 1}${['st', 'nd', 'rd', 'th'][i]}`}><Select {...register(`allocationOrder.${i}`)} options={opts(COMPONENTS)} /></Field>
              ))}
            </div>
            {new Set(order).size !== 4 && <p className="mt-2 text-xs text-rose-600">Each component must appear exactly once.</p>}
          </Card>
        </div>

        <Card title="Processing fee" className="lg:col-span-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" {...register('procFee')} className="size-4 rounded border-slate-300" /> Charge a processing fee on this product
          </label>
          {procFee && (
            <div className="mt-3 grid items-start gap-3 sm:grid-cols-[12rem_10rem]">
              <Field label="Charged as">
                <Select {...register('procCalc')} options={[{ value: 'PERCENT', label: '% of principal' }, { value: 'FIXED', label: 'Fixed amount' }]} />
              </Field>
              {procCalc === 'FIXED' ? (
                <Field label="Fee amount (GH₵) *"><Input inputMode="decimal" {...register('procAmount', { required: procFee })} /></Field>
              ) : (
                <Field label="Fee rate (% of principal) *"><Input inputMode="decimal" {...register('procRate', { required: procFee })} /></Field>
              )}
            </div>
          )}
          <p className="mt-3 text-xs text-slate-500">
            {procFee
              ? 'Deducted from the amount disbursed: the customer receives the principal less this fee, and still repays the full principal.'
              : 'No processing fee. Tick the box to take a percentage of the principal, or a fixed sum, out of the amount disbursed.'}
          </p>
        </Card>

        <Card
          title="Other charges"
          className="lg:col-span-2"
          actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => charges.append({ code: '', name: '', calcType: 'PERCENT', ratePct: '', amount: '', timing: 'UPFRONT_DEDUCTED' })}>Add charge</Button>}
        >
          {charges.fields.length === 0 && <p className="text-sm text-slate-500">No other charges. Add insurance, admin or collection fees here. The registration fee is set in Company settings and applies to every loan, so it doesn't go here.</p>}
          <div className="space-y-2">
            {charges.fields.map((f, i) => {
              const calc = watch(`charges.${i}.calcType`);
              return (
                <div key={f.id} className="grid items-start gap-2 sm:grid-cols-[1fr_8rem_8rem_12rem_auto]">
                  <Field label="Name" error={companyFeeChargeProblem(watch(`charges.${i}.name`)) ?? undefined}><Input {...register(`charges.${i}.name`, { required: true })} /></Field>
                  <Field label="Type"><Select {...register(`charges.${i}.calcType`)} options={[{ value: 'PERCENT', label: '% of principal' }, { value: 'FIXED', label: 'Fixed amount' }]} /></Field>
                  {calc === 'FIXED' ? (
                    <Field label="Amount (GH₵)"><Input inputMode="decimal" {...register(`charges.${i}.amount`)} /></Field>
                  ) : (
                    <Field label="Rate (%)"><Input inputMode="decimal" {...register(`charges.${i}.ratePct`)} /></Field>
                  )}
                  <Field label="When charged"><Select {...register(`charges.${i}.timing`)} options={opts(CHARGE_TIMINGS)} /></Field>
                  <Button variant="ghost" icon={Trash2} className="sm:mt-6" onClick={() => charges.remove(i)} aria-label="Remove charge" />
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Upfront deducted: taken from the cash paid out. Upfront paid: paid by the customer at disbursement. Capitalised: spread evenly over the instalments. Per instalment: charged on every instalment (a percentage is of that instalment&apos;s principal plus interest).
          </p>
        </Card>
        {id && <VersionsCard productId={id} />}
      </div>
    </form>
  );
}

/** Grace before repayments start, with a live example of the first payment date it produces. */
function GraceCard({ register, watch }) {
  const length = Number(watch('graceDays') || 0);
  const unit = watch('graceUnit') || 'DAYS';
  const freqs = watch('frequencies') ?? [];
  const frequency = freqs.includes('MONTHLY') ? 'MONTHLY' : freqs[0];
  let example = null;
  try {
    if (frequency) {
      const today = todayIso();
      example = {
        today,
        end: graceEndDate(today, length, unit),
        first: firstPaymentDate(today, { graceLength: length, graceUnit: unit, frequency, calendar: DEFAULT_CALENDAR }),
        frequency,
      };
    }
  } catch {
    example = null; // out-of-range length — the form shows the limit
  }
  return (
    <Card title="Grace period before repayment">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Length" hint={`0 for none · max ${GRACE_LIMITS[unit]}`}>
          <Input type="number" min={0} max={GRACE_LIMITS[unit]} {...register('graceDays')} />
        </Field>
        <Field label="Unit">
          <Select {...register('graceUnit')} options={GRACE_UNITS.map((u) => ({ value: u, label: humanize(u) }))} />
        </Field>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        Repayments start after the grace period: the first payment is due one repayment period after it ends, moved off weekends and holidays. No interest is charged for the grace period.
      </p>
      {example && (
        <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">
          Example ({humanize(example.frequency).toLowerCase()}): disbursed {date(example.today)} · {graceText(length, unit).toLowerCase()}
          {length > 0 && <> to {date(example.end)}</>} · first payment <strong>{date(example.first)}</strong>
        </p>
      )}
    </Card>
  );
}

const FIELD_LABELS = {
  name: 'Name', currency: 'Currency', minPrincipal: 'Smallest loan', maxPrincipal: 'Largest loan', minInstalments: 'Fewest instalments', maxInstalments: 'Most instalments',
  frequencies: 'Frequencies', interestMethod: 'Interest method', ratePct: 'Rate (%)', rateBasis: 'Rate basis', graceDays: 'Grace length', graceUnit: 'Grace unit',
  penaltyMode: 'Penalty', penaltyAmount: 'Penalty amount', penaltyRatePct: 'Penalty rate (%)', penaltyGraceDays: 'Penalty grace days', penaltyCapPct: 'Penalty cap (%)',
  defaultDpdThreshold: 'Default after (days)', allocationOrder: 'Allocation order', requireGuarantor: 'Guarantor required', collateralPct: 'Cash collateral (%)', charges: 'Charges',
};
const MONEY_FIELDS = ['minPrincipal', 'maxPrincipal', 'penaltyAmount'];
function showValue(field, v) {
  if (v == null || v === '') return '—';
  if (MONEY_FIELDS.includes(field)) return moneyPlain(v);
  if (field === 'charges') return v.length ? v.map((c) => `${c.name} ${c.calcType === 'FIXED' ? moneyPlain(c.amount) : `${Number(c.ratePct)}%`}`).join(', ') : 'none';
  if (Array.isArray(v)) return v.map(humanize).join(', ');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return /^[A-Z_]+$/.test(String(v)) ? humanize(v) : String(v);
}

/** The product's versions: when each took effect, who changed what and why; a scheduled one can be cancelled. */
function VersionsCard({ productId }) {
  const { data } = useApi('product-versions', `/products/${productId}/versions`);
  const cancel = useAction((vid) => api.del(`/products/${productId}/versions/${vid}`), { success: 'Scheduled change cancelled', invalidate: ['product-versions'] });
  return (
    <Card title="Versions" className="lg:col-span-2">
      {!data?.length ? <p className="text-sm text-slate-500">No versions yet: the first change starts the history.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {data.map((v) => (
            <li key={v.id} className="py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Version {v.versionNo}</span>
                <StatusBadge status={v.status} />
                <span className="text-slate-500">{v.status === 'SCHEDULED' ? 'from' : 'in force from'} {date(v.effectiveFrom)}{v.creator ? ` · ${v.creator.name}` : ''}</span>
                {v.status === 'SCHEDULED' && <Button size="sm" variant="ghost" type="button" loading={cancel.isPending} onClick={() => cancel.mutate(v.id)}>Cancel change</Button>}
              </div>
              {v.reason && <p className="mt-0.5 text-slate-600">{v.reason}</p>}
              {v.changes?.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                  {v.changes.map((c) => <li key={c.field}>{FIELD_LABELS[c.field] ?? c.field}: {showValue(c.field, c.from)} → <b>{showValue(c.field, c.to)}</b></li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
