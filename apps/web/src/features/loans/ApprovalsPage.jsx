import { useNavigate } from 'react-router-dom';
import { useList } from '../../lib/hooks.js';
import { Card, PageHeader } from '../../components/ui.jsx';
import { LoanTable } from './LoanTable.jsx';

export default function ApprovalsPage() {
  const nav = useNavigate();
  const pending = useList('loans', '/loans', { status: 'PENDING', pageSize: 100 });
  const approved = useList('loans', '/loans', { status: 'APPROVED', pageSize: 100 });
  return (
    <>
      <PageHeader title="Approvals & disbursement" subtitle="Applications must be approved by someone other than the person who captured them." />
      <div className="space-y-5">
        <Card title={`Awaiting approval (${pending.data?.meta.total ?? 0})`} bodyClassName="p-0">
          <LoanTable rows={pending.data?.data} onRowClick={(l) => nav(`/loans/${l.id}`)} />
        </Card>
        <Card title={`Approved — awaiting disbursement (${approved.data?.meta.total ?? 0})`} bodyClassName="p-0">
          <LoanTable rows={approved.data?.data} onRowClick={(l) => nav(`/loans/${l.id}`)} />
        </Card>
      </div>
    </>
  );
}
