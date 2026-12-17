import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { fullName, humanize } from '../../lib/format.js';
import { Button } from '../../components/ui.jsx';
import { useList } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Badge, Card, Input, PageHeader, Pagination, Table, Tabs, pageStart } from '../../components/ui.jsx';

/** Registration fee + collateral: paid, unpaid, or not required. */
export const UpfrontBadge = ({ u }) => (!u || !u.required ? <span className="text-xs text-slate-400">Not required</span> : u.paid ? <Badge tone="green">Paid</Badge> : <Badge tone="amber" title={`${money(u.total)} to pay before approval`}>Unpaid · {money(u.total)}</Badge>);
import { LoanTable } from './LoanTable.jsx';
import { RequestsTab } from './Requests.jsx';

export default function ApprovalsPage() {
  const nav = useNavigate();
  const gPending = useList('group-loans', '/group-loans', { status: 'PENDING', pageSize: 100 });
  const gApproved = useList('group-loans', '/group-loans', { status: 'APPROVED', pageSize: 100 });
  const { can } = useAuth();
  const waivers = useApi('waivers', '/loans/waivers', undefined, { enabled: can('waivers.approve') });
  // How many wait at each step, for the tabs (members' loans of a group are counted on the group loan).
  const nPending = useList('loans', '/loans', { status: 'PENDING', individual: 'true', pageSize: 1 }).data?.meta?.total;
  const nApproved = useList('loans', '/loans', { status: 'APPROVED', individual: 'true', pageSize: 1 }).data?.meta?.total;
  const nGroupPending = gPending.data?.meta?.total;
  const nGroupApproved = gApproved.data?.meta?.total;
  const nWaivers = waivers.data?.length;
  const nRequests = useApi('approval-requests', '/approval-requests', { status: 'PENDING' }).data?.length;
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'pending';
  const tabs = [
    { value: 'pending', label: 'Awaiting approval', count: nPending },
    { value: 'group-pending', label: 'Group loans awaiting approval', count: nGroupPending },
    { value: 'approved', label: 'Approved — awaiting disbursement', count: nApproved },
    // Shown when there is something in them (or when opened from a link).
    ...(nGroupApproved > 0 || tab === 'group-approved' ? [{ value: 'group-approved', label: 'Group loans awaiting disbursement', count: nGroupApproved }] : []),
    ...(nWaivers > 0 || tab === 'waivers' ? [{ value: 'waivers', label: 'Waivers', count: nWaivers }] : []),
    { value: 'requests', label: 'Reversals & write-offs', count: nRequests },
  ];
  const decide = useAction(({ id, ok }) => api.post(`/loans/waivers/${id}/${ok ? 'approve' : 'reject'}`), { success: 'Waiver decided', invalidate: ['waivers', 'loan', 'loans'] });
  const groupTable = (rows) => (
    <Table
      rows={rows}
      onRowClick={(g) => nav(`/group-loans/${g.id}`)}
      columns={[
        { key: 'no', label: 'Group loan', render: (g) => <span className="font-mono text-xs">{g.groupLoanNo}</span> },
        { key: 'group', label: 'Group', primary: true, render: (g) => <span className="font-medium">{g.group.name}</span> },
        { key: 'members', label: 'Members', align: 'right', render: (g) => g.memberCount },
        { key: 'principal', label: 'Total', align: 'right', emphasis: true, render: (g) => money(g.principal) },
        { key: 'product', label: 'Product', render: (g) => g.product?.code },
        { key: 'terms', label: 'Terms', render: (g) => `${g.instalments} × ${g.frequency.toLowerCase()}` },
        { key: 'applied', label: 'Applied', render: (g) => date(g.applicationDate) },
        { key: 'by', label: 'Captured by', render: (g) => g.creator?.name },
      ]}
    />
  );
  return (
    <>
      <PageHeader title="Approvals & disbursement" subtitle="An application can be approved once its registration fee and collateral are paid, by someone other than the person who captured it." />
      <Tabs value={tab} onChange={(t) => setSp(t === 'pending' ? {} : { tab: t }, { replace: true })} tabs={tabs} />
      <div className="space-y-5">
        {tab === 'pending' && <LoanQueue status="PENDING" title="Awaiting approval" onOpen={(l) => nav(`/loans/${l.id}`)} extra={[{ key: 'upfront', label: 'Fee & collateral', render: (l) => <UpfrontBadge u={l.upfront} /> }]} />}
        {tab === 'group-pending' && (
          <Card title={`Group loans awaiting approval (${nGroupPending ?? 0})`} bodyClassName="p-0">
            {nGroupPending ? groupTable(gPending.data.data) : <p className="py-10 text-center text-sm text-slate-500">No group loans are waiting for approval.</p>}
          </Card>
        )}
        {tab === 'approved' && <LoanQueue status="APPROVED" title="Approved — awaiting disbursement" onOpen={(l) => nav(`/loans/${l.id}`)} />}
        {tab === 'waivers' && waivers.data && (
          <Card title={`Waivers awaiting approval (${waivers.data.length})`} bodyClassName="p-0">
            <Table
              rows={waivers.data}
              onRowClick={(w) => nav(`/loans/${w.loan.id}`)}
              columns={[
                { key: 'loan', label: 'Loan', render: (w) => <span className="font-mono text-xs">{w.loan.loanNo}</span> },
                { key: 'customer', label: 'Customer', primary: true, render: (w) => fullName(w.loan.customer) },
                { key: 'kind', label: 'Waive', render: (w) => humanize(w.kind) },
                { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (w) => money(w.amount) },
                { key: 'reason', label: 'Reason', render: (w) => <span className="text-xs">{w.reason}</span> },
                { key: 'by', label: 'Asked by', render: (w) => w.requester?.name },
                { key: 'a', label: '', align: 'right', render: (w) => <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}><Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: w.id, ok: false })}>Reject</Button><Button size="sm" variant="success" onClick={() => decide.mutate({ id: w.id, ok: true })}>Approve</Button></span> },
              ]}
            />
          </Card>
        )}
        {tab === 'requests' && (
          <Card title="Reversals, restructures & write-offs" hint="Asked by one person, done only when someone else approves." bodyClassName="p-4">
            <RequestsTab />
          </Card>
        )}
        {tab === 'group-approved' && (
          <Card title={`Group loans awaiting disbursement (${nGroupApproved ?? 0})`} bodyClassName="p-0">
            {nGroupApproved ? groupTable(gApproved.data.data) : <p className="py-10 text-center text-sm text-slate-500">No group loans are waiting to be paid out.</p>}
          </Card>
        )}
      </div>
    </>
  );
}

