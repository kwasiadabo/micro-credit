import { useState } from 'react';
import { ClipboardCheck, Plus, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import SessionsCard from '../security/SessionsCard.jsx';
import { PASSWORD_HINT, ROLE_SCOPE_LABELS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useBranches, useRoles, toOptions } from '../../lib/lookups.js';
import { dateTime } from '../../lib/format.js';
import { useAuth } from '../../lib/auth.jsx';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table } from '../../components/ui.jsx';

export default function UsersPage() {
  const { data } = useApi('users', '/users');
  const roles = useRoles();
  const roleName = (code) => roles.data?.find((r) => r.code === code)?.name ?? code;
  const nav = useNavigate();
  // Loan officers (portfolio roles) can hand their customers to someone else: open Customers filtered to them, all ticked.
  const isPortfolio = (code) => roles.data?.find((r) => r.code === code)?.scope === 'PORTFOLIO';
  const [edit, setEdit] = useState(null);
  const [sessionsOf, setSessionsOf] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewNotes, setReviewNotes] = useState('');
  const review = useAction(() => api.post('/users/access-review', { notes: reviewNotes }), { success: 'Access review recorded', onSuccess: () => { setReviewing(false); setReviewNotes(''); } });
  return (
    <>
      <PageHeader title="Users" subtitle="Staff accounts and roles" actions={<><Button variant="secondary" icon={ClipboardCheck} onClick={() => setReviewing(true)}>Record access review</Button><Button icon={Plus} onClick={() => setEdit({ name: '', email: '', phone: '', role: 'LOAN_OFFICER', branchId: '', active: true })}>New user</Button></>} />
      {data?.some((u) => u.active && !u.canSignIn) && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Apart from administrators, only active employees of the company can use the app. Accounts marked <b>Can't sign in</b> are not linked to an active employee: open each one and choose the employee it is for.
        </div>
      )}
      <Card bodyClassName="p-0">
        <Table
          onRowClick={setEdit}
          rows={data}
          columns={[
            {
              key: 'name',
              label: 'Name',
              render: (u) => (
                <span className="flex flex-col">
                  <span className="font-medium">{u.name}</span>
                  {u.employee ? <span className="text-xs text-slate-500">{[u.employee.staffNo, u.employee.position].filter(Boolean).join(' · ') || 'Employee'}</span> : u.role === 'ADMIN' && <span className="text-xs text-slate-500">Administrator — no employee needed</span>}
                </span>
              ),
            },
            { key: 'email', label: 'Email' },
            {
              key: 'role',
              label: 'Role',
              render: (u) => (
                <span className="flex flex-col items-start">
                  {roleName(u.role)}
                  {isPortfolio(u.role) && (
                    <button type="button" className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline" title={`Open ${u.name}'s customers, all ticked, to assign them to another officer`} onClick={(e) => { e.stopPropagation(); nav(`/customers?officerId=${u.id}&selectAll=1`); }}>
                      <Users className="size-3.5" />Move customers
                    </button>
                  )}
                </span>
              ),
            },
            { key: 'branch', label: 'Branch', render: (u) => u.branch?.name ?? 'All branches' },
            { key: 'last', label: 'Last sign-in', render: (u) => dateTime(u.lastLoginAt) },
            {
              key: 'active',
              label: 'Status',
              render: (u) => (
                <span className="flex gap-1">
                  <Badge tone={u.active ? 'green' : 'slate'}>{u.active ? 'Active' : u.deactivatedReason === 'INACTIVE' ? 'Disabled: unused' : 'Disabled'}</Badge>
                  {u.active && !u.canSignIn && <Badge tone="red">{u.employee ? 'Employee has left' : 'Not an employee'} — can't sign in</Badge>}
                  {u.lockedUntil && new Date(u.lockedUntil) > new Date() && <Badge tone="red">Locked</Badge>}
                  {u.totpEnabled && <Badge tone="blue">Two-step</Badge>}
                  {u.mustChangePassword && <Badge tone="amber">New password due</Badge>}
                </span>
              ),
            },
            {
              key: 'a',
              label: '',
              align: 'right',
              render: (u) => (
                <span className="inline-flex gap-1">
                  {u.lockedUntil && new Date(u.lockedUntil) > new Date() && <UnlockButton user={u} />}
                  {u.totpEnabled && <ResetTwoStepButton user={u} />}
                  {u.active && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setSessionsOf(u); }}>Sessions</Button>}

                </span>
              ),
            },
          ]}
        />
      </Card>
      {edit && <UserModal user={edit} onClose={() => setEdit(null)} />}
      <Modal open={!!sessionsOf} onClose={() => setSessionsOf(null)} title={`${sessionsOf?.name ?? ''}: sessions`} footer={<Button variant="secondary" onClick={() => setSessionsOf(null)}>Close</Button>}>
        {sessionsOf && <SessionsCard userId={sessionsOf.id} />}
      </Modal>
      <Modal open={reviewing} onClose={() => setReviewing(false)} title="Record an access review" footer={<><Button variant="secondary" onClick={() => setReviewing(false)}>Cancel</Button><Button loading={review.isPending} disabled={reviewNotes.trim().length < 5} onClick={() => review.mutate()}>Record</Button></>}>
        <p className="mb-3 text-sm text-slate-600">Check every login on the <Link to="/reports/user-access-review" className="font-medium text-brand-600 hover:underline">user access review report</Link> against the staff list: switch off leavers, correct roles and branches, and look at each flag. Then record what was done.</p>
        <Field label="What was checked and changed"><Input value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} placeholder="e.g. All 24 logins checked; switched off 2 leavers; moved Ama to Kumasi" /></Field>
      </Modal>
    </>
  );
}

