import { useNavigate } from 'react-router-dom';
import { useList } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Badge, Card, PageHeader, Table } from '../../components/ui.jsx';

/** Processing fee + collateral: paid, unpaid, or not required. */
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
      <PageHeader title="Approvals & disbursement" subtitle="An application can be approved once its processing fee and collateral are paid, by someone other than the person who captured it." />
      <div className="space-y-5">
        <Card title={`Awaiting approval (${individual(pending)?.length ?? 0})`} bodyClassName="p-0">
          <LoanTable rows={individual(pending)} onRowClick={(l) => nav(`/loans/${l.id}`)} extra={[{ key: 'upfront', label: 'Fee & collateral', render: (l) => <UpfrontBadge u={l.upfront} /> }]} />
        </Card>
        {gPending.data?.data.length > 0 && <Card title={`Group loans awaiting approval (${gPending.data.meta.total})`} bodyClassName="p-0">{groupTable(gPending.data.data)}</Card>}
        <Card title={`Approved — awaiting disbursement (${individual(approved)?.length ?? 0})`} bodyClassName="p-0">
          <LoanTable rows={individual(approved)} onRowClick={(l) => nav(`/loans/${l.id}`)} />
        </Card>
        {gApproved.data?.data.length > 0 && <Card title={`Group loans awaiting disbursement (${gApproved.data.meta.total})`} bodyClassName="p-0">{groupTable(gApproved.data.data)}</Card>}
      </div>
    </>
  );
}
