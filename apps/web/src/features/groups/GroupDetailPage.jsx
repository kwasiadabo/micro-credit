import { LoanDatesLine } from '../../components/LoanDates.jsx';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileText, HandCoins, Pencil, UserMinus, UserPlus } from 'lucide-react';
import { GROUP_MIN_MEMBERS, GROUP_ROLES } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, fullName, humanize, money } from '../../lib/format.js';
import CustomerAvatar from '../customers/CustomerAvatar.jsx';
import { CustomerPicker } from '../loans/NewLoanPage.jsx';
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, PageHeader, Select, Stat, StatusBadge, Table } from '../../components/ui.jsx';
import { GroupFormModal, meetingText } from './GroupsPage.jsx';

const roleOptions = GROUP_ROLES.map((r) => ({ value: r, label: humanize(r) }));
const roleTone = { LEADER: 'blue', SECRETARY: 'green', TREASURER: 'amber', MEMBER: 'slate' };
export const RoleBadge = ({ role }) => (role === 'MEMBER' ? <span className="text-xs text-slate-500">Member</span> : <Badge tone={roleTone[role]}>{humanize(role)}</Badge>);

function AddMemberModal({ group, open, onClose }) {
  const [customer, setCustomer] = useState(null);
  const [role, setRole] = useState('MEMBER');
  const add = useAction(() => api.post(`/groups/${group.id}/members`, { customerId: customer.id, role }), {
    success: () => `${fullName(customer)} added to ${group.name}`,
    invalidate: ['group', 'groups'],
    onSuccess: () => {
      setCustomer(null);
      setRole('MEMBER');
      onClose();
    },
  });
  return (
    <Modal open={open} onClose={onClose} title={`Add a member to ${group.name}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!customer} loading={add.isPending} onClick={() => add.mutate()}>Add member</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Members must be active customers of {group.branch?.name}. A customer can belong to one group at a time.</p>
      <div className="space-y-3">
        <Field label="Customer *">{open && <CustomerPicker value={customer} onChange={setCustomer} params={{ branchId: group.branchId }} exclude={group.members.map((m) => m.customerId)} />}</Field>
        <Field label="Role in the group" hint="Leader, secretary and treasurer are held by one member each"><Select value={role} onChange={(e) => setRole(e.target.value)} options={roleOptions} /></Field>
      </div>
    </Modal>
  );
}

export default function GroupDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [modal, setModal] = useState(null);
  const { data: g, isLoading, error } = useApi('group', `/groups/${id}`);
  const inv = ['group', 'groups'];
  const changeRole = useAction(({ memberId, role }) => api.put(`/groups/${id}/members/${memberId}`, { role }), { success: 'Role updated', invalidate: inv });
  const remove = useAction((m) => api.del(`/groups/${id}/members/${m.id}`), { success: 'Member removed from the group', invalidate: inv });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const manage = can('groups.manage') && g.status === 'ACTIVE';
  const current = g.loans.find((l) => l.id === g.currentLoanId);
  const canApply = can('loans.apply') && g.status === 'ACTIVE' && !current && g.members.length >= GROUP_MIN_MEMBERS;
  // Group loans with a statement (paid out), running first, then newest.
  const paidOut = g.loans.filter((l) => l.disbursementDate).sort((a, b) => (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1) || String(b.disbursementDate).localeCompare(String(a.disbursementDate)));
  const openStatement = (l) => api.file(`/group-loans/${l.id}/statement`, undefined, { title: `Group loan statement ${l.groupLoanNo}` });

  return (
    <>
      <PageHeader
        back={<Link to="/groups" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Groups</Link>}
        title={<span className="flex items-center gap-2">{g.name} {g.status !== 'ACTIVE' && <Badge>Inactive</Badge>}</span>}
        subtitle={[g.groupNo, g.branch?.name, g.officer ? `Officer: ${g.officer.name}` : 'No officer assigned', meetingText(g), g.meetingPlace].filter(Boolean).join(' · ')}
        actions={
          <>
            {can('groups.manage') && <Button variant="secondary" icon={Pencil} onClick={() => setModal('edit')}>Edit</Button>}
            {current && <Button variant="secondary" icon={HandCoins} onClick={() => nav(`/group-loans/${current.id}`)}>Current loan</Button>}
            {paidOut.length > 0 && (
              <Button
                variant="secondary"
                icon={FileText}
                title={paidOut.length === 1 ? `Statement for group loan ${paidOut[0].groupLoanNo}: every member's loan, every payment and the group's balance` : 'Choose a group loan for its statement'}
                onClick={() => (paidOut.length === 1 ? openStatement(paidOut[0]) : setModal('statement'))}
              >
                Group statement
              </Button>
            )}
            {canApply && <Button icon={HandCoins} onClick={() => nav(`/groups/${g.id}/loans/new`)}>Apply for group loan</Button>}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Members" value={g.members.length} sub={g.members.length < GROUP_MIN_MEMBERS ? `${GROUP_MIN_MEMBERS} needed to borrow` : `Formed ${date(g.formedDate)}`} />
        <Stat label="Current loan" value={current ? money(current.principal) : 'None'} sub={current ? `${current.groupLoanNo} · ${humanize(current.status)}` : undefined} />
        <Stat label="Outstanding" value={current ? money(current.outstanding) : '—'} />
        <Stat label="Arrears" value={current ? money(current.arrears) : '—'} tone={current?.arrears ? 'red' : undefined} sub={current?.membersInArrears ? `${current.membersInArrears} member${current.membersInArrears === 1 ? '' : 's'} behind` : current ? 'Everyone up to date' : undefined} />
      </div>

      <div className="mt-5 space-y-5">
        <Card title={`Members (${g.members.length})`} bodyClassName="p-0" actions={manage && <Button size="sm" icon={UserPlus} onClick={() => setModal('add')}>Add member</Button>}>
          <Table
            rows={g.members}
            columns={[
              {
                key: 'name',
                label: 'Member',
                primary: true,
                render: (m) => (
                  <span className="flex items-center gap-2.5">
                    <CustomerAvatar customer={m.customer} size="size-8" />
                    <span>
                      <Link to={`/customers/${m.customerId}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline" onClick={(e) => e.stopPropagation()}>{fullName(m.customer)}</Link>
                      <span className="block text-xs text-slate-500">{m.customer.customerNo}</span>
                    </span>
                  </span>
                ),
              },
              {
                key: 'role',
                label: 'Role',
                render: (m) =>
                  manage ? (
                    <Select value={m.role} onChange={(e) => changeRole.mutate({ memberId: m.id, role: e.target.value })} options={roleOptions} className="w-36" aria-label={`Role of ${fullName(m.customer)}`} />
                  ) : (
                    <RoleBadge role={m.role} />
                  ),
              },
              { key: 'phone', label: 'Phone', render: (m) => m.customer.phone },
              { key: 'joined', label: 'Joined', hideOnMobile: true, render: (m) => date(m.joinedDate) },
              { key: 'loan', label: 'Current loan', emphasis: true, render: (m) => (m.currentLoan ? <Link className="font-mono text-xs text-brand-700 hover:underline" to={`/loans/${m.currentLoan.id}`}>{m.currentLoan.loanNo}</Link> : <span className="text-slate-400">—</span>) },
              { key: 'out', label: 'Outstanding', align: 'right', render: (m) => (m.currentLoan && ['ACTIVE', 'CLOSED'].includes(m.currentLoan.status) ? money(m.currentLoan.totalOutstanding) : '—') },
              { key: 'arr', label: 'Arrears', align: 'right', render: (m) => (m.currentLoan?.arrearsAmount ? <span className="text-rose-600">{money(m.currentLoan.arrearsAmount)}</span> : '—') },
              {
                key: 'a',
                label: '',
                align: 'right',
                render: (m) =>
                  manage && (
                    <Button size="sm" variant="ghost" icon={UserMinus} disabled={!!m.currentLoan && ['PENDING', 'APPROVED', 'ACTIVE'].includes(m.currentLoan.status)} title={m.currentLoan ? 'Has a loan in progress' : undefined} onClick={() => window.confirm(`Remove ${fullName(m.customer)} from ${g.name}?`) && remove.mutate(m)}>
                      Remove
                    </Button>
                  ),
              },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No members yet. {manage && 'Add at least three to be able to borrow.'}</p>}
          />
        </Card>

        <Card title="Group loans" bodyClassName="p-0">
          <Table
            rows={g.loans}
            onRowClick={(l) => nav(`/group-loans/${l.id}`)}
            columns={[
              { key: 'no', label: 'Group loan', render: (l) => <span className="font-mono text-xs">{l.groupLoanNo}</span> },
              { key: 'product', label: 'Product · dates', primary: true, render: (l) => <span className="block"><span className="font-medium">{l.product?.name}</span><LoanDatesLine loan={l} /></span> },
              { key: 'members', label: 'Members', align: 'right', render: (l) => l.memberCount },
              { key: 'principal', label: 'Principal', align: 'right', render: (l) => money(l.principal) },
              { key: 'out', label: 'Outstanding', align: 'right', emphasis: true, render: (l) => (['ACTIVE', 'CLOSED'].includes(l.status) ? money(l.outstanding) : '—') },
              { key: 'arr', label: 'Arrears', align: 'right', render: (l) => (l.arrears ? <span className="text-rose-600">{money(l.arrears)}</span> : '—') },
              { key: 'status', label: 'Status', render: (l) => <StatusBadge status={l.status} /> },
              { key: 'statement', label: '', align: 'right', render: (l) => (l.disbursementDate ? <Button size="sm" variant="ghost" icon={FileText} onClick={(e) => { e.stopPropagation(); openStatement(l); }} title={`Group statement ${l.groupLoanNo}`} aria-label={`Group statement ${l.groupLoanNo}`} /> : null) },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">This group has not borrowed yet.</p>}
          />
        </Card>

        {g.formerMembers.length > 0 && (
          <Card title={`Former members (${g.formerMembers.length})`}>
            <ul className="divide-y divide-slate-100 text-sm">
              {g.formerMembers.map((m) => (
                <li key={m.id} className="flex justify-between py-2">
                  <Link to={`/customers/${m.customerId}`} className="text-slate-700 hover:underline">{fullName(m.customer)}</Link>
                  <span className="text-xs text-slate-500">{date(m.joinedDate)} – {date(m.leftDate)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {modal === 'edit' && <GroupFormModal open group={g} onClose={() => setModal(null)} />}
      <AddMemberModal group={g} open={modal === 'add'} onClose={() => setModal(null)} />
      {modal === 'statement' && (
        <Modal open onClose={() => setModal(null)} title="Group statement — choose a group loan">
          <ul className="divide-y divide-slate-100">
            {paidOut.map((l) => (
              <li key={l.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-1 py-2.5 text-left hover:bg-slate-50" onClick={() => { setModal(null); openStatement(l); }}>
                  <span>
                    <span className="font-mono text-sm">{l.groupLoanNo}</span> <span className="text-sm text-slate-600">{l.product?.name}</span>
                    <span className="block text-xs text-slate-500">Paid out {date(l.disbursementDate)} · {money(l.principal)} · balance {money(l.outstanding)}</span>
                  </span>
                  <StatusBadge status={l.status} />
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
