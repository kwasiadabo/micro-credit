import { useEffect, useMemo, useState } from 'react';
import { Building2, Copy, Lock, MapPin, Plus, Trash2, UserRound, Users } from 'lucide-react';
import { ADMIN_LOCKED_PERMISSIONS, PERMISSION_GROUPS, ROLE_SCOPE_LABELS, ROLE_SCOPES, codeFromName } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction } from '../../lib/hooks.js';
import { useRoles } from '../../lib/lookups.js';
import { Badge, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea, cx } from '../../components/ui.jsx';

const SCOPE_INFO = {
  COMPANY: { icon: Building2, text: 'Sees every branch' },
  BRANCH: { icon: Users, text: 'Sees only their own branch' },
  PORTFOLIO: { icon: UserRound, text: 'Sees only customers assigned to them, and can be given customers like a loan officer' },
};
const ALL = PERMISSION_GROUPS.flatMap(([, list]) => list.map(([k]) => k));
const blank = { name: '', code: '', description: '', scope: 'BRANCH', permissions: [], active: true, requireLocation: false };

/** Administration → Roles: create roles and add or take away responsibilities. */
export default function RolesPage() {
  const { can, user } = useAuth();
  const roles = useRoles();
  const manage = can('roles.manage');
  const [selected, setSelected] = useState(null); // role id, or 'new'
  const [f, setF] = useState(null);
  const list = roles.data ?? [];
  const current = selected === 'new' ? null : list.find((r) => r.id === selected) ?? list[0];

  useEffect(() => {
    if (selected === 'new') return;
    if (current) setF({ name: current.name, code: current.code, description: current.description ?? '', scope: current.scope, permissions: current.permissions ?? [], active: current.active, requireLocation: !!current.requireLocation });
  }, [current?.id, roles.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const isNew = selected === 'new';
  const own = !isNew && current?.code === user.role;
  const original = isNew ? [] : current?.permissions ?? [];
  const changes = useMemo(() => {
    if (!f) return { added: [], removed: [] };
    return { added: f.permissions.filter((p) => !original.includes(p)), removed: original.filter((p) => !f.permissions.includes(p)) };
  }, [f, original]);
  const dirty = f && (isNew || changes.added.length || changes.removed.length || f.name !== current?.name || f.scope !== current?.scope || (f.description ?? '') !== (current?.description ?? '') || f.active !== current?.active || f.requireLocation !== !!current?.requireLocation);

  const save = useAction(
    () => (isNew ? api.post('/roles', { ...f, code: f.code || null, description: f.description || null }) : api.put(`/roles/${current.id}`, { name: f.name, description: f.description || null, scope: f.scope, permissions: f.permissions, active: f.active, requireLocation: f.requireLocation })),
    { success: (r) => (isNew ? `Role ${r.name} (${r.code}) created` : `${r.name} saved — people on this role get the change when they next sign in`), invalidate: ['roles'], onSuccess: (r) => setSelected(r.id) },
  );
  const remove = useAction(() => api.del(`/roles/${current.id}`), { success: 'Role removed', invalidate: ['roles'], onSuccess: () => setSelected(null) });

  if (roles.isLoading || !f) return <Loading />;
  const locked = (p) => own && ADMIN_LOCKED_PERMISSIONS.includes(p) && original.includes(p);
  const toggle = (p) => setF({ ...f, permissions: f.permissions.includes(p) ? f.permissions.filter((x) => x !== p) : [...f.permissions, p] });
  const setGroup = (keys, on) => setF({ ...f, permissions: on ? [...new Set([...f.permissions, ...keys])] : f.permissions.filter((p) => !keys.includes(p) || locked(p)) });
  const startNew = () => { setSelected('new'); setF({ ...blank }); };

  return (
    <>
      <PageHeader
        title="Roles"
        subtitle="What each kind of staff member may do, and how much of the company they see. A user gets everything their role allows."
        actions={manage && <Button icon={Plus} onClick={startNew}>New role</Button>}
      />
      <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Card bodyClassName="p-2">
          <ul className="space-y-1">
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setSelected(r.id)} className={cx('w-full rounded-lg px-3 py-2.5 text-left transition-colors', !isNew && current?.id === r.id ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-slate-50')}>
                  <span className="flex items-center justify-between gap-2">
                    <span className={cx('font-medium', !r.active && 'text-slate-400')}>{r.name}</span>
                    <span className="text-xs tabular-nums text-slate-500">{r.users} {r.users === 1 ? 'user' : 'users'}</span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    {ROLE_SCOPE_LABELS[r.scope]} · {r.permissions.length} of {ALL.length}
                    {r.isSystem && <Badge>Built-in</Badge>}
                    {!r.active && <Badge tone="amber">Off</Badge>}
                    {r.requireLocation && <Badge tone="blue"><MapPin className="inline size-3" /> Location</Badge>}
                  </span>
                </button>
              </li>
            ))}
            {isNew && <li className="rounded-lg bg-brand-50 px-3 py-2.5 font-medium ring-1 ring-brand-200">New role</li>}
          </ul>
        </Card>

        <div className="space-y-5">
          <Card
            title={isNew ? 'New role' : current.name}
            actions={manage && (
              <>
                {!isNew && !current.isSystem && <Button size="sm" variant="ghost" icon={Trash2} loading={remove.isPending} disabled={current.users > 0} title={current.users ? 'Move its users to another role first' : undefined} onClick={() => window.confirm(`Remove the ${current.name} role?`) && remove.mutate()}>Remove</Button>}
                <Button size="sm" loading={save.isPending} disabled={!dirty || !f.name.trim()} onClick={() => save.mutate()}>{isNew ? 'Create role' : 'Save changes'}</Button>
              </>
            )}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Name *" className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} disabled={!manage} placeholder="e.g. Credit analyst" /></Field>
              <Field label="Code" hint={isNew ? 'Blank: made from the name. Cannot change later.' : 'Stored on each user; cannot change'}>
                <Input value={isNew ? f.code : current.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} disabled={!isNew || !manage} placeholder={codeFromName(f.name, { max: 12 }) || 'Automatic'} className="uppercase" />
              </Field>
              <Field label="Description" className="sm:col-span-3"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} disabled={!manage} placeholder="What people on this role do" /></Field>
              {isNew && (
                <Field label="Start from" hint="Copies the reach and responsibilities of an existing role" className="sm:col-span-2">
                  <Select value="" onChange={(e) => { const r = list.find((x) => x.code === e.target.value); if (r) setF({ ...f, scope: r.scope, permissions: [...r.permissions] }); }} placeholder="Nothing (empty role)" options={list.map((r) => ({ value: r.code, label: r.name }))} />
                </Field>
              )}
              {!isNew && !current.isSystem && manage && (
                <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Role in use</label>
              )}
            </div>

            <p className="mb-2 mt-5 text-sm font-medium text-slate-700">Reach</p>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Reach">
              {ROLE_SCOPES.map((s) => {
                const I = SCOPE_INFO[s].icon;
                return (
                  <button key={s} type="button" role="radio" aria-checked={f.scope === s} disabled={!manage} onClick={() => setF({ ...f, scope: s })} className={cx('rounded-xl p-3 text-left ring-1 transition', f.scope === s ? 'bg-brand-50 ring-2 ring-brand-500' : 'ring-slate-200 hover:bg-slate-50')}>
                    <span className="flex items-center gap-2 font-medium"><I className="size-4 text-brand-700" />{ROLE_SCOPE_LABELS[s]}</span>
                    <span className="mt-1 block text-xs text-slate-500">{SCOPE_INFO[s].text}</span>
                  </button>
                );
              })}
            </div>

            <label className="mt-4 flex items-start gap-2.5 rounded-lg bg-slate-50 px-3 py-2.5 text-sm ring-1 ring-slate-200">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-700" checked={f.requireLocation} disabled={!manage} onChange={(e) => setF({ ...f, requireLocation: e.target.checked })} />
              <span>
                <span className="flex items-center gap-1.5 font-medium"><MapPin className="size-3.5 text-brand-700" />Location required</span>
                <span className="block text-xs text-slate-500">People on this role must let their device share its location. Until it does, the app stays on a "Turn on location" screen, and they cannot record payments or make any change. Use it for field staff.</span>
              </span>
            </label>

            {!isNew && (changes.added.length > 0 || changes.removed.length > 0) && (
              <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                Unsaved: {changes.added.length > 0 && <>adds <b>{changes.added.length}</b></>}{changes.added.length > 0 && changes.removed.length > 0 && ', '}{changes.removed.length > 0 && <>takes away <b>{changes.removed.length}</b></>} responsibilit{changes.added.length + changes.removed.length === 1 ? 'y' : 'ies'}. The {current.users} {current.users === 1 ? 'person' : 'people'} on this role will be signed out to pick it up.
              </p>
            )}
          </Card>

          <Card title={`Responsibilities · ${f.permissions.length} of ${ALL.length}`}>
            <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
              {PERMISSION_GROUPS.map(([group, items]) => {
                const keys = items.map(([k]) => k);
                const on = keys.filter((k) => f.permissions.includes(k)).length;
                return (
                  <fieldset key={group} className="min-w-0">
                    <legend className="mb-2 flex w-full items-center justify-between gap-2">
                      <span className="font-semibold">{group} <span className="text-xs font-normal text-slate-500">{on}/{keys.length}</span></span>
                      {manage && (
                        <span className="flex gap-1 text-xs">
                          <button type="button" className="rounded px-1.5 py-0.5 text-brand-700 hover:bg-brand-50" onClick={() => setGroup(keys, true)}>All</button>
                          <button type="button" className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100" onClick={() => setGroup(keys, false)}>None</button>
                        </span>
                      )}
                    </legend>
                    <ul className="space-y-1">
                      {items.map(([k, label, hint]) => {
                        const checked = f.permissions.includes(k);
                        const added = !isNew && checked && !original.includes(k);
                        const removed = !isNew && !checked && original.includes(k);
                        return (
                          <li key={k}>
                            <label className={cx('flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5', added && 'bg-emerald-50', removed && 'bg-rose-50', (!manage || locked(k)) && 'cursor-default')}>
                              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-700" checked={checked} disabled={!manage || locked(k)} onChange={() => toggle(k)} />
                              <span className="min-w-0">
                                <span className="flex items-center gap-1.5 text-sm">{label}{locked(k) && <Lock className="size-3 text-slate-400" aria-label="Your own role must keep this" />}</span>
                                {hint && <span className="block text-xs text-slate-500">{hint}</span>}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </fieldset>
                );
              })}
            </div>
          </Card>
          {isNew && list.length > 0 && <p className="flex items-center gap-1.5 text-xs text-slate-500"><Copy className="size-3.5" />Tip: start from the closest existing role, then add or take away what differs.</p>}
        </div>
      </div>
    </>
  );
}