/** Lost phone: remove the user's two-step sign-in so they set it up again. */
function ResetTwoStepButton({ user }) {
  const { user: me } = useAuth();
  const act = useAction(() => api.post(`/users/${user.id}/reset-two-step`), { success: `${user.name} will set up two-step sign-in again`, invalidate: ['users'] });
  if (user.id === me.id) return null;
  return (
    <Button size="sm" variant="ghost" loading={act.isPending} onClick={(e) => { e.stopPropagation(); if (window.confirm(`Reset two-step sign-in for ${user.name}? Do this only after checking who is asking (e.g. a lost phone).`)) act.mutate(); }}>
      Reset two-step
    </Button>
  );
}

function UnlockButton({ user }) {
  const act = useAction(() => api.post(`/users/${user.id}/unlock`), { success: `${user.name} unlocked`, invalidate: ['users'] });
  return (
    <Button size="sm" variant="secondary" loading={act.isPending} onClick={(e) => { e.stopPropagation(); act.mutate(); }}>
      Unlock
    </Button>
  );
}

function UserModal({ user, onClose }) {
  const branches = useBranches();
  const [f, setF] = useState({ name: user.name, email: user.email, phone: user.phone ?? '', role: user.role, branchId: user.branchId ?? '', active: user.active, password: '', mustChangePassword: true, employeeId: user.employee?.id ?? '' });
  const employees = useApi('user-employees', '/users/employees');
  // Employees free for an account, plus the one this account already has.
  const choices = (employees.data ?? []).filter((e) => !e.userId || e.userId === user.id);
  const pickEmployee = (e) => {
    const id = e.target.value;
    const emp = choices.find((x) => String(x.id) === id);
    if (!emp) return setF({ ...f, employeeId: '' });
    // A new account takes its details from the employee record; an existing one keeps what it has.
    setF({
      ...f,
      employeeId: id,
      ...(!user.id && { name: `${emp.firstName} ${emp.lastName}`, email: emp.email ?? f.email, phone: emp.phone ?? f.phone, branchId: emp.branchId ?? f.branchId }),
    });
  };
  const save = useAction((b) => (user.id ? api.put(`/users/${user.id}`, b) : api.post('/users', b)), { success: 'User saved', invalidate: ['users', 'user-employees'], onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = () => {
    const body = { ...f, branchId: f.branchId ? Number(f.branchId) : null, phone: f.phone || null, employeeId: f.employeeId ? Number(f.employeeId) : null };
    if (!user.id && !body.employeeId) delete body.employeeId;
    if (!body.password) {
      delete body.password;
      delete body.mustChangePassword; // only applies to a password being set now
    }
    save.mutate(body);
  };
  const roles = useRoles();
  const role = roles.data?.find((r) => r.code === f.role);
  const branchless = role?.scope === 'COMPANY';
  const needsEmployee = f.role !== 'ADMIN';
  return (
    <Modal open onClose={onClose} title={user.id ? `Edit ${user.name}` : 'New user'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={needsEmployee && !f.employeeId} onClick={submit}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label={needsEmployee ? 'Employee *' : 'Employee (optional)'}
          className="sm:col-span-2"
          hint={needsEmployee ? 'Apart from administrators, only active employees of the company can use the app. Add new staff under Payroll → Employees first.' : 'Administrators may have an account without being on the payroll.'}
        >
          <Select value={f.employeeId} onChange={pickEmployee} placeholder={needsEmployee ? 'Choose the employee…' : 'Not an employee'} options={choices.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}${e.staffNo ? ` (${e.staffNo})` : ''}${e.position ? ` — ${e.position}` : ''}` }))} />
        </Field>
        <Field label="Full name *"><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="Email *"><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Role *" hint={role ? `Reach: ${ROLE_SCOPE_LABELS[role.scope].toLowerCase()}` : undefined}><Select value={f.role} onChange={set('role')} options={(roles.data ?? []).filter((r) => r.active || r.code === f.role).map((r) => ({ value: r.code, label: r.name }))} /></Field>
        <Field label={branchless ? 'Branch (optional)' : 'Branch *'} hint={branchless ? 'This role sees all branches' : undefined}>
          <Select value={f.branchId} onChange={set('branchId')} placeholder="—" options={toOptions(branches.data)} />
        </Field>
        <Field label={user.id ? 'New password' : 'Password *'} hint={`${PASSWORD_HINT}${user.id ? ' Setting one signs the user out everywhere.' : ''}`}><Input type="password" autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={set('active')} className="size-4 rounded border-slate-300" /> Active</label>
        {f.password && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.mustChangePassword} onChange={set('mustChangePassword')} className="size-4 rounded border-slate-300" /> Must choose their own password at first sign-in</label>}
      </div>
    </Modal>
  );
}
