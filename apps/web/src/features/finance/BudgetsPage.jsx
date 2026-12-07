import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { money, moneyPlain, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, PageHeader, Select, StatusBadge, Table, Tabs } from '../../components/ui.jsx';
import { AccountSelect, toMinor, useBookStatus, useGlAccounts } from '../accounting/common.jsx';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const inv = ['budgets', 'budget', 'budget-actual'];

function fyStart(startMonth) {
  const [y, m] = todayIso().split('-').map(Number);
  return `${m >= startMonth ? y : y - 1}-${String(startMonth).padStart(2, '0')}-01`;
}

export default function BudgetsPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const { data, isLoading } = useApi('budgets', '/finance/budgets');
  if (isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Budgets" subtitle="Monthly income and expense budgets per year, compared with the books." actions={can('accounting.manage') && <Button icon={Plus} onClick={() => nav('/finance/budgets/new')}>New budget</Button>} />
      <Card bodyClassName="p-0">
        <Table
          rows={data}
          onRowClick={(b) => nav(`/finance/budgets/${b.id}`)}
          columns={[
            { key: 'name', label: 'Budget', primary: true, render: (b) => b.name },
            { key: 'year', label: 'Year from', render: (b) => b.yearStart },
            { key: 'branch', label: 'For', render: (b) => b.branch?.name ?? 'Whole company' },
            { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status === 'DRAFT' ? 'PENDING' : 'APPROVED'} /> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No budgets yet.</p>}
        />
      </Card>
    </>
  );
}

function VsActual({ id }) {
  const [through, setThrough] = useState(todayIso());
  const { data, isLoading } = useApi('budget-actual', `/finance/budgets/${id}/actual`, { through });
  if (isLoading) return <Loading />;
  const section = (type) => data.rows.filter((r) => r.type === type);
  const cols = [
    { key: 'name', label: 'Account', primary: true, render: (r) => <span><span className="font-mono text-xs text-slate-400">{r.code}</span> {r.name}</span> },
    { key: 'annual', label: 'Year budget', align: 'right', hideOnMobile: true, render: (r) => money(r.annual) },
    { key: 'budget', label: 'Budget to date', align: 'right', render: (r) => money(r.budget) },
    { key: 'actual', label: 'Actual', align: 'right', emphasis: true, render: (r) => money(r.actual) },
    { key: 'variance', label: 'Variance', align: 'right', render: (r) => <span className={r.variance < 0 ? 'font-semibold text-rose-600' : 'text-emerald-700'}>{money(r.variance)}</span> },
    { key: 'used', label: 'Used', align: 'right', render: (r) => (r.usedPct == null ? '—' : `${r.usedPct}%`) },
  ];
  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Up to the end of"><Input type="date" value={through} onChange={(e) => setThrough(e.target.value)} /></Field>
          <p className="text-sm text-slate-600">Net result to date: budget <strong>{money(data.totals.net.budget)}</strong> · actual <strong>{money(data.totals.net.actual)}</strong>. Variance is favourable (green) when income is above or costs are below budget.</p>
        </div>
      </Card>
      {['INCOME', 'EXPENSE'].map((t) => (
        <Card key={t} title={t === 'INCOME' ? 'Income' : 'Expenses'} className="mb-4" bodyClassName="p-0">
          <Table dense numbered={false} rows={section(t).map((r) => ({ ...r, id: r.accountId }))} columns={cols} empty={<p className="py-6 text-center text-sm text-slate-500">Nothing yet.</p>} />
        </Card>
      ))}
    </>
  );
}

