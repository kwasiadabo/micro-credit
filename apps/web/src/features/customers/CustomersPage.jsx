import { companyWide } from '@mc/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileSpreadsheet, Plus, Printer, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, toOptions } from '../../lib/lookups.js';
import CustomerAvatar from './CustomerAvatar.jsx';
import BulkKycButton from './BulkKycButton.jsx';
import { date, fullName } from '../../lib/format.js';
import { Button, Card, Input, PageHeader, Pagination, Select, StatusBadge, Table, pageStart } from '../../components/ui.jsx';

export default function CustomersPage() {
  const nav = useNavigate();
  const { can, user } = useAuth();
  const [params, setParams] = useState({ page: 1, q: '', branchId: '', kycStatus: '' });
  const { data, isFetching } = useList('customers', '/customers', params);
  const branches = useBranches();
  const set = (k) => (e) => setParams((p) => ({ ...p, [k]: e.target.value, page: 1 }));
  // Download the customer list report with the same branch / KYC choice as the screen.
  const download = (format) => ({ format, ...(params.branchId && { branchId: params.branchId }), ...(params.kycStatus && { kycStatus: params.kycStatus }) });

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Registered borrowers and their KYC status"
        actions={
          <>
            {can('reports.view') && (
              <>
                <Button variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/reports/customers', download('xlsx'))} title="The customer list report, with the branch and KYC filters chosen below">Excel</Button>
                <Button variant="secondary" icon={Printer} onClick={() => api.file('/reports/customers', download('pdf'))}>PDF</Button>
              </>
            )}
            <BulkKycButton />
            {can('customers.manage') && <Button icon={Plus} onClick={() => nav('/customers/new')}>New customer</Button>}
          </>
        }
      />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input placeholder="Search name, phone, customer no. or ID number" value={params.q} onChange={set('q')} className="pl-9" />
          </div>
          {companyWide(user) && (
            <Select value={params.branchId} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} className="w-44" />
          )}
          <Select value={params.kycStatus} onChange={set('kycStatus')} placeholder="Any KYC status" className="w-40" options={['PENDING', 'VERIFIED', 'REJECTED'].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }))} />
        </div>
        <Table
          onRowClick={(r) => nav(`/customers/${r.id}`)}
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          columns={[
            { key: 'customerNo', label: 'No.', render: (r) => <span className="font-mono text-xs">{r.customerNo}</span> },
            { key: 'name', label: 'Name', primary: true, render: (r) => <span className="flex items-center gap-2.5"><CustomerAvatar customer={r} size="size-8" /><span className="font-medium">{fullName(r)}</span></span> },
            { key: 'phone', label: 'Phone' },
            { key: 'businessName', label: 'Business', render: (r) => r.businessName || r.occupation || '—' },
            { key: 'branch', label: 'Branch', render: (r) => r.branch?.name },
            { key: 'officer', label: 'Officer', render: (r) => r.officer?.name ?? '—' },
            { key: 'kyc', label: 'KYC', render: (r) => <StatusBadge status={r.kycStatus} /> },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'createdAt', label: 'Registered', hideOnMobile: true, render: (r) => date(r.createdAt) },
          ]}
          empty={
            <div className="py-12 text-center text-sm text-slate-500">
              {isFetching ? 'Loading…' : 'No customers found.'} {can('customers.manage') && !isFetching && <Link className="text-brand-600 hover:underline" to="/customers/new">Register one</Link>}
            </div>
          }
        />
        <Pagination meta={data?.meta} onPage={(page) => setParams((p) => ({ ...p, page }))} />
      </Card>
    </>
  );
}
