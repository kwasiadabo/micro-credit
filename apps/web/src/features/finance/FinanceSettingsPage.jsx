import { useEffect, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { REGIONS, WHT_CATEGORIES } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { moneyPlain, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, PageHeader, Select } from '../../components/ui.jsx';
import { useFinanceSettings } from '../accounting/common.jsx';

const label = { NONE: 'None', GOODS: 'Goods', WORKS: 'Works', SERVICES: 'Services', RENT_RESIDENTIAL: 'Rent – residential', RENT_COMMERCIAL: 'Rent – commercial' };

const COMMITTEE = [['name', 'Name', 'text'], ['designation', 'Designation', 'text'], ['qualification', 'Qualification', 'text'], ['appointed', 'Appointed', 'date'], ['phone', 'Phone', 'text'], ['card', 'Ghana Card no.', 'text'], ['meetings', 'Meetings attended this year', 'number']];

export default function FinanceSettingsPage() {
  const { can } = useAuth();
  const manage = can('accounting.manage');
  const { data, isLoading } = useFinanceSettings();
  const [f, setF] = useState(null);
  useEffect(() => {
    if (data) setF({
      tax: { ...data.tax, rates: data.tax.rates.map((r) => ({ ...r, ratePct: String(r.ratePct) })), whtThreshold: moneyPlain(data.tax.whtThreshold), wht: Object.fromEntries(Object.entries(data.tax.wht).map(([k, v]) => [k, String(v)])) },
      payroll: { ...data.payroll, ssnitCeiling: moneyPlain(data.payroll.ssnitCeiling), payeBands: data.payroll.payeBands.map(([w, r]) => [w == null ? '' : moneyPlain(w), String(r)]) },
      prudential: Object.fromEntries(Object.entries(data.prudential).map(([k, v]) => [k, String(v)])),
      bog: { ...data.bog, boardMeetings: String(data.bog.boardMeetings ?? 0), committee: data.bog.committee.map((m) => ({ ...m, appointed: m.appointed ?? '', meetings: String(m.meetings ?? 0) })) },
    });
  }, [data]);
  const save = useAction(() => api.put('/finance/settings', {
    tax: { vatRegistered: f.tax.vatRegistered, rates: f.tax.rates.filter((r) => r.code && r.name), whtThreshold: f.tax.whtThreshold, wht: f.tax.wht },
    payroll: { ssnitEmployeePct: f.payroll.ssnitEmployeePct, ssnitEmployerPct: f.payroll.ssnitEmployerPct, tier1Pct: f.payroll.tier1Pct, tier2Pct: f.payroll.tier2Pct, ssnitCeiling: f.payroll.ssnitCeiling, autoPrepare: f.payroll.autoPrepare, prepareDay: f.payroll.prepareDay, payDay: f.payroll.payDay, remindStatutoryDay: f.payroll.remindStatutoryDay, payeBands: f.payroll.payeBands.map(([w, r], i, all) => [i === all.length - 1 || w === '' ? null : w, r]) },
    prudential: f.prudential,
    bog: { ...f.bog, boardMeetings: f.bog.boardMeetings || 0, committee: f.bog.committee.filter((m) => m.name.trim()).map((m) => ({ ...m, appointed: m.appointed || null, meetings: m.meetings || 0 })) },
  }), { success: 'Tax and payroll settings saved', invalidate: ['finance-settings'] });
  if (isLoading || !f) return <Loading />;
  const set = (path, v) => setF((x) => { const y = structuredClone(x); const ks = path.split('.'); let o = y; ks.slice(0, -1).forEach((k) => (o = o[k])); o[ks.at(-1)] = v; return y; });
  const inp = (path, props = {}) => <Input disabled={!manage} inputMode="decimal" value={path.split('.').reduce((o, k) => o[k], f)} onChange={(e) => set(path, e.target.value)} {...props} />;
  return (
    <>
      <PageHeader title="Tax & payroll settings" subtitle="Rates used for supplier bills, withholding tax, payroll and the Bank of Ghana returns. Check them whenever the law changes." actions={manage && <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="VAT and levies on purchases">
          <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" disabled={!manage} className="size-4 accent-brand-700" checked={f.tax.vatRegistered} onChange={(e) => set('tax.vatRegistered', e.target.checked)} />The company is VAT-registered (input VAT can be claimed)</label>
          <div className="space-y-2">
            {f.tax.rates.map((r, i) => (
              <div key={i} className="grid grid-cols-[6rem_1fr_6rem_auto] gap-2">
                <Input disabled={!manage} value={r.code} onChange={(e) => set(`tax.rates.${i}.code`, e.target.value.toUpperCase())} aria-label="Code" />
                <Input disabled={!manage} value={r.name} onChange={(e) => set(`tax.rates.${i}.name`, e.target.value)} aria-label="Name" />
                <Input disabled={!manage} inputMode="decimal" value={r.ratePct} onChange={(e) => set(`tax.rates.${i}.ratePct`, e.target.value)} aria-label="Rate %" />
                {manage && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove" onClick={() => setF((x) => ({ ...x, tax: { ...x.tax, rates: x.tax.rates.filter((_, j) => j !== i) } }))} />}
              </div>
            ))}
          </div>
          {manage && <Button className="mt-2" size="sm" variant="secondary" icon={Plus} onClick={() => setF((x) => ({ ...x, tax: { ...x.tax, rates: [...x.tax.rates, { code: '', name: '', ratePct: '0' }] } }))}>Add rate</Button>}
          <p className="mt-2 text-xs text-slate-500">From 1 January 2026: VAT 15%, NHIL 2.5%, GETFund 2.5% on the same base; the COVID-19 levy is abolished.</p>
        </Card>
        <Card title="Withholding tax on supplier payments">
          <Field label="Only on payments above (GH₵)" className="mb-3 max-w-xs">{inp('tax.whtThreshold')}</Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{WHT_CATEGORIES.filter((c) => c !== 'NONE').map((c) => <Field key={c} label={`${label[c]} %`}>{inp(`tax.wht.${c}`)}</Field>)}</div>
        </Card>
        <Card title="Monthly payroll schedule" className="lg:col-span-2">
          <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" disabled={!manage} className="size-4 accent-brand-700" checked={f.payroll.autoPrepare} onChange={(e) => set('payroll.autoPrepare', e.target.checked)} />Prepare each month's payroll automatically from the employee records (approved commission included)</label>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Prepare on day" hint="1–28 of each month">{inp('payroll.prepareDay', { inputMode: 'numeric' })}</Field>
            <Field label="Pay day" hint="Reminder if not approved and paid by then">{inp('payroll.payDay', { inputMode: 'numeric' })}</Field>
            <Field label="PAYE and SSNIT reminder on day" hint="Of the next month (PAYE due 15th, SSNIT 14th)">{inp('payroll.remindStatutoryDay', { inputMode: 'numeric' })}</Field>
          </div>
          <p className="mt-2 text-xs text-slate-500">The prepared payroll still needs approval by someone with payroll responsibility; approving it books the salary costs, PAYE, SSNIT and tier 2, and recording the payment books the money paid out. People who run payroll are texted when it is ready, on pay day if it is still waiting, and before PAYE and SSNIT fall due.</p>
        </Card>
        <Card title="SSNIT">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Employee % of basic">{inp('payroll.ssnitEmployeePct')}</Field>
            <Field label="Employer % of basic">{inp('payroll.ssnitEmployerPct')}</Field>
            <Field label="Tier 1 % (to SSNIT)">{inp('payroll.tier1Pct')}</Field>
            <Field label="Tier 2 % (to trustee)">{inp('payroll.tier2Pct')}</Field>
            <Field label="Monthly ceiling (GH₵)">{inp('payroll.ssnitCeiling')}</Field>
          </div>
        </Card>
        <Card title="PAYE monthly bands (resident individuals)">
          <div className="space-y-2">
            {f.payroll.payeBands.map(([w, r], i) => (
              <div key={i} className="grid grid-cols-[1fr_6rem_auto] items-center gap-2 text-sm">
                {i === f.payroll.payeBands.length - 1 ? <span className="text-slate-600">Above that</span> : <Input disabled={!manage} inputMode="decimal" value={w} onChange={(e) => set(`payroll.payeBands.${i}.0`, e.target.value)} aria-label={`Band ${i + 1} width (GH₵)`} placeholder={i === 0 ? 'First GH₵' : 'Next GH₵'} />}
                <Input disabled={!manage} inputMode="decimal" value={r} onChange={(e) => set(`payroll.payeBands.${i}.1`, e.target.value)} aria-label={`Band ${i + 1} rate %`} />
                <span className="text-xs text-slate-500">%</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Width of each band in GH₵ a month, then its rate. GRA 2026 table: 588 at 0%, 80 at 5%, 100 at 10%, 2,900 at 17.5%, 16,000 at 25%, 30,332 at 30%, the rest at 35%.</p>
        </Card>
        <Card title="Bank of Ghana minimums">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Capital adequacy %">{inp('prudential.minCapitalAdequacyPct')}</Field>
            <Field label="Liquidity %">{inp('prudential.minLiquidityPct')}</Field>
            <Field label="Single borrower % of equity">{inp('prudential.largeExposurePct')}</Field>
          </div>
          <p className="mt-2 text-xs text-slate-500">Set these to the requirements of your licence tier.</p>
        </Card>
        <Card title="Bank of Ghana return: the company" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Proprietor">{inp('bog.proprietor', { inputMode: 'text' })}</Field>
            <Field label="Membership number" hint="MCAG membership or licence number">{inp('bog.membershipNo', { inputMode: 'text' })}</Field>
            <Field label="Town">{inp('bog.town', { inputMode: 'text' })}</Field>
            <Field label="Region"><Select disabled={!manage} value={f.bog.region} onChange={(e) => set('bog.region', e.target.value)} placeholder="Choose a region" options={REGIONS.map((r) => ({ value: r, label: r }))} /></Field>
            <Field label="Digital address">{inp('bog.digitalAddress', { inputMode: 'text' })}</Field>
            <Field label="Board meetings held in the period">{inp('bog.boardMeetings', { inputMode: 'numeric' })}</Field>
          </div>
          <h3 className="mt-5 mb-2 text-sm font-semibold text-slate-700">Advisory committee</h3>
          <div className="space-y-3">
            {f.bog.committee.map((m, i) => (
              <div key={i} className="grid items-end gap-2 border-b border-slate-100 pb-3 sm:grid-cols-2 lg:grid-cols-4">
                {COMMITTEE.map(([k, name, type]) => <Field key={k} label={name}>{inp(`bog.committee.${i}.${k}`, { type, inputMode: undefined, 'aria-label': `Member ${i + 1}: ${name}` })}</Field>)}
                {manage && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setF((x) => ({ ...x, bog: { ...x.bog, committee: x.bog.committee.filter((_, j) => j !== i) } }))}>Remove</Button>}
              </div>
            ))}
          </div>
          {manage && <Button className="mt-2" size="sm" variant="secondary" icon={Plus} onClick={() => setF((x) => ({ ...x, bog: { ...x.bog, committee: [...x.bog.committee, { name: '', designation: '', qualification: '', appointed: '', phone: '', card: '', meetings: '0' }] } }))}>Add member</Button>}
          <p className="mt-2 text-xs text-slate-500">Printed on the profile and committee sheets of the full return (Reports → Bank of Ghana). The company name, address, phone and email come from the company settings.</p>
        </Card>
      </div>
    </>
  );
}

export function ExportPage() {
  const first = `${todayIso().slice(0, 7)}-01`;
  const [f, setF] = useState({ format: 'xero', from: first, to: todayIso() });
  return (
    <>
      <PageHeader title="Export to QuickBooks or Xero" subtitle="Download the general ledger as an import file. Create the same account codes in the other system first (export the chart of accounts)." />
      <Card className="max-w-2xl">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Format" className="sm:col-span-3">
            <Select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })} options={[{ value: 'xero', label: 'Xero — manual journals (CSV)' }, { value: 'quickbooks', label: 'QuickBooks Online — journal entries (CSV)' }, { value: 'iif', label: 'QuickBooks Desktop — general journal (IIF)' }, { value: 'accounts', label: 'Chart of accounts (CSV)' }]} />
          </Field>
          {f.format !== 'accounts' && (
            <>
              <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
              <Field label="To"><Input type="date" max={todayIso()} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
            </>
          )}
        </div>
        <Button className="mt-4" icon={Download} onClick={() => api.file('/finance/export', f.format === 'accounts' ? { format: 'accounts' } : f, { download: true })}>Download</Button>
        <p className="mt-3 text-xs text-slate-500">Each journal keeps its number in the narration, and the branch goes in as a tracking category (Xero) or location (QuickBooks). Amounts are exported tax-exempt, as recorded here.</p>
      </Card>
    </>
  );
}
