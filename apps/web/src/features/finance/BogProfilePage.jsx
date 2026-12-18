/** Who the Bank of Ghana return names: the company, its management and staff, and the advisory committee. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, Pencil, Plus, Trash2 } from 'lucide-react';
import { REGIONS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table } from '../../components/ui.jsx';

const KEYS = ['name', 'designation', 'qualification', 'appointed', 'phone', 'card'];
const blank = { name: '', designation: '', qualification: '', appointed: '', phone: '', card: '' };
const body = (p, extra) => ({ ...Object.fromEntries(KEYS.map((k) => [k, (p[k] ?? '').trim()])), appointed: p.appointed || null, ...extra });
const asStaff = (p) => body(p, { management: !!p.management });
const asMember = (p) => body(p, { meetings: Number(p.meetings) || 0 });

export default function BogProfilePage() {
  const { can } = useAuth();
  const manage = can('accounting.manage');
  const { data, isLoading, isFetching, error } = useApi('bog-profile', '/finance/bog-profile');
  const [open, setOpen] = useState(null); // { kind: 'staff' | 'committee', person }
  const save = useAction((bog) => api.put('/finance/settings', { bog }), { success: 'Saved', invalidate: ['bog-profile', 'finance-settings', 'report'], onSuccess: () => setOpen(null) });
  if (error) return <ErrorBox error={error} />;
  if (isLoading) return <Loading />;

  const busy = save.isPending || isFetching; // each save sends the whole list, so it must start from the latest
  const entered = (data.staff ?? []).filter((p) => p.entry != null);
  const saveStaff = (p) => save.mutate({ staff: p.entry == null ? [...entered.map(asStaff), asStaff(p)] : entered.map((x) => asStaff(x.entry === p.entry ? p : x)) });
  const saveMember = (p) => save.mutate({ committee: p.entry == null ? [...data.committee.map(asMember), asMember(p)] : data.committee.map((x, i) => asMember(i === p.entry ? p : x)) });
  const remove = (kind, p) => {
    if (!window.confirm(`Remove ${p.name} from the return?`)) return;
    save.mutate(kind === 'staff' ? { staff: entered.filter((x) => x.entry !== p.entry).map(asStaff) } : { committee: data.committee.filter((_, i) => i !== p.entry).map(asMember) });
  };
  const add = (kind, extra) => manage && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setOpen({ kind, person: { ...blank, entry: null, ...extra } })}>Add</Button>;
  const columns = (kind) => [
    { key: 'name', label: 'Name', primary: true, render: (p) => <><span className="font-medium text-slate-900">{p.name}</span>{p.left && <Badge tone="red" className="ml-2">Left, not in the return</Badge>}{kind === 'staff' && p.entry == null && <span className="block text-xs font-normal text-slate-500">From the employee register</span>}</> },
    { key: 'designation', label: 'Designation', render: (p) => p.designation || '—' },
    { key: 'qualification', label: 'Qualification', render: (p) => p.qualification || <span className="text-amber-700">Missing</span> },
    { key: 'appointed', label: 'Appointed', render: (p) => (p.appointed ? date(p.appointed) : <span className="text-amber-700">Missing</span>) },
    { key: 'phone', label: 'Phone', render: (p) => p.phone || '—' },
    { key: 'card', label: 'Ghana Card', render: (p) => <span className="font-mono text-xs">{p.card || '—'}</span> },
    ...(kind === 'committee' ? [{ key: 'meetings', label: 'Meetings attended', align: 'right', render: (p) => p.meetings }] : []),
    ...(manage ? [{ key: 'a', label: '', align: 'right', render: (p) => (
      <span className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" icon={Pencil} aria-label={`Edit ${p.name}`} onClick={() => setOpen({ kind, person: p })} />
        {p.entry != null && <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Remove ${p.name}`} disabled={busy} onClick={() => remove(kind, p)} />}
      </span>
    ) }] : []),
  ];
  const people = (kind, rows, empty) => <Table dense rowKey="key" rows={rows.map((p, i) => ({ ...p, key: i }))} columns={columns(kind)} empty={<p className="py-8 text-center text-sm text-slate-500">{empty}</p>} />;

  return (
    <>
      <PageHeader
        title="BoG return profiles"
        subtitle="The company, its management and staff, and the advisory committee, as named in the Bank of Ghana return."
        actions={<Link to="/reports/bog-return"><Button variant="secondary" icon={FileSpreadsheet}>Open the return</Button></Link>}
      />
      <div className="space-y-4">
        <Company data={data} manage={manage} editable={can('company.manage')} save={save} />
        {data.staff ? (
          <>
            <Card title="Key management staff" bodyClassName="p-0" actions={add('staff', { management: true })} hint="Until you add someone here, employees whose position is a manager, director, head or chief are listed.">
              {people('staff', data.staff.filter((p) => p.management), 'No key management staff yet.')}
            </Card>
            <Card title="Other staff" bodyClassName="p-0" actions={add('staff', { management: false })} hint="Active employees in payroll are listed by themselves. Edit one to add the qualification, or to make them key management.">
              {people('staff', data.staff.filter((p) => !p.management), 'No other staff yet.')}
            </Card>
          </>
        ) : <Card title="Management and staff"><p className="text-sm text-slate-600">Staff details are confidential. They need payroll access.</p></Card>}
        <Card title="Advisory committee" bodyClassName="p-0" actions={add('committee', { meetings: '0' })}>
          {people('committee', data.committee.map((p, entry) => ({ ...p, entry })), 'No committee members yet.')}
        </Card>
      </div>
      {open && <PersonModal {...open} saving={busy} onClose={() => setOpen(null)} onSave={open.kind === 'staff' ? saveStaff : saveMember} />}
    </>
  );
}

function PersonModal({ kind, person, saving, onClose, onSave }) {
  const [f, setF] = useState(() => ({ ...person, appointed: person.appointed ?? '', meetings: String(person.meetings ?? 0) }));
  const inp = (k, props) => <Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} />;
  const heading = kind === 'committee' ? 'committee member' : 'staff member';
  return (
    <Modal open wide onClose={onClose} title={person.name ? `Edit ${person.name}` : `Add a ${heading}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={f.name.trim().length < 2} loading={saving} onClick={() => onSave(f)}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name *">{inp('name')}</Field>
        <Field label="Designation">{inp('designation', { placeholder: kind === 'committee' ? 'e.g. Chairperson' : 'e.g. General manager' })}</Field>
        <Field label="Educational qualification">{inp('qualification', { placeholder: 'e.g. BSc Accounting' })}</Field>
        <Field label="Appointment date">{inp('appointed', { type: 'date', max: todayIso() })}</Field>
        <Field label="Phone">{inp('phone', { inputMode: 'tel' })}</Field>
        <Field label="Ghana Card number">{inp('card', { placeholder: 'GHA-000000000-0' })}</Field>
        {kind === 'committee'
          ? <Field label="Meetings attended this year">{inp('meetings', { type: 'number', min: 0, max: 366 })}</Field>
          : <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="size-4 accent-brand-700" checked={!!f.management} onChange={(e) => setF({ ...f, management: e.target.checked })} />Key management staff</label>}
      </div>
    </Modal>
  );
}

const COMPANY = ['proprietor', 'membershipNo', 'town', 'region', 'digitalAddress', 'boardMeetings'];
function Company({ data, manage, editable, save }) {
  const saved = JSON.stringify(COMPANY.map((k) => String(data[k] ?? '')));
  const [f, setF] = useState(null);
  useEffect(() => setF(Object.fromEntries(COMPANY.map((k, i) => [k, JSON.parse(saved)[i]]))), [saved]);
  if (!f) return null;
  const inp = (k, props) => <Input disabled={!manage} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} />;
  return (
    <Card title="The company" actions={manage && <Button size="sm" loading={save.isPending} onClick={() => save.mutate({ ...f, boardMeetings: Number(f.boardMeetings) || 0 })}>Save company</Button>}>
      <dl className="mb-4 grid gap-3 border-b border-slate-100 pb-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {[['Company name', 'name'], ['Office location', 'address'], ['Contact number', 'phone'], ['Email', 'email']].map(([label, k]) => (
          <div key={k}>
            <dt className="text-xs font-medium text-slate-500">{label}</dt>
            <dd className="mt-0.5 font-medium break-words text-slate-900">{data.company[k] || <span className="font-normal text-amber-700">Missing</span>}</dd>
          </div>
        ))}
        <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">From the company settings.{editable && <> <Link to="/admin/company" className="font-medium text-brand-600 hover:underline">Change them there</Link></>}</p>
      </dl>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Proprietor">{inp('proprietor')}</Field>
        <Field label="Membership number" hint="MCAG membership or licence number">{inp('membershipNo')}</Field>
        <Field label="Town">{inp('town')}</Field>
        <Field label="Region"><Select disabled={!manage} value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} placeholder="Choose a region" options={REGIONS.map((r) => ({ value: r, label: r }))} /></Field>
        <Field label="Digital address">{inp('digitalAddress')}</Field>
        <Field label="Board meetings held in the period">{inp('boardMeetings', { type: 'number', min: 0, max: 366 })}</Field>
      </div>
    </Card>
  );
}
