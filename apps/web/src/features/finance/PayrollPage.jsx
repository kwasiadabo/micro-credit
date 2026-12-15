import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CalendarClock, FileDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { date, money, moneyPlain, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Stat, StatusBadge, Table, Tabs } from '../../components/ui.jsx';
import { AccountSelect, useGlAccounts } from '../accounting/common.jsx';

const inv = ['payroll', 'payroll-status', 'payroll-run', 'employees', 'users', 'user-employees', 'accounting-dashboard', 'gl-accounts', 'journals'];
const empty = { userId: '', staffNo: '', firstName: '', lastName: '', branchId: '', position: '', phone: '', email: '', ghanaCard: '', ssnitNo: '', bankName: '', bankAccount: '', momoNumber: '', basicSalary: '', allowances: [], deductions: [], ssnitExempt: false, startDate: '', active: true };

function EmployeeModal({ employee, onClose }) {
  const branches = useBranches();
  const users = useApi('users', '/users', { active: 'true' });
  const [f, setF] = useState(() => (employee ? { ...empty, ...Object.fromEntries(Object.entries(employee).map(([k, v]) => [k, v ?? ''])), basicSalary: moneyPlain(employee.basicSalary), allowances: (employee.allowances ?? []).map((a) => ({ ...a, amount: moneyPlain(a.amount) })), deductions: (employee.deductions ?? []).map((d) => ({ ...d, amount: moneyPlain(d.amount) })) } : empty));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = useAction(() => {
    const body = {
      userId: f.userId ? Number(f.userId) : null, staffNo: f.staffNo || null, firstName: f.firstName, lastName: f.lastName, branchId: f.branchId ? Number(f.branchId) : null, position: f.position || null, phone: f.phone || null, email: f.email || null,
      ghanaCard: f.ghanaCard || null, ssnitNo: f.ssnitNo || null, bankName: f.bankName || null, bankAccount: f.bankAccount || null, momoNumber: f.momoNumber || null,
      basicSalary: f.basicSalary || '0', allowances: f.allowances.filter((a) => a.name && a.amount), deductions: f.deductions.filter((d) => d.name && d.amount), ssnitExempt: !!f.ssnitExempt, startDate: f.startDate || null, active: !!f.active,
    };
    return employee ? api.put(`/finance/employees/${employee.id}`, body) : api.post('/finance/employees', body);
  }, { success: 'Employee saved', invalidate: inv, onSuccess: onClose });
  const list = (key, withTax) => (
    <div className="space-y-2 sm:col-span-3">
      {f[key].map((x, i) => (
        <div key={i} className="grid grid-cols-[1fr_8rem_auto_auto] items-center gap-2">
          <Input placeholder="Name" value={x.name} onChange={(e) => setF({ ...f, [key]: f[key].map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
          <Input inputMode="decimal" placeholder="Monthly" value={x.amount} onChange={(e) => setF({ ...f, [key]: f[key].map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)) })} />
          {withTax ? <label className="flex items-center gap-1 text-xs"><input type="checkbox" className="accent-brand-700" checked={x.taxable !== false} onChange={(e) => setF({ ...f, [key]: f[key].map((y, j) => (j === i ? { ...y, taxable: e.target.checked } : y)) })} />Taxable</label> : <span />}
          <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove" onClick={() => setF({ ...f, [key]: f[key].filter((_, j) => j !== i) })} />
        </div>
      ))}
      <Button size="sm" variant="secondary" icon={Plus} onClick={() => setF({ ...f, [key]: [...f[key], withTax ? { name: '', amount: '', taxable: true } : { name: '', amount: '' }] })}>{withTax ? 'Add allowance' : 'Add deduction'}</Button>
    </div>
  );
  return (
    <Modal open wide onClose={onClose} title={employee ? `Edit ${employee.firstName} ${employee.lastName}` : 'New employee'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.firstName || !f.lastName} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Staff no." hint={employee ? undefined : 'Blank: the next EMP number'}><Input value={f.staffNo} onChange={set('staffNo')} placeholder="Automatic" /></Field>
        <Field label="First name *"><Input value={f.firstName} onChange={set('firstName')} /></Field>
        <Field label="Last name *"><Input value={f.lastName} onChange={set('lastName')} /></Field>
        <Field label="Branch"><Select value={f.branchId} onChange={set('branchId')} placeholder="Head office" options={toOptions(branches.data)} /></Field>
        <Field label="Position"><Input value={f.position} onChange={set('position')} /></Field>
        <Field label="Start date"><Input type="date" value={f.startDate} onChange={set('startDate')} /></Field>
        <Field label="App account" className="sm:col-span-3" hint="The account this employee signs in with. Apart from administrators, only active employees can use the app, so ending or deactivating an employee also stops their account. Approved commission is added to the pay of the linked account."><Select value={f.userId} onChange={set('userId')} placeholder="Does not use the app" options={(users.data ?? []).filter((u) => !u.employee || u.employee.id === employee?.id).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))} /></Field>
        <Field label="Ghana Card (TIN)"><Input value={f.ghanaCard} onChange={set('ghanaCard')} /></Field>
        <Field label="SSNIT number"><Input value={f.ssnitNo} onChange={set('ssnitNo')} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Bank"><Input value={f.bankName} onChange={set('bankName')} /></Field>
        <Field label="Account number"><Input value={f.bankAccount} onChange={set('bankAccount')} /></Field>
        <Field label="Mobile money"><Input value={f.momoNumber} onChange={set('momoNumber')} /></Field>
        <Field label="Basic salary (GH₵ a month) *"><Input inputMode="decimal" value={f.basicSalary} onChange={set('basicSalary')} /></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={!!f.ssnitExempt} onChange={set('ssnitExempt')} />No SSNIT (e.g. pensioner)</label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={!!f.active} onChange={set('active')} />Active</label>
        <p className="text-sm font-medium text-slate-700 sm:col-span-3">Allowances</p>
        {list('allowances', true)}
        <p className="text-sm font-medium text-slate-700 sm:col-span-3">Deductions after tax (staff loan, welfare, union dues)</p>
        {list('deductions', false)}
      </div>
    </Modal>
  );
}

