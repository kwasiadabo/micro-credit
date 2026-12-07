import { companyWide, portfolioOnly } from '@mc/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileSpreadsheet, Plus, Printer, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, useOfficers, toOptions } from '../../lib/lookups.js';
import AssignOfficerBar from './AssignOfficer.jsx';
import CustomerAvatar from './CustomerAvatar.jsx';
import BulkKycButton from './BulkKycButton.jsx';
import { date, fullName } from '../../lib/format.js';
import { Button, Card, Input, PageHeader, Pagination, Select, StatusBadge, Table, pageStart } from '../../components/ui.jsx';

export default function CustomersPage() {
  const nav = useNavigate();
  const { can, user } = useAuth();
  const [params, setParams] = useState({ page: 1, q: '', branchId: '', kycStatus: '', officerId: '' });
  const { data, isFetching } = useList('customers', '/customers', params);
  const branches = useBranches();
  // Managers and administrators tick customers (across pages) to give them one loan officer.
  const canAssign = can('customers.manage') && !portfolioOnly(user);
  const officers = useOfficers(companyWide(user) ? params.branchId || undefined : undefined);
  const [picked, setPicked] = useState(new Map());
  const pick = (r, on) => setPicked((m) => { const n = new Map(m); if (on) n.set(r.id, { name: fullName(r), branchId: r.branchId, branch: r.branch?.name }); else n.delete(r.id); return n; });
  const pageRows = data?.data ?? [];
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => picked.has(r.id));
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
          {!portfolioOnly(user) && (
            <Select value={params.officerId} onChange={set('officerId')} placeholder="Any officer" className="w-44" aria-label="Loan officer" options={[{ value: 'none', label: 'No officer (unassigned)' }, ...toOptions(officers.data)]} />
          )}
          <Select value={params.kycStatus} onChange={set('kycStatus')} placeholder="Any KYC status" className="w-40" options={['PENDING', 'VERIFIED', 'REJECTED'].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }))} />
        </div>
        {canAssign && <AssignOfficerBar picked={picked} onClear={() => setPicked(new Map())} onDone={() => setPicked(new Map())} />}
        <Table
          onRowClick={(r) => nav(`/customers/${r.id}`)}
          rows={data?.data}
          startIndex={pageStart(data?.meta)}
          columns={[
            ...(canAssign ? [{
              key: 'sel',
              label: <input type="checkbox" className="size-4 accent-brand-700" aria-label="Select every customer on this page" checked={allOnPage} onChange={(e) => pageRows.forEach((r) => pick(r, e.target.checked))} />,
              render: (r) => <input type="checkbox" className="size-4 accent-brand-700" aria-label={`Select ${fullName(r)}`} checked={picked.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => pick(r, e.target.checked)} />,
            }] : []),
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
