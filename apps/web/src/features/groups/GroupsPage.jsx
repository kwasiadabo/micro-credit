import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Plus, Search } from 'lucide-react';
import { MEETING_DAYS, MEETING_FREQUENCIES, companyWide, portfolioOnly } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { toOptions, useBranches, useOfficers } from '../../lib/lookups.js';
import { humanize, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Pagination, Select, StatusBadge, Table, Textarea, pageStart } from '../../components/ui.jsx';

export const meetingText = (g) => [g.meetingFrequency && humanize(g.meetingFrequency), g.meetingDay && `${humanize(g.meetingDay)}s`].filter(Boolean).join(' · ');

/** Create or edit a group. */
export function GroupFormModal({ open, onClose, group, onSaved }) {
  const { user } = useAuth();
  const company = companyWide(user);
  const [f, setF] = useState(() => ({
    name: group?.name ?? '',
    branchId: group?.branchId ?? (company ? '' : user.branchId),
    officerId: group?.officerId ?? '',
    meetingDay: group?.meetingDay ?? '',
    meetingFrequency: group?.meetingFrequency ?? 'WEEKLY',
    meetingPlace: group?.meetingPlace ?? '',
    formedDate: group?.formedDate ?? todayIso(),
    notes: group?.notes ?? '',
    status: group?.status ?? 'ACTIVE',
  }));
  const branches = useBranches();
  const officers = useOfficers(f.branchId || undefined);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === 'branchId' && { officerId: '' }) }));
  const body = () => ({
    name: f.name,
    branchId: f.branchId ? Number(f.branchId) : null,
    officerId: portfolioOnly(user) ? undefined : f.officerId ? Number(f.officerId) : null,
    meetingDay: f.meetingDay || null,
    meetingFrequency: f.meetingFrequency || null,
    meetingPlace: f.meetingPlace || null,
    formedDate: f.formedDate || null,
    notes: f.notes || null,
    ...(group && { status: f.status }),
  });
  const save = useAction(() => (group ? api.put(`/groups/${group.id}`, body()) : api.post('/groups', body())), {
    success: (g) => (group ? 'Group updated' : `Group ${g.name} created`),
    invalidate: ['groups', 'group'],
    onSuccess: (g) => {
      onClose();
      onSaved?.(g);
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={group ? `Edit ${group.name}` : 'New group'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.name.trim() || !f.branchId} onClick={() => save.mutate()}>{group ? 'Save' : 'Create group'}</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Group name *" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} placeholder="e.g. Asafo Market Women" autoFocus /></Field>
        {company && (
          <Field label="Branch *"><Select value={f.branchId} onChange={set('branchId')} placeholder="Select branch" options={toOptions(branches.data)} disabled={!!group && group.members?.length > 0} /></Field>
        )}
        {!portfolioOnly(user) && (
          <Field label="Loan officer"><Select value={f.officerId} onChange={set('officerId')} placeholder="Unassigned" options={toOptions(officers.data)} /></Field>
        )}
        <Field label="Meets"><Select value={f.meetingFrequency} onChange={set('meetingFrequency')} placeholder="—" options={MEETING_FREQUENCIES.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
        <Field label="Meeting day"><Select value={f.meetingDay} onChange={set('meetingDay')} placeholder="—" options={MEETING_DAYS.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
        <Field label="Meeting place" className="sm:col-span-2"><Input value={f.meetingPlace} onChange={set('meetingPlace')} placeholder="e.g. Asafo market, shed 4" /></Field>
        <Field label="Formed on"><Input type="date" max={todayIso()} value={f.formedDate} onChange={set('formedDate')} /></Field>
        {group && <Field label="Status"><Select value={f.status} onChange={set('status')} options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }]} /></Field>}
        <Field label="Notes" className="sm:col-span-2"><Textarea value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}

export default function GroupsPage() {
  const nav = useNavigate();
  const { can, user } = useAuth();
  const [params, setParams] = useState({ page: 1, q: '', branchId: '', status: 'ACTIVE' });
  const [creating, setCreating] = useState(false);
  const { data, isFetching } = useList('groups', '/groups', params);
  const branches = useBranches();
  const set = (k) => (e) => setParams((p) => ({ ...p, [k]: e.target.value, page: 1 }));

  return (
    <>
      <PageHeader
        title="Groups"
        subtitle="Solidarity groups that borrow together and guarantee each other"
        actions={can('groups.manage') && <Button icon={Plus} onClick={() => setCreating(true)}>New group</Button>}
      />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input placeholder="Search group name or number" value={params.q} onChange={set('q')} className="pl-9" />
          </div>
          {companyWide(user) && <Select value={params.branchId} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} className="w-44" />}
          <Select value={params.status} onChange={set('status')} placeholder="Any status" className="w-36" options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }]} />
        </div>
        <Table
          onRowClick={(g) => nav(`/groups/${g.id}`)}
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          columns={[
            { key: 'groupNo', label: 'No.', render: (g) => <span className="font-mono text-xs">{g.groupNo}</span> },
            { key: 'name', label: 'Group', primary: true, render: (g) => <span className="font-medium">{g.name}</span> },
            { key: 'members', label: 'Members', align: 'right', render: (g) => g.memberCount },
            { key: 'loan', label: 'Current loan', emphasis: true, render: (g) => (g.currentLoan ? <span className="inline-flex items-center gap-1.5"><StatusBadge status={g.currentLoan.status} /> {money(g.currentLoan.principal)}</span> : <span className="text-slate-400">None</span>) },
            { key: 'meeting', label: 'Meets', render: (g) => meetingText(g) || '—' },
            { key: 'place', label: 'Place', hideOnMobile: true, render: (g) => g.meetingPlace || '—' },
            { key: 'officer', label: 'Officer', render: (g) => g.officer?.name ?? '—' },
            { key: 'branch', label: 'Branch', hideOnMobile: true, render: (g) => g.branch?.name },
            { key: 'status', label: 'Status', render: (g) => (g.status === 'ACTIVE' ? <StatusBadge status="ACTIVE" /> : <Badge>Inactive</Badge>) },
            {
              key: 'statement',
              label: '',
              align: 'right',
              render: (g) => (g.statementLoan ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={FileText}
                  onClick={(e) => { e.stopPropagation(); api.file(`/group-loans/${g.statementLoan.id}/statement`, undefined, { title: `Group loan statement ${g.statementLoan.groupLoanNo}` }); }}
                  title={`Group statement ${g.statementLoan.groupLoanNo}${g.statementLoan.status === 'ACTIVE' ? '' : ' (last loan)'}`}
                  aria-label={`Group statement for ${g.name}`}
                />
              ) : null),
            },
          ]}
          empty={<p className="py-12 text-center text-sm text-slate-500">{isFetching ? 'Loading…' : 'No groups yet.'}</p>}
        />
        <Pagination meta={data?.meta} onPage={(page) => setParams((p) => ({ ...p, page }))} />
      </Card>
      {creating && <GroupFormModal open onClose={() => setCreating(false)} onSaved={(g) => nav(`/groups/${g.id}`)} />}
    </>
  );
}
