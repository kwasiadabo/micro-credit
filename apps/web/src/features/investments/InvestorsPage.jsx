import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { companyWide } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useList } from '../../lib/hooks.js';
import { useBranches, toOptions } from '../../lib/lookups.js';
import { money } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Pagination, Select, Table, Textarea, pageStart } from '../../components/ui.jsx';
import { ID_TYPES, METHOD, MONEY_METHODS } from './common.jsx';

export default function InvestorsPage() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('ACTIVE');
  const { data, isLoading } = useList('investors', '/investments/investors', { q: q || undefined, page, status: status || undefined });
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader title="Investors" subtitle="People and companies who place money with us. Register them once; each investment is captured on their page." actions={can('investments.capture') && <Button icon={Plus} onClick={() => setOpen(true)}>Register investor</Button>} />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Name, investor no., phone or ID" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search investors" />
          </div>
          <Select className="w-36" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder="Any status" options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }]} />
        </div>
        {isLoading ? <Loading /> : (
          <>
            <Table
              rows={data?.data}
              startIndex={pageStart(data?.meta)}
              onRowClick={(i) => nav(`/investments/investors/${i.id}`)}
              columns={[
                { key: 'n', label: 'Investor', primary: true, render: (i) => <span className="font-medium">{i.name}<span className="block text-xs font-normal text-slate-500">{i.investorNo} · {i.type === 'COMPANY' ? 'Company' : 'Individual'}</span></span> },
                { key: 'p', label: 'Phone', render: (i) => i.phone },
                { key: 'b', label: 'Branch', render: (i) => i.branch?.name },
                { key: 'r', label: 'Running', align: 'right', render: (i) => i.running.count || '—' },
                { key: 'a', label: 'Invested now', align: 'right', emphasis: true, render: (i) => (i.running.amount ? money(i.running.amount) : '—') },
                { key: 't', label: 'Tax', render: (i) => (i.whtExempt ? <Badge tone="blue">Exempt</Badge> : '') },
              ]}
              empty={<p className="py-10 text-center text-sm text-slate-500">No investors{q ? ' match' : ' yet'}.</p>}
            />
            <Pagination meta={data?.meta} onPage={setPage} />
          </>
        )}
      </Card>
      {open && <InvestorModal onClose={() => setOpen(false)} onSaved={(i) => nav(`/investments/investors/${i.id}`)} />}
    </>
  );
}

