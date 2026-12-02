import { useState } from 'react';
import { codeFromName } from '@mc/shared';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { useBranches } from '../../lib/lookups.js';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Table } from '../../components/ui.jsx';

export default function BranchesPage() {
  const { data } = useBranches();
  const [edit, setEdit] = useState(null);
  return (
    <>
      <PageHeader title="Branches" actions={<Button icon={Plus} onClick={() => setEdit({ code: '', name: '', address: '', phone: '', active: true })}>New branch</Button>} />
      <Card bodyClassName="p-0">
        <Table
          onRowClick={setEdit}
          rows={data}
          columns={[
            { key: 'code', label: 'Code', render: (b) => <span className="font-mono text-xs">{b.code}</span> },
            { key: 'name', label: 'Name', render: (b) => <span className="font-medium">{b.name}</span> },
            { key: 'address', label: 'Address' },
            { key: 'phone', label: 'Phone' },
            { key: 'active', label: 'Status', render: (b) => <Badge tone={b.active ? 'green' : 'slate'}>{b.active ? 'Active' : 'Inactive'}</Badge> },
          ]}
        />
      </Card>
      {edit && <BranchModal branch={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function BranchModal({ branch, onClose }) {
  const [f, setF] = useState({ code: branch.code ?? '', name: branch.name ?? '', address: branch.address ?? '', phone: branch.phone ?? '', active: branch.active });
  const save = useAction((b) => (branch.id ? api.put(`/branches/${branch.id}`, b) : api.post('/branches', b)), { success: (b) => `Branch ${b.code} saved`, invalidate: ['branches'], onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Modal open onClose={onClose} title={branch.id ? `Edit ${branch.name}` : 'New branch'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate({ ...f, code: f.code || null })}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Code" hint={branch.id ? 'Used for cash accounts and imports' : 'Blank: made from the name'}><Input value={f.code} onChange={set('code')} readOnly={!!branch.id} placeholder={codeFromName(f.name) || 'Automatic'} className="uppercase read-only:bg-slate-50" /></Field>
        <Field label="Name *" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={set('active')} className="size-4 rounded border-slate-300" /> Active</label>
      </div>
    </Modal>
  );
}
