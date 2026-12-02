import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { money } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table } from '../../components/ui.jsx';
import { TYPE_LABEL, useGlAccounts } from './common.jsx';

const inv = ['gl-accounts', 'accounting-dashboard'];

function AccountModal({ account, onClose }) {
  const editing = !!account?.id;
  const [f, setF] = useState({ code: account?.code ?? '', name: account?.name ?? '', type: account?.type ?? 'EXPENSE', description: account?.description ?? '', isCash: !!account?.isCash });
  const save = useAction(
    () => (editing ? api.put(`/accounting/accounts/${account.id}`, { name: f.name, description: f.description || null }) : api.post('/accounting/accounts', { ...f, description: f.description || null })),
    { success: editing ? 'Account updated' : (a) => `Account ${a.code} added`, invalidate: inv, onSuccess: onClose },
  );
  const deactivate = useAction(() => api.put(`/accounting/accounts/${account.id}`, { active: !account.active }), { success: account?.active ? 'Account deactivated' : 'Account re-activated', invalidate: inv, onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Edit ${account.code}` : 'New ledger account'}
      footer={
        <>
          {editing && !account.system && <Button variant="ghost" className="mr-auto" loading={deactivate.isPending} onClick={() => deactivate.mutate()}>{account.active ? 'Deactivate' : 'Re-activate'}</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!f.name.trim()} onClick={() => save.mutate()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Code" hint={editing ? undefined : `Blank: the next free ${TYPE_LABEL[f.type]?.replace(/s$/, '').toLowerCase() ?? ''} number (assets 1xxx, liabilities 2xxx, equity 3xxx, income 4xxx, expenses 5xxx)`}><Input value={f.code} onChange={set('code')} disabled={editing} placeholder="Automatic" /></Field>
        <Field label="Type *"><Select value={f.type} onChange={set('type')} disabled={editing} options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label: label.replace(/s$/, '') }))} /></Field>
        <Field label="Name *" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Description" className="sm:col-span-2"><Input value={f.description} onChange={set('description')} /></Field>
        {!editing && f.type === 'ASSET' && (
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" className="size-4 accent-brand-700" checked={f.isCash} onChange={(e) => setF({ ...f, isCash: e.target.checked })} /> Holds money (cash, bank or mobile money): appears in the cash position and can pay vouchers
          </label>
        )}
      </div>
      {editing && account.system && <p className="mt-3 text-xs text-slate-500">Used by the automatic postings: it can be renamed but not deactivated.</p>}
    </Modal>
  );
}

export default function ChartPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState(null);
  const { data, isLoading } = useGlAccounts({ includeInactive: showInactive ? 'true' : undefined });
  if (isLoading) return <Loading />;
  return (
    <>
      <PageHeader
        title="Chart of accounts"
        subtitle="Every account in the general ledger with its balance today. Open an account to see its ledger."
        actions={
          <>
            <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" className="size-4 accent-brand-700" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
            {can('accounting.manage') && <Button icon={Plus} onClick={() => setModal({})}>New account</Button>}
          </>
        }
      />
      <div className="space-y-5">
        {Object.entries(TYPE_LABEL).map(([type, label]) => {
          const rows = data.filter((a) => a.type === type);
          if (!rows.length) return null;
          return (
            <Card key={type} title={label} bodyClassName="p-0">
              <Table
                dense
                numbered={false}
                rows={rows}
                onRowClick={(a) => nav(`/reports/general-ledger?glAccountId=${a.id}`)}
                columns={[
                  { key: 'code', label: 'Code', render: (a) => <span className="font-mono text-xs">{a.code}</span> },
                  {
                    key: 'name',
                    label: 'Account',
                    primary: true,
                    render: (a) => (
                      <span className={a.active ? '' : 'text-slate-400 line-through'}>
                        {a.name} {a.system && <Badge className="ml-1">System</Badge>} {a.isCash && <Badge tone="green" className="ml-1">Cash</Badge>}
                        {a.description && <span className="block text-xs text-slate-500">{a.description}</span>}
                      </span>
                    ),
                  },
                  { key: 'balance', label: 'Balance', align: 'right', emphasis: true, render: (a) => <span className={a.balance < 0 ? 'text-rose-600' : ''}>{money(a.balance)}</span> },
                  { key: 'a', label: '', align: 'right', render: (a) => can('accounting.manage') && <Button size="sm" variant="ghost" icon={Pencil} onClick={(e) => { e.stopPropagation(); setModal(a); }}>Edit</Button> },
                ]}
              />
            </Card>
          );
        })}
      </div>
      {modal && <AccountModal account={modal.id ? modal : null} onClose={() => setModal(null)} />}
    </>
  );
}