/**
 * Loans waiting at one step (applied, or approved and not yet paid out), searchable by loan number, customer name,
 * customer number or phone. Members' loans of a group are left out: they are decided and paid out on the group loan.
 */
function LoanQueue({ status, title, onOpen, extra }) {
  const [p, setP] = useState({ page: 1, q: '' });
  const all = useList('loans', '/loans', { status, individual: 'true', pageSize: 1 }); // the count, whatever is searched
  const { data, isFetching } = useList('loans', '/loans', { status, individual: 'true', q: p.q || undefined, page: p.page, pageSize: 25 });
  const total = all.data?.meta?.total;
  const searching = !!p.q.trim();
  return (
    <Card
      title={`${title} (${total ?? 0})`}
      bodyClassName="p-0"
      actions={
        (total > 0 || searching) && (
          <div className="relative w-72 max-w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label={`Search ${title.toLowerCase()}`}
              className="pl-9"
              placeholder="Loan no., customer, number or phone"
              value={p.q}
              onChange={(e) => setP({ page: 1, q: e.target.value })}
            />
          </div>
        )
      }
    >
      {searching && data?.meta && (
        <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-500">
          {isFetching ? 'Searching…' : `${data.meta.total} of ${total} match “${p.q.trim()}”`}
        </p>
      )}
      <LoanTable appliedOnly rows={data?.data} startIndex={pageStart(data?.meta)} onRowClick={onOpen} extra={extra} />
      {data?.meta?.totalPages > 1 && <Pagination meta={data.meta} onPage={(page) => setP({ ...p, page })} />}
    </Card>
  );
}
