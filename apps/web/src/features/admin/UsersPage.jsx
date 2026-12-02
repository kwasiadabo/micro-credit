import { useState } from 'react';
import { Plus } from 'lucide-react';
import { PASSWORD_HINT, ROLE_LABELS, ROLES } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useBranches, toOptions } from '../../lib/lookups.js';
import { dateTime } from '../../lib/format.js';
import { useAuth } from '../../lib/auth.jsx';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table } from '../../components/ui.jsx';

export default function UsersPage() {
  const { data } = useApi('users', '/users');
  const [edit, setEdit] = useState(null);
  return (
    <>
      <PageHeader title="Users" subtitle="Staff accounts and roles" actions={<Button icon={Plus} onClick={() => setEdit({ name: '', email: '', phone: '', role: 'LOAN_OFFICER', branchId: '', active: true })}>New user</Button>} />
      <Card bodyClassName="p-0">
        <Table
          onRowClick={setEdit}
          rows={data}
          columns={[
            { key: 'name', label: 'Name', render: (u) => <span className="font-medium">{u.name}</span> },
            { key: 'email', label: 'Email' },
            { key: 'role', label: 'Role', render: (u) => ROLE_LABELS[u.role] },
            { key: 'branch', label: 'Branch', render: (u) => u.branch?.name ?? 'All branches' },
            { key: 'last', label: 'Last sign-in', render: (u) => dateTime(u.lastLoginAt) },
            {
              key: 'active',
              label: 'Status',
              render: (u) => (
                <span className="flex gap-1">
                  <Badge tone={u.active ? 'green' : 'slate'}>{u.active ? 'Active' : 'Disabled'}</Badge>
                  {u.lockedUntil && new Date(u.lockedUntil) > new Date() && <Badge tone="red">Locked</Badge>}
                  {u.totpEnabled && <Badge tone="blue">Two-step</Badge>}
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
                </span>
              ),
            },
          ]}
        />
      </Card>
      {edit && <UserModal user={edit} onClose={() => setEdit(null)} />}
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
  const [f, setF] = useState({ name: user.name, email: user.email, phone: user.phone ?? '', role: user.role, branchId: user.branchId ?? '', active: user.active, password: '' });
  const save = useAction((b) => (user.id ? api.put(`/users/${user.id}`, b) : api.post('/users', b)), { success: 'User saved', invalidate: ['users'], onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = () => {
    const body = { ...f, branchId: f.branchId ? Number(f.branchId) : null, phone: f.phone || null };
    if (!body.password) delete body.password;
    save.mutate(body);
  };
  const branchless = ['ADMIN', 'ACCOUNTANT', 'AUDITOR'].includes(f.role);
  return (
    <Modal open onClose={onClose} title={user.id ? `Edit ${user.name}` : 'New user'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name *"><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="Email *"><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Role *"><Select value={f.role} onChange={set('role')} options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} /></Field>
        <Field label={branchless ? 'Branch (optional)' : 'Branch *'} hint={branchless ? 'Admins and auditors see all branches' : undefined}>
          <Select value={f.branchId} onChange={set('branchId')} placeholder="—" options={toOptions(branches.data)} />
        </Field>
        <Field label={user.id ? 'New password' : 'Password *'} hint={`${PASSWORD_HINT}${user.id ? ' Setting one signs the user out everywhere.' : ''}`}><Input type="password" autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={set('active')} className="size-4 rounded border-slate-300" /> Active</label>
      </div>
    </Modal>
  );
}