export function BudgetEditPage() {
  const { id } = useParams();
  const isNew = id === 'new';
  const nav = useNavigate();
  const { can, user } = useAuth();
  const status = useBookStatus();
  const accounts = useGlAccounts();
  const branches = useBranches();
  const budget = useApi('budget', `/finance/budgets/${id}`, undefined, { enabled: !isNew });
  const [tab, setTab] = useState(isNew ? 'edit' : 'actual');
  const [f, setF] = useState(null);
  useEffect(() => {
    if (isNew && status.data && !f) setF({ name: `Budget ${fyStart(status.data.financialYearStartMonth || 1).slice(0, 4)}`, yearStart: fyStart(status.data.financialYearStartMonth || 1), branchId: '', lines: [] });
    if (!isNew && budget.data && !f) setF({ name: budget.data.name, yearStart: budget.data.yearStart, branchId: budget.data.branchId ?? '', lines: budget.data.lines.map((l) => ({ accountId: l.accountId, amounts: l.amounts.map(moneyPlain) })) });
  }, [isNew, status.data, budget.data, f]);
  const save = useAction(() => {
    const body = { name: f.name, yearStart: f.yearStart, branchId: f.branchId ? Number(f.branchId) : null, lines: f.lines.filter((l) => l.accountId).map((l) => ({ accountId: l.accountId, amounts: l.amounts.map((a) => a || '0') })) };
    return isNew ? api.post('/finance/budgets', body) : api.put(`/finance/budgets/${id}`, body);
  }, { success: 'Budget saved', invalidate: inv, onSuccess: (b) => isNew && nav(`/finance/budgets/${b.id}`, { replace: true }) });
  const approve = useAction(() => api.post(`/finance/budgets/${id}/approve`), { success: 'Budget approved', invalidate: inv });
  const prefill = useAction(() => api.get('/finance/budgets/prefill', { yearStart: f.yearStart, branchId: f.branchId || undefined }), {
    success: (lines) => (lines.length ? `${lines.length} accounts filled from last year's actuals` : 'No actuals last year to copy'),
    onSuccess: (lines) => lines.length && setF((x) => ({ ...x, lines: lines.map((l) => ({ accountId: l.accountId, amounts: l.amounts.map(moneyPlain) })) })),
  });
  if (!f || accounts.isLoading) return <Loading />;
  const editable = isNew || budget.data?.status === 'DRAFT';
  const manage = can('accounting.manage');
  const setAmt = (i, m, v) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, amounts: l.amounts.map((a, k) => (k === m ? v : a)) } : l)) }));
  const yearTotal = (l) => l.amounts.reduce((a, v) => a + toMinor(v), 0);
  return (
    <>
      <PageHeader
        back={<Link to="/finance/budgets" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">← Budgets</Link>}
        title={isNew ? 'New budget' : budget.data?.name}
        subtitle={isNew ? 'Twelve monthly amounts per income and expense account.' : `${budget.data?.branch?.name ?? 'Whole company'} · year from ${f.yearStart} · ${budget.data?.status === 'APPROVED' ? `approved by ${budget.data.approver?.name}` : 'draft'}`}
        actions={
          <>
            {!isNew && budget.data?.status === 'DRAFT' && manage && budget.data.createdBy !== user.id && <Button variant="success" loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button>}
            {editable && manage && <Button loading={save.isPending} disabled={!f.name.trim()} onClick={() => save.mutate()}>Save</Button>}
          </>
        }
      />
      {!isNew && <Tabs value={tab} onChange={setTab} tabs={[{ value: 'actual', label: 'Budget vs actual' }, { value: 'edit', label: editable ? 'Edit budget' : 'Budget' }]} />}
      {tab === 'actual' && !isNew ? <VsActual id={id} /> : (
        <>
          <Card className="mb-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Name" className="sm:col-span-2"><Input disabled={!editable} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Year starts"><Input type="date" disabled={!editable} value={f.yearStart} onChange={(e) => setF({ ...f, yearStart: e.target.value })} /></Field>
              <Field label="For"><Select disabled={!editable} value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })} placeholder="Whole company" options={toOptions(branches.data)} /></Field>
            </div>
            {editable && <Button className="mt-3" size="sm" variant="secondary" icon={Copy} loading={prefill.isPending} onClick={() => prefill.mutate()}>Fill from last year's actuals</Button>}
          </Card>
          <Card bodyClassName="p-0" title="Monthly amounts (GH₵)" actions={editable && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setF({ ...f, lines: [...f.lines, { accountId: '', amounts: Array(12).fill('') }] })}>Add account</Button>}>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr><th className="th">Account</th>{MONTHS.map((m, k) => <th key={m} className="th text-right">{MONTHS[(k + Number(f.yearStart.slice(5, 7)) - 1) % 12]}</th>)}<th className="th text-right">Year</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {f.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="td min-w-56"><AccountSelect disabled={!editable} accounts={accounts.data} filter={(a) => ['INCOME', 'EXPENSE'].includes(a.type)} value={l.accountId} onChange={(v) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, accountId: v } : x)) })} aria-label={`Account, row ${i + 1}`} /></td>
                      {l.amounts.map((a, m) => <td key={m} className="td px-1"><Input disabled={!editable} className="w-24 text-right" inputMode="decimal" value={a} onChange={(e) => setAmt(i, m, e.target.value)} aria-label={`Month ${m + 1}, row ${i + 1}`} /></td>)}
                      <td className="td num font-medium">{money(yearTotal(l))}</td>
                      <td className="td">
                        {editable && (
                          <span className="inline-flex">
                            <Button size="sm" variant="ghost" title="Spread month 1 across the year" onClick={() => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? { ...x, amounts: Array(12).fill(x.amounts[0]) } : x)) })}>=</Button>
                            <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove" onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })} />
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!f.lines.length && <tr><td colSpan={15} className="py-8 text-center text-slate-500">Add accounts, or fill from last year's actuals.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">"=" copies the first month into every month. An approved budget can't be changed.</p>
          </Card>
        </>
      )}
    </>
  );
}
