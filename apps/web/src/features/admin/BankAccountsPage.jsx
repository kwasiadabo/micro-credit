import { useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { useBankAccounts, useBranches, toOptions } from '../../lib/lookups.js';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table } from '../../components/ui.jsx';

export default function BankAccountsPage() {
  const { data } = useBankAccounts('');
  const [edit, setEdit] = useState(null);
  return (
    <>
      <PageHeader
        title="Company bank accounts"
        subtitle="Accounts loans are paid out from by cheque or bank transfer"
        actions={<Button icon={Plus} onClick={() => setEdit({ bankName: '', bankBranch: '', accountName: '', accountNumber: '', branchId: '', active: true })}>New bank account</Button>}
      />
      <Card bodyClassName="p-0">
        <Table
          onRowClick={setEdit}
          rows={data}
          columns={[
            { key: 'bankName', label: 'Bank', render: (a) => <span className="font-medium">{a.bankName}</span> },
            { key: 'bankBranch', label: 'Bank branch' },
            { key: 'accountName', label: 'Account name' },
            { key: 'accountNumber', label: 'Account number', render: (a) => <span className="font-mono text-xs">{a.accountNumber}</span> },
            { key: 'branch', label: 'Used by', render: (a) => a.branch?.name ?? 'All branches' },
            { key: 'active', label: 'Status', render: (a) => <Badge tone={a.active ? 'green' : 'slate'}>{a.active ? 'Active' : 'Inactive'}</Badge> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No bank accounts yet. Add one before disbursing by cheque or transfer.</p>}
        />
      </Card>
      {edit && <BankAccountModal account={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function BankAccountModal({ account, onClose }) {
  const branches = useBranches();
  const [f, setF] = useState({ bankName: account.bankName, bankBranch: account.bankBranch ?? '', accountName: account.accountName, accountNumber: account.accountNumber, branchId: account.branchId ?? '', active: account.active });
  const save = useAction((b) => (account.id ? api.put(`/bank-accounts/${account.id}`, b) : api.post('/bank-accounts', b)), { success: 'Bank account saved', invalidate: ['bank-accounts'], onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title={account.id ? `Edit ${account.bankName} — ${account.accountNumber}` : 'New bank account'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate({ ...f, bankBranch: f.bankBranch || null, branchId: f.branchId ? Number(f.branchId) : null })}>Save</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Bank *"><Input value={f.bankName} onChange={set('bankName')} placeholder="e.g. GCB Bank" /></Field>
        <Field label="Bank branch"><Input value={f.bankBranch} onChange={set('bankBranch')} /></Field>
        <Field label="Account name *"><Input value={f.accountName} onChange={set('accountName')} /></Field>
        <Field label="Account number *"><Input value={f.accountNumber} onChange={set('accountNumber')} /></Field>
        <Field label="Used by branch" hint="Leave blank if any branch may pay from it"><Select value={f.branchId} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} /></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.active} onChange={set('active')} className="size-4 rounded border-slate-300" /> Active</label>
      </div>
    </Modal>
  );
}
