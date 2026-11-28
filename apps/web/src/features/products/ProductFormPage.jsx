import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useFieldArray, useForm } from 'react-hook-form';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { CHARGE_TIMINGS, COMPONENTS, DEFAULT_CALENDAR, FREQUENCIES, GRACE_LIMITS, GRACE_UNITS, PENALTY_MODES, RATE_BASES, firstPaymentDate, graceEndDate } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, graceText, humanize, moneyPlain, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '../../components/ui.jsx';

const opts = (list) => list.map((v) => ({ value: v, label: humanize(v) }));
const BASIS_HELP = {
  PER_ANNUM: 'Yearly rate, pro-rated to the loan term',
  PER_MONTH: 'Monthly rate × number of months in the term',
  PER_PERIOD: 'Rate charged for every instalment period',
  PER_LOAN: 'One flat rate for the whole loan',
};

export default function ProductFormPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const existing = useApi('product', `/products/${id}`, undefined, { enabled: !!id });
  const { register, handleSubmit, reset, watch, control } = useForm({
    defaultValues: {
      code: '', name: '', description: '', minPrincipal: '', maxPrincipal: '', minInstalments: 1, maxInstalments: 12,
      frequencies: ['MONTHLY'], ratePct: '', rateBasis: 'PER_MONTH', graceDays: 0, graceUnit: 'DAYS', penaltyMode: 'NONE', penaltyAmount: '', penaltyRatePct: '',
      penaltyGraceDays: 0, penaltyCapPct: '', defaultDpdThreshold: 30, allocationOrder: ['PENALTY', 'CHARGES', 'INTEREST', 'PRINCIPAL'], requireGuarantor: false, active: true, charges: [],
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
      frequencies: p.frequencies.split(','),
      allocationOrder: p.allocationOrder.split(','),
      charges: (p.charges ?? []).map((c) => ({ ...c, amount: c.amount ? moneyPlain(c.amount) : '', ratePct: c.ratePct == null ? '' : String(Number(c.ratePct)) })),
    });
  }, [existing.data, reset]);

  const save = useAction((b) => (id ? api.put(`/products/${id}`, b) : api.post('/products', b)), {
    success: 'Product saved',
    invalidate: ['products', 'product'],
    onSuccess: () => nav('/products'),
  });

  const submit = (v) => {
    const nul = (x) => (x === '' || x == null ? null : String(x));
    save.mutate({
      code: v.code, name: v.name, description: v.description || null, minPrincipal: v.minPrincipal, maxPrincipal: v.maxPrincipal,
      minInstalments: Number(v.minInstalments), maxInstalments: Number(v.maxInstalments), frequencies: v.frequencies, ratePct: String(v.ratePct), rateBasis: v.rateBasis,
      graceDays: Number(v.graceDays || 0), graceUnit: v.graceUnit, penaltyMode: v.penaltyMode, penaltyAmount: v.penaltyAmount || '0', penaltyRatePct: nul(v.penaltyRatePct), penaltyGraceDays: Number(v.penaltyGraceDays),
      penaltyCapPct: nul(v.penaltyCapPct), defaultDpdThreshold: Number(v.defaultDpdThreshold), allocationOrder: v.allocationOrder, requireGuarantor: !!v.requireGuarantor, active: !!v.active,
      charges: v.charges.map((c) => ({ code: c.code, name: c.name, calcType: c.calcType, timing: c.timing, amount: c.calcType === 'FIXED' ? c.amount : '0', ratePct: c.calcType === 'PERCENT' ? String(c.ratePct) : null })),
    });
  };

  if (id && existing.isLoading) return <Loading />;
  const mode = watch('penaltyMode');
  const basis = watch('rateBasis');
  const order = watch('allocationOrder');

  return (
    <form onSubmit={handleSubmit(submit)}>
      <PageHeader
        back={<Link to="/products" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Products</Link>}
        title={id ? `Edit ${existing.data?.name}` : 'New credit product'}
        actions={<Button type="submit" loading={save.isPending}>Save product</Button>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Product">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Code *"><Input {...register('code', { required: true })} className="uppercase" /></Field>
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
          <Card title="Interest (flat rate)">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Rate (%) *"><Input inputMode="decimal" {...register('ratePct', { required: true })} /></Field>
              <Field label="Rate basis" hint={BASIS_HELP[basis]}><Select {...register('rateBasis')} options={opts(RATE_BASES)} /></Field>
            </div>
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

        <Card
          title="Charges"
          className="lg:col-span-2"
          actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => charges.append({ code: '', name: '', calcType: 'PERCENT', ratePct: '', amount: '', timing: 'UPFRONT_DEDUCTED' })}>Add charge</Button>}
        >
          {charges.fields.length === 0 && <p className="text-sm text-slate-500">No charges. Add processing fees, insurance, admin or collection fees here.</p>}
          <div className="space-y-2">
            {charges.fields.map((f, i) => {
              const calc = watch(`charges.${i}.calcType`);
              return (
                <div key={f.id} className="grid items-end gap-2 sm:grid-cols-[7rem_1fr_8rem_8rem_12rem_auto]">
                  <Field label="Code"><Input {...register(`charges.${i}.code`, { required: true })} className="uppercase" /></Field>
                  <Field label="Name"><Input {...register(`charges.${i}.name`, { required: true })} /></Field>
                  <Field label="Type"><Select {...register(`charges.${i}.calcType`)} options={[{ value: 'PERCENT', label: '% of principal' }, { value: 'FIXED', label: 'Fixed amount' }]} /></Field>
                  {calc === 'FIXED' ? (
                    <Field label="Amount (GH₵)"><Input inputMode="decimal" {...register(`charges.${i}.amount`)} /></Field>
                  ) : (
                    <Field label="Rate (%)"><Input inputMode="decimal" {...register(`charges.${i}.ratePct`)} /></Field>
                  )}
                  <Field label="When charged"><Select {...register(`charges.${i}.timing`)} options={opts(CHARGE_TIMINGS)} /></Field>
                  <Button variant="ghost" icon={Trash2} onClick={() => charges.remove(i)} aria-label="Remove charge" />
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Upfront deducted: taken from the cash paid out. Upfront paid: paid by the customer at disbursement. Capitalised: spread evenly over the instalments. Per instalment: charged on every instalment (a percentage is of that instalment&apos;s principal plus interest).
          </p>
        </Card>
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
