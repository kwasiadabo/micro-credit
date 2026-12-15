import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { fullName, humanize } from '../../lib/format.js';
import { Button } from '../../components/ui.jsx';
import { useList } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Badge, Card, PageHeader, Table } from '../../components/ui.jsx';

/** Registration fee + collateral: paid, unpaid, or not required. */
export const UpfrontBadge = ({ u }) => (!u || !u.required ? <span className="text-xs text-slate-400">Not required</span> : u.paid ? <Badge tone="green">Paid</Badge> : <Badge tone="amber" title={`${money(u.total)} to pay before approval`}>Unpaid · {money(u.total)}</Badge>);
import { LoanTable } from './LoanTable.jsx';

export default function ApprovalsPage() {
  const nav = useNavigate();
  const pending = useList('loans', '/loans', { status: 'PENDING', pageSize: 100 });
  const approved = useList('loans', '/loans', { status: 'APPROVED', pageSize: 100 });
  // Members' loans of a group are decided and paid out together, on the group loan.
  const individual = (q) => q.data?.data.filter((l) => !l.groupLoan);
  const gPending = useList('group-loans', '/group-loans', { status: 'PENDING', pageSize: 100 });
  const gApproved = useList('group-loans', '/group-loans', { status: 'APPROVED', pageSize: 100 });
  const { can } = useAuth();
  const waivers = useApi('waivers', '/loans/waivers', undefined, { enabled: can('waivers.approve') });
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
      <div className="space-y-5">
        <Card title={`Awaiting approval (${individual(pending)?.length ?? 0})`} bodyClassName="p-0">
          <LoanTable appliedOnly rows={individual(pending)} onRowClick={(l) => nav(`/loans/${l.id}`)} extra={[{ key: 'upfront', label: 'Fee & collateral', render: (l) => <UpfrontBadge u={l.upfront} /> }]} />
        </Card>
        {gPending.data?.data.length > 0 && <Card title={`Group loans awaiting approval (${gPending.data.meta.total})`} bodyClassName="p-0">{groupTable(gPending.data.data)}</Card>}
        <Card title={`Approved — awaiting disbursement (${individual(approved)?.length ?? 0})`} bodyClassName="p-0">
          <LoanTable appliedOnly rows={individual(approved)} onRowClick={(l) => nav(`/loans/${l.id}`)} />
        </Card>
        {waivers.data?.length > 0 && (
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
        {gApproved.data?.data.length > 0 && <Card title={`Group loans awaiting disbursement (${gApproved.data.meta.total})`} bodyClassName="p-0">{groupTable(gApproved.data.data)}</Card>}
      </div>
    </>
  );
}