/** Dashboard banner: what this month's payroll needs next (prepare, approve, pay, remit PAYE/SSNIT). */
export function PayrollBanner() {
  const { can } = useAuth();
  const { data } = useApi('payroll-status', '/finance/payroll/status', undefined, { enabled: can('payroll.view'), staleTime: 5 * 60_000 });
  if (!data?.actions?.length) return null;
  const late = data.actions.some((a) => a.late);
  return (
    <Link to={data.run ? `/finance/payroll/${data.run.id}` : '/finance/payroll'} className={`mb-4 flex items-start gap-3 rounded-lg px-4 py-3 text-sm ring-1 ${late ? 'bg-rose-50 text-rose-900 ring-rose-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
      <CalendarClock className="mt-0.5 size-4 shrink-0" />
      <span>{data.actions.map((a) => <span key={a.kind} className="block">{a.text}{a.late ? ' — pay day has passed.' : '.'}</span>)}<span className="font-semibold underline">Open payroll</span></span>
    </Link>
  );
}

export default function PayrollPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'runs';
  const runs = useApi('payroll', '/finance/payroll');
  const employees = useApi('employees', '/finance/employees');
  const [modal, setModal] = useState(null);
  const [period, setPeriod] = useState(todayIso().slice(0, 7));
  const create = useAction(() => api.post('/finance/payroll', { period }), { success: (r) => `Payroll for ${r.period} prepared`, invalidate: inv, onSuccess: (r) => nav(`/finance/payroll/${r.id}`) });
  const manage = can('payroll.manage');
  if (runs.isLoading || employees.isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Payroll" subtitle="Monthly salaries with PAYE and SSNIT. Confidential: only the accountant, administrators and the auditor see it." actions={manage && <Button variant="secondary" icon={Plus} onClick={() => setModal({})}>Employee</Button>} />
      <Tabs value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })} tabs={[{ value: 'runs', label: 'Payroll months' }, { value: 'employees', label: 'Employees', count: employees.data.filter((e) => e.active).length }]} />
      {tab === 'runs' ? (
        <>
          {manage && (
            <Card className="mb-4">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Month"><Input type="month" max={todayIso().slice(0, 7)} value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
                <Button loading={create.isPending} onClick={() => create.mutate()}>Prepare payroll</Button>
                <p className="text-xs text-slate-500">Uses each active employee's current pay. A draft can be discarded and prepared again after changes.</p>
              </div>
            </Card>
          )}
          <Card bodyClassName="p-0">
            <Table
              rows={runs.data}
              onRowClick={(r) => nav(`/finance/payroll/${r.id}`)}
              columns={[
                { key: 'period', label: 'Month', primary: true, render: (r) => r.period },
                { key: 'gross', label: 'Gross', align: 'right', render: (r) => money(r.totalGross) },
                { key: 'paye', label: 'PAYE', align: 'right', render: (r) => money(r.totalPaye) },
                { key: 'ssnit', label: 'SSNIT (both)', align: 'right', hideOnMobile: true, render: (r) => money(r.totalSsnitEmployee + r.totalSsnitEmployer) },
                { key: 'net', label: 'Net pay', align: 'right', emphasis: true, render: (r) => money(r.totalNet) },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status === 'DRAFT' ? 'PENDING' : r.status === 'PAID' ? 'PAID' : 'APPROVED'} /> },
              ]}
              empty={<p className="py-10 text-center text-sm text-slate-500">No payroll prepared yet.</p>}
            />
          </Card>
        </>
      ) : (
        <Card bodyClassName="p-0">
          <Table
            rows={employees.data}
            columns={[
              { key: 'no', label: 'Staff no.', render: (e) => <span className="font-mono text-xs">{e.staffNo}</span> },
              { key: 'name', label: 'Name', primary: true, render: (e) => <span className={e.active ? '' : 'text-slate-400 line-through'}>{e.firstName} {e.lastName}<span className="block text-xs text-slate-500">{e.position}</span></span> },
              { key: 'branch', label: 'Branch', hideOnMobile: true, render: (e) => e.branch?.name ?? 'Head office' },
              { key: 'basic', label: 'Basic', align: 'right', emphasis: true, render: (e) => money(e.basicSalary) },
              { key: 'allow', label: 'Allowances', align: 'right', render: (e) => money((e.allowances ?? []).reduce((a, x) => a + x.amount, 0)) },
              { key: 'flags', label: '', render: (e) => e.ssnitExempt && <Badge>No SSNIT</Badge> },
              { key: 'a', label: '', align: 'right', render: (e) => manage && <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setModal({ employee: e })}>Edit</Button> },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No employees yet.</p>}
          />
        </Card>
      )}
      {modal && <EmployeeModal employee={modal.employee} onClose={() => setModal(null)} />}
    </>
  );
}

export function PayrollRunPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can, user } = useAuth();
  const accounts = useGlAccounts();
  const { data: run, isLoading } = useApi('payroll-run', `/finance/payroll/${id}`);
  const [pay, setPay] = useState(null);
  const approve = useAction(() => api.post(`/finance/payroll/${id}/approve`), { success: 'Payroll approved and booked', invalidate: inv });
  const discard = useAction(() => api.del(`/finance/payroll/${id}`), { success: 'Draft discarded', invalidate: inv, onSuccess: () => nav('/finance/payroll') });
  const paid = useAction(() => api.post(`/finance/payroll/${id}/pay`, pay), { success: 'Net salaries recorded as paid', invalidate: inv, onSuccess: () => setPay(null) });
  if (isLoading) return <Loading />;
  const manage = can('payroll.manage');
  return (
    <>
      <PageHeader
        back={<Link to="/finance/payroll" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">← Payroll</Link>}
        title={<span className="flex items-center gap-2">Payroll {run.period} <StatusBadge status={run.status === 'DRAFT' ? 'PENDING' : run.status === 'PAID' ? 'PAID' : 'APPROVED'} /></span>}
        subtitle={`Prepared by ${run.creator?.name ?? (run.createdBy ? "—" : "the monthly schedule")}${run.approver ? ` · approved by ${run.approver.name}` : ''}${run.paidDate ? ` · paid ${date(run.paidDate)}` : ''}`}
        actions={
          <>
            {run.status === 'DRAFT' && manage && <Button variant="ghost" loading={discard.isPending} onClick={() => window.confirm('Discard this draft payroll?') && discard.mutate()}>Discard</Button>}
            {run.status === 'DRAFT' && manage && run.createdBy !== user.id && <Button variant="success" loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button>}
            {run.status === 'DRAFT' && run.createdBy === user.id && <span className="max-w-60 text-right text-xs text-slate-500">You prepared this payroll, so someone else must approve it.</span>}
            {run.status === 'APPROVED' && manage && <Button onClick={() => setPay({ cashAccountId: '', date: todayIso(), reference: '' })}>Record salaries paid</Button>}
            <Button variant="secondary" icon={FileDown} onClick={() => api.file(`/finance/payroll/${id}/payslips.pdf`)}>Payslips</Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Gross pay" value={money(run.totalGross)} />
        <Stat label="PAYE" value={money(run.totalPaye)} />
        <Stat label="SSNIT employee" value={money(run.totalSsnitEmployee)} />
        <Stat label="SSNIT employer" value={money(run.totalSsnitEmployer)} />
        <Stat label="Net pay" value={money(run.totalNet)} />
      </div>
      <Card bodyClassName="p-0">
        <Table
          dense
          rows={run.payslips}
          columns={[
            { key: 'name', label: 'Employee', primary: true, render: (p) => <span>{p.employee.firstName} {p.employee.lastName}<span className="block text-xs text-slate-500">{p.employee.staffNo} · {p.branch?.name ?? 'Head office'}</span></span> },
            { key: 'gross', label: 'Gross', align: 'right', render: (p) => money(p.gross) },
            { key: 'ssnit', label: 'SSNIT 5.5%', align: 'right', render: (p) => money(p.ssnitEmployee) },
            { key: 'taxable', label: 'Chargeable', align: 'right', hideOnMobile: true, render: (p) => money(p.taxable) },
            { key: 'paye', label: 'PAYE', align: 'right', render: (p) => money(p.paye) },
            { key: 'other', label: 'Other deductions', align: 'right', hideOnMobile: true, render: (p) => money(p.otherDeductions) },
            { key: 'net', label: 'Net pay', align: 'right', emphasis: true, render: (p) => money(p.net) },
            { key: 'a', label: '', align: 'right', render: (p) => <Button size="sm" variant="ghost" icon={FileDown} onClick={() => api.file(`/finance/payroll/${id}/payslips.pdf`, { employeeId: p.employeeId })}>Payslip</Button> },
          ]}
        />
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        Returns: <Link className="text-brand-700 underline" to={`/reports/paye-return?payrollRunId=${id}`}>PAYE schedule</Link> · <Link className="text-brand-700 underline" to={`/reports/ssnit-return?payrollRunId=${id}`}>SSNIT contributions</Link>. Pay PAYE, SSNIT and tier 2 over with payment vouchers against accounts 2310, 2320 and 2330.
      </p>
      {pay && (
        <Modal open onClose={() => setPay(null)} title={`Pay net salaries — ${money(run.totalNet)}`} footer={<><Button variant="secondary" onClick={() => setPay(null)}>Cancel</Button><Button disabled={!pay.cashAccountId} loading={paid.isPending} onClick={() => paid.mutate()}>Record payment</Button></>}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Paid from *" className="sm:col-span-2"><AccountSelect accounts={accounts.data} filter={(a) => a.isCash} value={pay.cashAccountId} onChange={(v) => setPay({ ...pay, cashAccountId: v })} /></Field>
            <Field label="Date"><Input type="date" max={todayIso()} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
            <Field label="Reference"><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}
