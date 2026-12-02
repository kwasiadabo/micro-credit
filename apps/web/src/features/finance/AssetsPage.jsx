import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Plus } from 'lucide-react';
import { ASSET_CATEGORIES } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { date, humanize, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Stat, Table } from '../../components/ui.jsx';
import { AccountSelect, useGlAccounts } from '../accounting/common.jsx';

const inv = ['assets', 'asset-depreciation', 'accounting-dashboard', 'gl-accounts', 'journals'];

function AssetModal({ onClose }) {
  const branches = useBranches();
  const accounts = useGlAccounts();
  const [f, setF] = useState({ name: '', category: 'EQUIPMENT', branchId: '', serialNo: '', location: '', custodian: '', acquisitionDate: todayIso(), cost: '', residualValue: '0', method: 'STRAIGHT_LINE', usefulLifeMonths: '36', ratePct: '', paid: 'now', paidFromAccountId: '', reference: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const save = useAction(() => api.post('/finance/assets', {
    name: f.name, category: f.category, branchId: f.branchId ? Number(f.branchId) : null, serialNo: f.serialNo || null, location: f.location || null, custodian: f.custodian || null,
    acquisitionDate: f.acquisitionDate, cost: f.cost, residualValue: f.residualValue || '0', method: f.method, usefulLifeMonths: Number(f.usefulLifeMonths), ratePct: f.method === 'REDUCING_BALANCE' ? f.ratePct : null,
    paidFromAccountId: f.paid === 'now' ? f.paidFromAccountId : null, reference: f.reference || null,
  }), { success: (a) => `${a.assetNo} added to the register`, invalidate: inv, onSuccess: onClose });
  return (
    <Modal open wide onClose={onClose} title="Add an asset" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim() || !f.cost || (f.paid === 'now' && !f.paidFromAccountId)} loading={save.isPending} onClick={() => save.mutate()}>Add asset</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Description *" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} autoFocus placeholder="e.g. Toyota Corolla GR 1234-26" /></Field>
        <Field label="Category"><Select value={f.category} onChange={set('category')} options={Object.keys(ASSET_CATEGORIES).map((c) => ({ value: c, label: humanize(c) }))} /></Field>
        <Field label="Branch"><Select value={f.branchId} onChange={set('branchId')} placeholder="Head office" options={toOptions(branches.data)} /></Field>
        <Field label="Location"><Input value={f.location} onChange={set('location')} /></Field>
        <Field label="Custodian"><Input value={f.custodian} onChange={set('custodian')} /></Field>
        <Field label="Serial / registration no."><Input value={f.serialNo} onChange={set('serialNo')} /></Field>
        <Field label="Purchase date *"><Input type="date" max={todayIso()} value={f.acquisitionDate} onChange={set('acquisitionDate')} /></Field>
        <Field label="Cost (GH₵) *"><Input inputMode="decimal" value={f.cost} onChange={set('cost')} /></Field>
        <Field label="Depreciation"><Select value={f.method} onChange={set('method')} options={[{ value: 'STRAIGHT_LINE', label: 'Straight line' }, { value: 'REDUCING_BALANCE', label: 'Reducing balance' }]} /></Field>
        {f.method === 'STRAIGHT_LINE' ? <Field label="Useful life (months)"><Input type="number" min={1} value={f.usefulLifeMonths} onChange={set('usefulLifeMonths')} /></Field> : <Field label="Rate (% a year)"><Input inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></Field>}
        <Field label="Residual value (GH₵)"><Input inputMode="decimal" value={f.residualValue} onChange={set('residualValue')} /></Field>
        <Field label="How was it paid?" className="sm:col-span-3">
          <Select value={f.paid} onChange={set('paid')} options={[{ value: 'now', label: 'Paid now from cash, bank or mobile money (records the purchase)' }, { value: 'existing', label: 'Already in the books (bought before go-live, or entered as a supplier bill)' }]} />
        </Field>
        {f.paid === 'now' && (
          <>
            <Field label="Paid from *" className="sm:col-span-2"><AccountSelect accounts={accounts.data} filter={(a) => a.isCash} value={f.paidFromAccountId} onChange={set('paidFromAccountId')} /></Field>
            <Field label="Reference"><Input value={f.reference} onChange={set('reference')} /></Field>
          </>
        )}
      </div>
    </Modal>
  );
}

function DisposeModal({ asset, onClose }) {
  const accounts = useGlAccounts();
  const [f, setF] = useState({ date: todayIso(), proceeds: '', cashAccountId: '', reason: '' });
  const act = useAction(() => api.post(`/finance/assets/${asset.id}/dispose`, { date: f.date, proceeds: f.proceeds || '0', cashAccountId: f.cashAccountId || null, reason: f.reason || null }), {
    success: (r) => `Disposed — ${r.gain >= 0 ? 'gain' : 'loss'} of ${money(Math.abs(r.gain))}`,
    invalidate: inv,
    onSuccess: onClose,
  });
  const book = asset.cost - asset.accumulatedDepreciation;
  return (
    <Modal open onClose={onClose} title={`Dispose of ${asset.assetNo}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={Number(f.proceeds) > 0 && !f.cashAccountId} loading={act.isPending} onClick={() => act.mutate()}>Dispose</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{asset.name}: book value {money(book)}. Run depreciation up to the disposal month first so the gain or loss is right.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date"><Input type="date" max={todayIso()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Sale proceeds (GH₵)"><Input inputMode="decimal" value={f.proceeds} onChange={(e) => setF({ ...f, proceeds: e.target.value })} placeholder="0 if scrapped" /></Field>
        {Number(f.proceeds) > 0 && <Field label="Received into *" className="sm:col-span-2"><AccountSelect accounts={accounts.data} filter={(a) => a.isCash} value={f.cashAccountId} onChange={(v) => setF({ ...f, cashAccountId: v })} /></Field>}
        <Field label="Reason" className="sm:col-span-2"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export default function AssetsPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState('ACTIVE');
  const assets = useApi('assets', '/finance/assets', { status: status || undefined });
  const dep = useApi('asset-depreciation', '/finance/assets/depreciation');
  const [modal, setModal] = useState(null);
  const run = useAction(() => api.post('/finance/assets/depreciation', { through: todayIso() }), { success: (r) => `Depreciation of ${money(r.total)} charged to ${date(r.through)}`, invalidate: inv });
  if (assets.isLoading) return <Loading />;
  const rows = assets.data;
  const cost = rows.reduce((a, x) => a + x.cost, 0);
  const acc = rows.reduce((a, x) => a + x.accumulatedDepreciation, 0);
  return (
    <>
      <PageHeader
        title="Fixed assets"
        subtitle="The asset register, monthly depreciation and disposals."
        actions={
          <>
            {can('accounting.manage') && <Button variant="secondary" icon={CalendarCheck} disabled={!dep.data?.total} loading={run.isPending} onClick={() => run.mutate()}>{dep.data?.total ? `Charge depreciation ${money(dep.data.total)}` : 'Depreciation up to date'}</Button>}
            {can('accounting.post') && <Button icon={Plus} onClick={() => setModal({ kind: 'add' })}>Add asset</Button>}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Cost" value={money(cost)} />
        <Stat label="Accumulated depreciation" value={money(acc)} />
        <Stat label="Book value" value={money(cost - acc)} />
      </div>
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All assets" options={[{ value: 'ACTIVE', label: 'In use' }, { value: 'DISPOSED', label: 'Disposed' }]} />
          <Link to="/reports/fixed-asset-register" className="ml-auto self-center text-sm text-brand-700 underline">Register report (PDF / Excel)</Link>
        </div>
        <Table
          rows={rows}
          columns={[
            { key: 'no', label: 'Asset', render: (a) => <span className="font-mono text-xs">{a.assetNo}</span> },
            { key: 'name', label: 'Description', primary: true, render: (a) => <span>{a.name}<span className="block text-xs text-slate-500">{humanize(a.category)}{a.location ? ` · ${a.location}` : ''}{a.custodian ? ` · ${a.custodian}` : ''}</span></span> },
            { key: 'branch', label: 'Branch', hideOnMobile: true, render: (a) => a.branch?.name ?? 'Head office' },
            { key: 'acq', label: 'Bought', render: (a) => date(a.acquisitionDate) },
            { key: 'cost', label: 'Cost', align: 'right', render: (a) => money(a.cost) },
            { key: 'dep', label: 'Depreciation', align: 'right', render: (a) => money(a.accumulatedDepreciation) },
            { key: 'book', label: 'Book value', align: 'right', emphasis: true, render: (a) => (a.status === 'ACTIVE' ? money(a.cost - a.accumulatedDepreciation) : <Badge>Disposed {date(a.disposalDate)}</Badge>) },
            { key: 'a', label: '', align: 'right', render: (a) => a.status === 'ACTIVE' && can('accounting.post') && <Button size="sm" variant="ghost" onClick={() => setModal({ kind: 'dispose', asset: a })}>Dispose</Button> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No assets registered.</p>}
        />
      </Card>
      {modal?.kind === 'add' && <AssetModal onClose={() => setModal(null)} />}
      {modal?.kind === 'dispose' && <DisposeModal asset={modal.asset} onClose={() => setModal(null)} />}
    </>
  );
}
