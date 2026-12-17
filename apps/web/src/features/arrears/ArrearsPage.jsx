import { companyWide, portfolioOnly } from '@mc/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, FileText, HandCoins, Search } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';
import { useBranches, useOfficers, useProducts, toOptions } from '../../lib/lookups.js';
import { date, money } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Stat, Table, Tabs, cx } from '../../components/ui.jsx';
import { CollectModal } from '../collections/CollectionsPage.jsx';

const BUCKET_TONE = { PAR_1_30: 'amber', PAR_31_60: 'amber', PAR_61_90: 'red', PAR_90_PLUS: 'red', PAR_91_180: 'red', PAR_180_PLUS: 'red' };

export default function ArrearsPage() {
  const { user, can } = useAuth();
  const isOfficer = portfolioOnly(user);
  const branches = useBranches();
  const products = useProducts('');
  const [f, setF] = useState({ bucket: '', branchId: '', officerId: '', productId: '', q: '' });
  const officers = useOfficers(f.branchId || undefined);
  const params = { branchId: f.branchId || undefined, officerId: f.officerId || undefined, productId: f.productId || undefined };
  // Buckets come back with every list, so tab counts stay visible whichever tab is open.
  const { data, isLoading, error } = useApi('arrears', '/arrears', params);
  const [collect, setCollect] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));

  const q = f.q.trim().toLowerCase();
  const rows = (data?.rows ?? []).filter(
    (r) => (!f.bucket || r.bucket === f.bucket) && (!q || [r.customer, r.phone, r.loanNo, r.guarantor, r.location].some((v) => v?.toLowerCase().includes(q))),
  );
  const t = data?.totals;
  const exportParams = { ...params, bucket: f.bucket || undefined };

  return (
    <>
      <PageHeader
        title={isOfficer ? 'My arrears' : 'Arrears'}
        subtitle="Loans with instalments past due and unpaid, oldest first. Figures are live from the repayment schedule."
        actions={
          <>
            <Button variant="secondary" icon={FileText} onClick={() => api.file('/reports/arrears', { ...exportParams, format: 'pdf' })}>PDF</Button>
            <Button variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/reports/arrears', { ...exportParams, format: 'xlsx' }, { download: true })}>Excel</Button>
          </>
        }
      />
      {error && <ErrorBox error={error} />}
      {isLoading || !data ? (
        <Loading />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Loans in arrears" value={t.loans} sub={`${t.customers} customer${t.customers === 1 ? '' : 's'}`} />
            <Stat label="Total arrears" value={money(t.arrears)} tone={t.arrears ? 'red' : undefined} sub={`Penalty ${money(t.arrearsPenalty)}`} />
            <Stat label="Principal in arrears" value={money(t.arrearsPrincipal)} sub={`Interest ${money(t.arrearsInterest)} · charges ${money(t.arrearsCharges)}`} />
            <Stat label="Balance on these loans" value={money(t.outstanding)} />
          </div>

          <Tabs
            value={f.bucket}
            onChange={set('bucket')}
            tabs={[{ value: '', label: 'All', count: t.loans }, ...data.buckets.map((b) => ({ value: b.key, label: b.label, count: b.loans }))]}
          />

          <Card bodyClassName="p-0">
            <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
              <div className="relative min-w-56 flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
                <Input className="pl-9" placeholder="Customer, phone, loan no., guarantor or location" value={f.q} onChange={set('q')} />
              </div>
              {companyWide(user) && <Field label="Branch"><Select className="w-44" value={f.branchId} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
              {!isOfficer && <Field label="Loan officer"><Select className="w-44" value={f.officerId} onChange={set('officerId')} placeholder="All officers" options={toOptions(officers.data)} /></Field>}
              <Field label="Product"><Select className="w-36" value={f.productId} onChange={set('productId')} placeholder="All products" options={toOptions(products.data, (p) => p.code)} /></Field>
            </div>
            <Table
              rowKey="loanId"
              rows={rows}
              columns={[
                {
                  key: 'customer',
                  label: 'Customer',
                  render: (r) => (
                    <div>
                      <Link to={`/customers/${r.customerId}`} className="font-medium hover:text-brand-700 hover:underline">{r.customer}</Link>
                      <a href={`tel:${r.phone.split(' ')[0]}`} className="block text-xs text-brand-700 hover:underline">{r.phone}</a>
                    </div>
                  ),
                },
                { key: 'loan', label: 'Loan', render: (r) => <div><Link to={`/loans/${r.loanId}`} className="font-mono text-xs text-brand-600 hover:underline">{r.loanNo}</Link><p className="text-xs text-slate-500">{r.product}</p></div> },
                !isOfficer && { key: 'officer', label: 'Officer', render: (r) => r.officer },
                { key: 'missed', label: 'Missed', align: 'right', render: (r) => r.missed },
                { key: 'oldestDue', label: 'Oldest due', render: (r) => date(r.oldestDue) },
                {
                  key: 'dpd',
                  label: 'Days late',
                  render: (r) => (
                    <span className="flex items-center gap-1.5">
                      <Badge tone={BUCKET_TONE[r.bucket]}>{r.daysPastDue}</Badge>
                      {r.isDefaulted && <Badge tone="red">Defaulter</Badge>}
                    </span>
                  ),
                },
                {
                  key: 'arrears',
                  label: 'Arrears',
                  align: 'right',
                  emphasis: true,
                  render: (r) => (
                    <div title={`Principal ${money(r.arrearsPrincipal)} · Interest ${money(r.arrearsInterest)} · Charges ${money(r.arrearsCharges)} · Penalty ${money(r.arrearsPenalty)}`}>
                      <span className="font-semibold text-rose-600">{money(r.arrears)}</span>
                      <p className={cx('text-xs text-slate-500', !r.arrearsPenalty && 'invisible')}>incl. penalty {money(r.arrearsPenalty)}</p>
                    </div>
                  ),
                },
                { key: 'outstanding', label: 'Loan balance', align: 'right', render: (r) => money(r.outstanding) },
                { key: 'last', label: 'Last paid', render: (r) => (r.lastPaidDate ? <div>{date(r.lastPaidDate)}<p className="text-xs text-slate-500">{money(r.lastPaidAmount)}</p></div> : <span className="text-xs text-rose-600">Never paid</span>) },
                { key: 'guarantor', label: 'Guarantor', className: 'max-w-44 truncate text-xs', render: (r) => r.guarantor || '—' },
                {
                  key: 'a',
                  label: '',
                  align: 'right',
                  render: (r) => (
                    <span className="inline-flex items-center justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={FileText} onClick={() => api.file(`/loans/${r.loanId}/statement`, undefined, { title: `Loan statement ${r.loanNo}` })} title={`Loan statement ${r.loanNo}: every payment and the balance`} aria-label={`Loan statement ${r.loanNo}`} />
                      {can('repayments.post') && <Button size="sm" icon={HandCoins} onClick={() => setCollect({ ...r, dueToday: 0, remaining: r.arrears })}>Collect</Button>}
                    </span>
                  ),
                },
              ].filter(Boolean)}
              empty={<p className="py-10 text-center text-sm text-slate-500">No loans in arrears{f.bucket || q ? ' match these filters' : ''}.</p>}
            />
          </Card>
        </>
      )}
      <CollectModal row={collect} onClose={() => setCollect(null)} />
    </>
  );
}
