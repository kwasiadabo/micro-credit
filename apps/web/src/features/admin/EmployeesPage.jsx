import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { date, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs } from '../../components/ui.jsx';

const inv = ['employees', 'users', 'user-employees', 'payroll'];
const blank = { staffNo: '', firstName: '', lastName: '', branchId: '', position: '', startDate: '', endDate: '', userId: '', ghanaCard: '', ssnitNo: '', phone: '', email: '', active: true };

/** Still working for the company: active and the last day not passed. Only such employees may use the app. */
export const employed = (e) => e.active && (!e.endDate || e.endDate >= todayIso());

/** The staff register entry: who the person is, their job and whether they still work here. Pay is kept under Payroll. */
function EmployeeModal({ employee, onClose }) {
  const branches = useBranches();
  const users = useApi('users', '/users', { active: 'true' });
  const [f, setF] = useState(() => ({ ...blank, ...Object.fromEntries(Object.entries(employee ?? {}).filter(([k]) => k in blank).map(([k, v]) => [k, v ?? ''])) }));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = useAction(() => {
    const body = { ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v])), branchId: f.branchId ? Number(f.branchId) : null, userId: f.userId ? Number(f.userId) : null, active: !!f.active, firstName: f.firstName, lastName: f.lastName };
    return employee ? api.put(`/employees/${employee.id}`, body) : api.post('/employees', body);
  }, { success: 'Employee saved', invalidate: inv, onSuccess: onClose });
  const leaving = employee && employed(employee) && (!f.active || (f.endDate && f.endDate < todayIso()));
  return (
    <Modal open wide onClose={onClose} title={employee ? `Edit ${employee.firstName} ${employee.lastName}` : 'New employee'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.firstName || !f.lastName} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Staff no." hint={employee ? undefined : 'Blank: the next EMP number'}><Input value={f.staffNo} onChange={set('staffNo')} placeholder="Automatic" /></Field>
        <Field label="First name *"><Input value={f.firstName} onChange={set('firstName')} /></Field>
        <Field label="Last name *"><Input value={f.lastName} onChange={set('lastName')} /></Field>
        <Field label="Branch"><Select value={f.branchId} onChange={set('branchId')} placeholder="Head office" options={toOptions(branches.data)} /></Field>
        <Field label="Position"><Input value={f.position} onChange={set('position')} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Ghana Card (TIN)"><Input value={f.ghanaCard} onChange={set('ghanaCard')} placeholder="GHA-123456789-0" /></Field>
        <Field label="SSNIT number"><Input value={f.ssnitNo} onChange={set('ssnitNo')} /></Field>
        <Field label="Start date"><Input type="date" value={f.startDate} onChange={set('startDate')} /></Field>
        <Field label="Last day" hint="Fill in when the person leaves"><Input type="date" value={f.endDate} onChange={set('endDate')} /></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={!!f.active} onChange={set('active')} />Active</label>
        <Field
          label="App account"
          className="sm:col-span-3"
          hint="The account this employee signs in with. Apart from administrators, only active employees can use the app, so ending or deactivating an employee also stops their account. Accounts are created under Users."
        >
          <Select value={f.userId} onChange={set('userId')} placeholder="Does not use the app" options={(users.data ?? []).filter((u) => !u.employee || u.employee.id === employee?.id).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))} />
        </Field>
        {leaving && f.userId && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 sm:col-span-3">Saving signs this person out and stops their app account at once. If they are a loan officer, move their customers to someone else (Transfer customers).</p>}
      </div>
    </Modal>
  );
}

export default function EmployeesPage() {
  const { can } = useAuth();
  const { data, isLoading } = useApi('employees', '/employees');
  const [modal, setModal] = useState(null);
  const [tab, setTab] = useState('current');
  const [q, setQ] = useState('');
  const manage = can('employees.manage');
  const seePay = can('payroll.view');
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? [])
      .filter((e) => (tab === 'all' ? true : tab === 'current' ? employed(e) : !employed(e)))
      .filter((e) => !s || [e.staffNo, e.firstName, e.lastName, e.position, e.phone, e.branch?.name, e.user?.email].some((v) => v?.toLowerCase().includes(s)));
  }, [data, tab, q]);
  if (isLoading) return <Loading />;
  const current = (data ?? []).filter(employed).length;
  return (
    <>
      <PageHeader
        title="Employees"
        subtitle="The company's staff. Apart from administrators, only current employees can use the app."
        actions={manage && <Button icon={Plus} onClick={() => setModal({})}>New employee</Button>}
      />
      <p className="mb-3 text-sm text-slate-600">
        Capture each person here first, then give them an app account under <Link className="font-medium text-brand-700 underline" to="/admin/users">Users</Link> if they need one.
        {seePay ? <> Salaries, allowances and bank details are set under <Link className="font-medium text-brand-700 underline" to="/finance/payroll?tab=pay">Payroll → Pay</Link>.</> : ' Pay is kept confidential under Payroll.'}
      </p>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'current', label: 'Current', count: current }, { value: 'left', label: 'Left or inactive', count: (data?.length ?? 0) - current }, { value: 'all', label: 'All' }]} />
      <div className="mb-3 max-w-sm"><Input type="search" placeholder="Search name, staff no., position, branch…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Card bodyClassName="p-0">
        <Table
          rows={rows}
          onRowClick={manage ? (e) => setModal({ employee: e }) : undefined}
          columns={[
            { key: 'no', label: 'Staff no.', render: (e) => <span className="font-mono text-xs">{e.staffNo}</span> },
            { key: 'name', label: 'Name', primary: true, render: (e) => <span>{e.firstName} {e.lastName}<span className="block text-xs text-slate-500">{e.position}</span></span> },
            { key: 'branch', label: 'Branch', hideOnMobile: true, render: (e) => e.branch?.name ?? 'Head office' },
            { key: 'since', label: 'Started', hideOnMobile: true, render: (e) => date(e.startDate) },
            { key: 'user', label: 'App account', render: (e) => (e.user ? <span className="text-sm">{e.user.email}</span> : <span className="text-xs text-slate-400">None</span>) },
            ...(seePay ? [{ key: 'pay', label: 'Basic pay', align: 'right', hideOnMobile: true, render: (e) => (e.hasPay ? money(e.basicSalary) : <Badge tone="amber">Not set</Badge>) }] : []),
            { key: 'status', label: 'Status', render: (e) => (employed(e) ? <Badge tone="green">Employed</Badge> : <Badge>{e.active ? `Left ${date(e.endDate)}` : 'Inactive'}</Badge>) },
            { key: 'a', label: '', align: 'right', render: (e) => manage && <Button size="sm" variant="ghost" icon={Pencil} onClick={(ev) => { ev.stopPropagation(); setModal({ employee: e }); }}>Edit</Button> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">{data?.length ? 'No employees match.' : 'No employees yet.'}</p>}
        />
      </Card>
      {modal && <EmployeeModal employee={modal.employee} onClose={() => setModal(null)} />}
    </>
  );
}
