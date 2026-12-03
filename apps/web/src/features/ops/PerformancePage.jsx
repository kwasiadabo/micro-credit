import { companyWide } from '@mc/shared';
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { money, todayIso } from '../../lib/format.js';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { Button, Card, Field, Input, Loading, PageHeader, Select, StatusBadge, Table, Tabs } from '../../components/ui.jsx';

const pctCell = (v, bad) => <span className={bad ? 'font-semibold text-rose-600' : ''}>{Number(v ?? 0).toFixed(1)}%</span>;

function Performance() {
  const { user } = useAuth();
  const branches = useBranches();
  const [f, setF] = useState({ from: `${todayIso().slice(0, 7)}-01`, to: todayIso(), branchId: '' });
  const { data, isLoading } = useApi('performance', '/ops/performance', { ...f, branchId: f.branchId || undefined });
  return (
    <>
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="To"><Input type="date" max={todayIso()} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          {companyWide(user) && <Field label="Branch"><Select className="w-44" value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
        </div>
      </Card>
      <Card bodyClassName="p-0">
        {isLoading ? <Loading /> : (
          <Table
            rows={data.rows.map((r) => ({ ...r, id: r.officerId }))}
            columns={[
              { key: 'officer', label: 'Loan officer', primary: true, render: (r) => <span className={r.active ? '' : 'text-slate-400'}>{r.officer}</span> },
              { key: 'loans', label: 'Active loans', align: 'right', render: (r) => r.loans },
              { key: 'portfolio', label: 'Portfolio', align: 'right', render: (r) => money(r.portfolio) },
              { key: 'par', label: 'PAR>30', align: 'right', render: (r) => pctCell(r.par30Pct, r.par30Pct > 5) },
              { key: 'disb', label: 'Disbursed', align: 'right', render: (r) => <span>{money(r.disbursedAmount)}<span className="block text-xs text-slate-500">{r.disbursedCount} loans</span></span> },
              { key: 'collected', label: 'Collected', align: 'right', emphasis: true, render: (r) => money(r.collected) },
              { key: 'rate', label: 'Collection rate', align: 'right', hideOnMobile: true, render: (r) => (r.expected ? pctCell(r.collectionRate, r.collectionRate < 90) : '—') },
              { key: 'income', label: 'Income collected', align: 'right', hideOnMobile: true, render: (r) => money(r.income) },
              { key: 'new', label: 'New customers', align: 'right', hideOnMobile: true, render: (r) => r.newCustomers },
              { key: 'follow', label: 'Follow-ups', align: 'right', hideOnMobile: true, render: (r) => <span>{r.followUps}<span className="block text-xs text-slate-500">{r.promisesKept} kept · {r.promisesBroken} broken</span></span> },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No loan officers.</p>}
          />
        )}
      </Card>
      <p className="mt-2 text-xs text-slate-500">Collection rate = collected ÷ instalments that fell due in the period (payments in advance can take it above 100%). Portfolio and PAR are as of today.</p>
    </>
  );
}

function Commission() {
  const { user } = useAuth();
  const runs = useApi('commission', '/ops/commission');
  const [period, setPeriod] = useState(todayIso().slice(0, 7));
  const [open, setOpen] = useState(null);
  const inv = ['commission'];
  const create = useAction(() => api.post('/ops/commission', { period }), { success: (r) => `Commission for ${r.period} prepared`, invalidate: inv, onSuccess: (r) => setOpen(r.id) });
  const approve = useAction((id) => api.post(`/ops/commission/${id}/approve`), { success: 'Commission approved — it will be added to that month\'s payroll', invalidate: inv });
  const discard = useAction((id) => api.del(`/ops/commission/${id}`), { success: 'Draft discarded', invalidate: inv });
  if (runs.isLoading) return <Loading />;
  const run = runs.data.find((r) => r.id === open) ?? runs.data[0];
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Months">
        <div className="mb-3 flex items-end gap-2">
          <Field label="Month"><Input type="month" max={todayIso().slice(0, 7)} value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
          <Button loading={create.isPending} onClick={() => create.mutate()}>Prepare</Button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {runs.data.map((r) => (
            <li key={r.id}><button type="button" onClick={() => setOpen(r.id)} className={`flex w-full justify-between py-2 text-left ${run?.id === r.id ? 'font-semibold text-brand-700' : ''}`}><span>{r.period}</span><span className="flex items-center gap-2 tabular-nums">{money(r.total)} <StatusBadge status={r.status === 'DRAFT' ? 'PENDING' : 'APPROVED'} /></span></button></li>
          ))}
          {!runs.data.length && <li className="py-4 text-slate-500">Nothing prepared yet.</li>}
        </ul>
      </Card>
      <Card
        title={run ? `Commission ${run.period}` : 'Commission'}
        className="lg:col-span-2"
        bodyClassName="p-0"
        actions={run?.status === 'DRAFT' && (
          <>
            <Button size="sm" variant="ghost" loading={discard.isPending} onClick={() => discard.mutate(run.id)}>Discard</Button>
            {run.createdBy !== user.id ? <Button size="sm" variant="success" loading={approve.isPending} onClick={() => approve.mutate(run.id)}>Approve</Button> : <span className="text-xs text-slate-500">Someone else approves it</span>}
          </>
        )}
      >
        {run ? (
          <Table
            dense
            rows={run.lines.map((l) => ({ ...l, id: l.officerId }))}
            columns={[
              { key: 'officer', label: 'Officer', primary: true, render: (l) => l.officer },
              { key: 'income', label: 'Income collected', align: 'right', render: (l) => money(l.income) },
              { key: 'par', label: 'PAR>30', align: 'right', render: (l) => `${l.par30Pct.toFixed(1)}%` },
              { key: 'factor', label: 'Factor', align: 'right', render: (l) => `${Math.round(l.factor * 100)}%` },
              { key: 'amount', label: 'Commission', align: 'right', emphasis: true, render: (l) => money(l.amount) },
            ]}
            footer={<tr><td className="td" colSpan={5}>Total</td><td className="td num">{money(run.total)}</td></tr>}
          />
        ) : <p className="p-4 text-sm text-slate-500">Prepare a month to see each officer's commission.</p>}
        {run && <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">{run.rules.ratePct}% of income collected; full while PAR&gt;30 ≤ {run.rules.par30FullUpTo}%, none from {run.rules.par30ZeroFrom}%. Approved commission is added to the payroll for that month for officers set up as employees (linked to their user).</p>}
      </Card>
    </div>
  );
}

export default function PerformancePage() {
  const { can } = useAuth();
  const [tab, setTab] = useState('performance');
  return (
    <>
      <PageHeader title="Staff performance" subtitle="Each loan officer's portfolio, quality, disbursements, collections and follow-up — and their monthly commission." />
      {can('commission.manage') && <Tabs value={tab} onChange={setTab} tabs={[{ value: 'performance', label: 'Performance' }, { value: 'commission', label: 'Commission' }]} />}
      {tab === 'performance' ? <Performance /> : <Commission />}
    </>
  );
}