/** Register or edit an investor. */
export function InvestorModal({ investor: v = {}, onClose, onSaved }) {
  const { user } = useAuth();
  const branches = useBranches();
  const wide = companyWide(user);
  const [f, setF] = useState({
    type: v.type ?? 'INDIVIDUAL', name: v.name ?? '', branchId: String(v.branchId ?? (wide ? '' : user.branchId ?? '')), idType: v.idType ?? 'GHANA_CARD', idNumber: v.idNumber ?? '', tin: v.tin ?? '', dateOfBirth: v.dateOfBirth ?? '',
    phone: v.phone ?? '', email: v.email ?? '', address: v.address ?? '', occupation: v.occupation ?? '', contactPerson: v.contactPerson ?? '', nextOfKinName: v.nextOfKinName ?? '', nextOfKinPhone: v.nextOfKinPhone ?? '', nextOfKinRelation: v.nextOfKinRelation ?? '',
    payoutMethod: v.payoutMethod ?? 'MOBILE_MONEY', bankName: v.bankName ?? '', bankBranch: v.bankBranch ?? '', bankAccountName: v.bankAccountName ?? '', bankAccountNumber: v.bankAccountNumber ?? '', momoNumber: v.momoNumber ?? '', momoName: v.momoName ?? '',
    whtExempt: v.whtExempt ?? false, whtExemptReason: v.whtExemptReason ?? '', smsOptOut: v.smsOptOut ?? false, status: v.status ?? 'ACTIVE', notes: v.notes ?? '',
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const company = f.type === 'COMPANY';
  const body = Object.fromEntries(Object.entries({ ...f, branchId: f.branchId ? Number(f.branchId) : null }).map(([k, x]) => [k, x === '' ? null : x]));
  const save = useAction(() => (v.id ? api.put(`/investments/investors/${v.id}`, body) : api.post('/investments/investors', body)), {
    success: (r) => (v.id ? `${r.name} saved` : `${r.name} registered as ${r.investorNo}`),
    invalidate: ['investors', 'investor'],
    onSuccess: (r) => { onClose(); onSaved?.(r); },
  });
  return (
    <Modal open onClose={onClose} wide title={v.id ? `Edit ${v.name}` : 'Register an investor'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.name || !f.phone || (wide && !v.id && !f.branchId) || (f.whtExempt && !f.whtExemptReason)} onClick={() => save.mutate()}>{v.id ? 'Save' : 'Register'}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Investor is"><Select value={f.type} onChange={set('type')} options={[{ value: 'INDIVIDUAL', label: 'A person' }, { value: 'COMPANY', label: 'A company or group' }]} /></Field>
        <Field label={company ? 'Registered name *' : 'Full name *'} className="sm:col-span-2"><Input value={f.name} onChange={set('name')} /></Field>
        {wide && !v.id && <Field label="Branch *"><Select value={f.branchId} onChange={set('branchId')} placeholder="Choose" options={toOptions(branches.data)} /></Field>}
        <Field label="ID type"><Select value={f.idType} onChange={set('idType')} options={Object.entries(ID_TYPES).filter(([k]) => (company ? k === 'COMPANY_REG' || k === 'GHANA_CARD' : k !== 'COMPANY_REG')).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label={company ? 'Registration no.' : 'ID number'}><Input value={f.idNumber} onChange={set('idNumber')} placeholder={f.idType === 'GHANA_CARD' ? 'GHA-123456789-0' : ''} /></Field>
        <Field label="TIN" hint="For the withholding tax return"><Input value={f.tin} onChange={set('tin')} /></Field>
        {!company && <Field label="Date of birth"><Input type="date" value={f.dateOfBirth} onChange={set('dateOfBirth')} /></Field>}
        {company && <Field label="Contact person"><Input value={f.contactPerson} onChange={set('contactPerson')} /></Field>}
        <Field label="Phone *"><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        {!company && <Field label="Occupation"><Input value={f.occupation} onChange={set('occupation')} /></Field>}
        {!company && (
          <>
            <Field label="Next of kin"><Input value={f.nextOfKinName} onChange={set('nextOfKinName')} /></Field>
            <Field label="Next of kin's phone"><Input value={f.nextOfKinPhone} onChange={set('nextOfKinPhone')} /></Field>
            <Field label="Relationship"><Input value={f.nextOfKinRelation} onChange={set('nextOfKinRelation')} /></Field>
          </>
        )}
      </div>
      <h4 className="mt-4 mb-2 text-sm font-semibold text-slate-700">How they are paid</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Usually by"><Select value={f.payoutMethod} onChange={set('payoutMethod')} options={MONEY_METHODS.map((m) => ({ value: m, label: METHOD[m] }))} /></Field>
        {f.payoutMethod === 'MOBILE_MONEY' && <><Field label="MoMo number"><Input value={f.momoNumber} onChange={set('momoNumber')} /></Field><Field label="Name on the wallet"><Input value={f.momoName} onChange={set('momoName')} /></Field></>}
        {(f.payoutMethod === 'BANK_TRANSFER' || f.payoutMethod === 'CHEQUE') && (
          <>
            <Field label="Bank"><Input value={f.bankName} onChange={set('bankName')} /></Field>
            <Field label="Branch"><Input value={f.bankBranch} onChange={set('bankBranch')} /></Field>
            <Field label="Account name"><Input value={f.bankAccountName} onChange={set('bankAccountName')} /></Field>
            <Field label="Account number"><Input value={f.bankAccountNumber} onChange={set('bankAccountNumber')} /></Field>
          </>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.whtExempt} onChange={set('whtExempt')} />Exempt from withholding tax</label>
        {f.whtExempt && <Field label="Why exempt *" className="sm:col-span-2"><Input value={f.whtExemptReason} onChange={set('whtExemptReason')} placeholder="e.g. GRA exemption letter ref. …" /></Field>}
        <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="size-4 accent-brand-700" checked={f.smsOptOut} onChange={set('smsOptOut')} />No text messages</label>
        {v.id && <Field label="Status"><Select value={f.status} onChange={set('status')} options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }]} /></Field>}
        <Field label="Notes" className="sm:col-span-3"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
      {!v.id && <p className="mt-3 text-xs text-slate-500">Text messages go to this phone: on approval, on each payment, seven days before maturity and at closing. <Link to="/investments/products" className="text-brand-700">Products</Link> set the terms and rates.</p>}
    </Modal>
  );
}
