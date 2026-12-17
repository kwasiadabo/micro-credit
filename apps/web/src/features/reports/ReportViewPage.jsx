import { companyWide, portfolioOnly } from '@mc/shared';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileSpreadsheet, FileText, Search, Table2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBankAccounts, useBranches, useOfficers, useProducts, toOptions } from '../../lib/lookups.js';
import { date, dateDay, fullName, money, pct, todayIso } from '../../lib/format.js';
import PdfPanel from '../../components/PdfPanel.jsx';
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Spinner, Table } from '../../components/ui.jsx';

const fmt = (v, type) => {
  if (v == null || v === '') return '';
  if (type === 'money') return money(v);
  if (type === 'pct') return pct(v);
  if (type === 'date') return /^\d{4}-\d{2}-\d{2}/.test(v) ? date(v) : v;
  if (type === 'day') return /^\d{4}-\d{2}-\d{2}/.test(v) ? dateDay(v) : v;
  return String(v);
};

function LoanPicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const { data } = useQuery({ queryKey: ['loan-search', q], queryFn: () => api.list('/loans', { q, pageSize: 8 }), enabled: q.length >= 2 });
  const selected = useApi('loan', `/loans/${value}`, undefined, { enabled: !!value });
  if (value && selected.data) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm">
        <span className="font-mono text-xs">{selected.data.loanNo}</span> {fullName(selected.data.customer)}
        <button className="ml-auto text-xs text-brand-600" onClick={() => onChange('')}>Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
      <Input className="pl-9" placeholder="Search loan no. or customer" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.length >= 2 && data && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          {data.data.map((l) => (
            <li key={l.id}>
              <button className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => onChange(String(l.id))}>
                <span className="font-mono text-xs">{l.loanNo}</span> {fullName(l.customer)} <span className="text-xs text-slate-400">{l.status.toLowerCase()}</span>
              </button>
            </li>
          ))}
          {data.data.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No loans found</li>}
        </ul>
      )}
    </div>
  );
}

function CustomerPicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const { data } = useQuery({ queryKey: ['customer-search', q], queryFn: () => api.list('/customers', { q, pageSize: 8 }), enabled: q.length >= 2 });
  const selected = useApi('customer', `/customers/${value}`, undefined, { enabled: !!value });
  if (value && selected.data) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm">
        <span className="font-mono text-xs">{selected.data.customerNo}</span> {fullName(selected.data)}
        <button className="ml-auto text-xs text-brand-600" onClick={() => onChange('')}>Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
      <Input className="pl-9" placeholder="Search name, phone or customer no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Customer" />
      {q.length >= 2 && data && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          {data.data.map((c) => (
            <li key={c.id}>
              <button className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => onChange(String(c.id))}>
                <span className="font-mono text-xs">{c.customerNo}</span> {fullName(c)} <span className="text-xs text-slate-400">{c.phone}</span>
              </button>
            </li>
          ))}
          {data.data.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No customers found</li>}
        </ul>
      )}
    </div>
  );
}

function InvestorPicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const { data } = useQuery({ queryKey: ['investor-search', q], queryFn: () => api.list('/investments/investors', { q, pageSize: 8 }), enabled: q.length >= 2 });
  const selected = useApi('investor', `/investments/investors/${value}`, undefined, { enabled: !!value });
  if (value && selected.data) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm">
        <span className="font-mono text-xs">{selected.data.investorNo}</span> {selected.data.name}
        <button className="ml-auto text-xs text-brand-600" onClick={() => onChange('')}>Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
      <Input className="pl-9" placeholder="Search investor name, phone or no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Investor" />
      {q.length >= 2 && data && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          {data.data.map((c) => (
            <li key={c.id}><button className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => onChange(String(c.id))}><span className="font-mono text-xs">{c.investorNo}</span> {c.name} <span className="text-xs text-slate-400">{c.phone}</span></button></li>
          ))}
          {data.data.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No investors found</li>}
        </ul>
      )}
    </div>
  );
}

export default function ReportViewPage() {
  const { key } = useParams();
  const [sp, setSp] = useSearchParams();
  const { user } = useAuth();
  const list = useApi('reports', '/reports');
  const meta = list.data?.find((r) => r.key === key);
  const branches = useBranches();
  const officers = useOfficers();
  const products = useProducts('');
  const bankAccounts = useBankAccounts('');
  const [filters, setFilters] = useState(() => Object.fromEntries(sp.entries()));
  const [applied, setApplied] = useState(filters);
  useEffect(() => setSp(applied, { replace: true }), [applied, setSp]);
  // The search box filters as you type (a moment after the last key), without Run report.
  const typed = filters.q ?? '';
  useEffect(() => {
    if (typed === (applied.q ?? '')) return undefined;
    const t = setTimeout(() => setApplied((a) => {
      const n = { ...a };
      if (typed.trim()) n.q = typed.trim(); else delete n.q;
      return n;
    }), 350);
    return () => clearTimeout(t);
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps

  const needsLoan = meta?.filters.includes('loanId');
  const needsCustomer = meta?.filters.includes('customerId');
  const needsAccount = meta?.filters.includes('glAccountId');
  const needsRun = meta?.filters.includes('payrollRunId');
  const needsInvestor = meta?.filters.includes('investorId');
  const investmentProducts = useApi('investment-products', '/investments/products', undefined, { enabled: !!meta?.filters.includes('investmentProductId'), staleTime: 60_000 });
  const payrollRuns = useApi('payroll', '/finance/payroll', undefined, { enabled: !!needsRun });
  const glAccounts = useApi('gl-accounts', '/accounting/accounts', undefined, { enabled: !!needsAccount, staleTime: 60_000 });
  const expenseOptions = useApi('expense-options', '/expenses/options', undefined, { enabled: !!meta?.filters.includes('expenseCategoryId'), staleTime: 60_000 });
  const report = useQuery({
    queryKey: ['report', key, applied],
    queryFn: () => api.get(`/reports/${key}`, applied),
    enabled: !!meta && (!needsLoan || !!applied.loanId) && (!needsCustomer || !!applied.customerId) && (!needsAccount || !!applied.glAccountId) && (!needsRun || !!applied.payrollRunId) && (!needsInvestor || !!applied.investorId),
    retry: false,
  });
  // The PDF shows in the page, in place of the table, and follows the filters: run the report again and it updates.
  const [showPdf, setShowPdf] = useState(false);
  useEffect(() => setShowPdf(false), [key]);
  const pdf = useQuery({
    queryKey: ['report-pdf', key, applied],
    queryFn: () => api.fileBlob(`/reports/${key}`, { ...applied, format: 'pdf' }),
    enabled: showPdf && !!report.data,
    placeholderData: (previous) => previous, // keep showing the last one while the new one is made
    retry: false,
    gcTime: 0,
  });

  if (!meta) return list.isLoading ? <Loading /> : <ErrorBox error={{ message: 'Report not found' }} />;
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const has = (f) => meta.filters.includes(f);
  const isAdmin = companyWide(user);
  const financial = !!meta.category && !['Lending', 'Savings', 'Investments', 'Expenses'].includes(meta.category);
  const r = report.data;

  const run = () => setApplied(Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v != null)));

  return (
    <>
      <PageHeader
        back={<Link to={financial ? '/accounting/reports' : '/reports'} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> {financial ? 'Financial reports' : 'Reports'}</Link>}
        title={r?.title ?? meta.title}
        subtitle={meta.description}
        actions={
          <>
            <Button variant="secondary" icon={showPdf ? Table2 : FileText} disabled={!r} onClick={() => setShowPdf((v) => !v)}>{showPdf ? 'Table' : 'PDF'}</Button>
            <Button variant="secondary" icon={FileSpreadsheet} disabled={!r} onClick={() => api.file(`/reports/${key}`, { ...applied, format: 'xlsx' }, { download: true })}>Excel</Button>
          </>
        }
      />
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          {has('customerId') && <Field label="Customer" className="w-80"><CustomerPicker value={filters.customerId} onChange={(v) => { set('customerId')(v); setApplied((a) => ({ ...a, customerId: v })); }} /></Field>}
          {has('investorId') && <Field label="Investor" className="w-80"><InvestorPicker value={filters.investorId} onChange={(v) => { set('investorId')(v); setApplied((a) => ({ ...a, investorId: v })); }} /></Field>}
          {has('investmentProductId') && <Field label="Product"><Select className="w-44" value={filters.investmentProductId ?? ''} onChange={set('investmentProductId')} placeholder="All products" options={toOptions(investmentProducts.data, (p) => p.name)} /></Field>}
          {has('accountType') && <Field label="Account type"><Select className="w-36" value={filters.accountType ?? ''} onChange={set('accountType')} placeholder="Savings & susu" options={[{ value: 'SAVINGS', label: 'Savings' }, { value: 'SUSU', label: 'Susu' }]} /></Field>}
          {has('investmentStatus') && <Field label="Status"><Select className="w-40" value={filters.investmentStatus ?? ''} onChange={set('investmentStatus')} placeholder="Any status" options={[{ value: 'ACTIVE', label: 'Running' }, { value: 'PENDING', label: 'Awaiting approval' }, { value: 'PAYOUT_DUE', label: 'Awaiting payout' }, { value: 'CLOSED', label: 'Closed' }, { value: 'REJECTED', label: 'Rejected' }]} /></Field>}
          {has('loanId') && <Field label="Loan" className="w-80"><LoanPicker value={filters.loanId} onChange={(v) => { set('loanId')(v); setApplied((a) => ({ ...a, loanId: v })); }} /></Field>}
          {has('payrollRunId') && (
            <Field label="Payroll month" className="w-56">
              <Select value={filters.payrollRunId ?? ''} onChange={(e) => { set('payrollRunId')(e); setApplied((a) => ({ ...a, payrollRunId: e.target.value })); }} placeholder="Choose a month" options={(payrollRuns.data ?? []).filter((r) => r.status !== 'DRAFT').map((r) => ({ value: r.id, label: r.period }))} />
            </Field>
          )}
          {has('glAccountId') && (
            <Field label="Ledger account" className="w-80">
              <Select value={filters.glAccountId ?? ''} onChange={(e) => { set('glAccountId')(e); setApplied((a) => ({ ...a, glAccountId: e.target.value })); }} placeholder="Choose an account" options={(glAccounts.data ?? []).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} />
            </Field>
          )}
          {has('date') && <Field label={meta.category && meta.category !== 'Lending' ? 'As at' : 'Collection date'}><Input type="date" max={todayIso()} value={filters.date ?? todayIso()} onChange={set('date')} /></Field>}
          {has('from') && <Field label="From"><Input type="date" value={filters.from ?? ''} onChange={set('from')} /></Field>}
          {has('to') && <Field label="To"><Input type="date" value={filters.to ?? ''} onChange={set('to')} /></Field>}
          {has('days') && <Field label="Next (days)"><Input type="number" min={1} max={365} className="w-24" value={filters.days ?? '7'} onChange={set('days')} /></Field>}
          {has('chequeStatus') && (
            <Field label="Cheque status">
              <Select className="w-36" value={filters.chequeStatus ?? ''} onChange={set('chequeStatus')} placeholder="Any status" options={[{ value: 'ISSUED', label: 'Issued' }, { value: 'CLEARED', label: 'Cleared' }, { value: 'CANCELLED', label: 'Cancelled' }]} />
            </Field>
          )}
          {has('bankAccountId') && (
            <Field label="Bank account">
              <Select className="w-56" value={filters.bankAccountId ?? ''} onChange={set('bankAccountId')} placeholder="All bank accounts" options={toOptions(bankAccounts.data, (b) => `${b.bankName} — ${b.accountNumber}`)} />
            </Field>
          )}
          {has('expenseCategoryId') && <Field label="Category"><Select className="w-48" value={filters.expenseCategoryId ?? ''} onChange={set('expenseCategoryId')} placeholder="All categories" options={(expenseOptions.data?.allCategories ?? []).map((c) => ({ value: c.id, label: c.offered ? c.name : `${c.name} (hidden)` }))} /></Field>}
          {has('branchId') && isAdmin && <Field label="Branch"><Select className="w-44" value={filters.branchId ?? ''} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
          {has('officerId') && !portfolioOnly(user) && <Field label="Loan officer"><Select className="w-44" value={filters.officerId ?? ''} onChange={set('officerId')} placeholder="All officers" options={toOptions(officers.data)} /></Field>}
          {has('productId') && <Field label="Product"><Select className="w-44" value={filters.productId ?? ''} onChange={set('productId')} placeholder="All products" options={toOptions(products.data, (p) => p.code)} /></Field>}
          {has('customerStatus') && (
            <Field label="Customer status">
              <Select className="w-36" value={filters.customerStatus ?? ''} onChange={set('customerStatus')} placeholder="Any" options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }, { value: 'BLACKLISTED', label: 'Blacklisted' }]} />
            </Field>
          )}
          {has('kycStatus') && (
            <Field label="KYC">
              <Select className="w-36" value={filters.kycStatus ?? ''} onChange={set('kycStatus')} placeholder="Any" options={[{ value: 'PENDING', label: 'Pending' }, { value: 'VERIFIED', label: 'Verified' }, { value: 'REJECTED', label: 'Rejected' }]} />
            </Field>
          )}
          {has('collateralState') && (
            <Field label="Collateral">
              <Select className="w-44" value={filters.collateralState ?? ''} onChange={set('collateralState')} placeholder="Any" options={[{ value: 'HELD', label: 'Held in savings' }, { value: 'AWAITING', label: 'Not paid yet' }, { value: 'APPLIED', label: 'Applied to the loan' }, { value: 'RELEASED', label: 'Released' }]} />
            </Field>
          )}
          {has('q') && <Field label="Search"><Input className="w-56" value={filters.q ?? ''} onChange={set('q')} onKeyDown={(e) => { if (e.key === 'Enter') run(); }} placeholder={meta.category === 'Expenses' ? 'Details, paid to, ref., voucher' : 'Name, customer no., phone, loan no.'} /></Field>}
          {has('bucket') && (
            <Field label="Days late">
              <Select className="w-36" value={filters.bucket ?? ''} onChange={set('bucket')} placeholder="Any" options={[{ value: 'PAR_1_30', label: '1–30 days' }, { value: 'PAR_31_60', label: '31–60 days' }, { value: 'PAR_61_90', label: '61–90 days' }, { value: 'PAR_90_PLUS', label: 'Over 90 days' }, { value: 'PAR_91_180', label: '91–180 days' }, { value: 'PAR_180_PLUS', label: 'Over 180 days' }]} />
            </Field>
          )}
          {has('minDpd') && <Field label="Min days late"><Input type="number" min={0} className="w-24" value={filters.minDpd ?? ''} onChange={set('minDpd')} placeholder="auto" /></Field>}
          {has('maxDpd') && <Field label="Max days late"><Input type="number" min={0} className="w-24" value={filters.maxDpd ?? ''} onChange={set('maxDpd')} /></Field>}
          {has('groupBy') && (
            <Field label="Group by">
              <Select className="w-36" value={filters.groupBy ?? meta.defaultGroupBy} onChange={set('groupBy')} options={[{ value: 'branch', label: 'Branch' }, { value: 'product', label: 'Product' }, { value: 'officer', label: 'Loan officer' }]} />
            </Field>
          )}
          {!needsLoan && <Button onClick={run}>Run report</Button>}
          {report.isFetching && <Spinner />}
        </div>
        {has('minDpd') && <p className="mt-2 text-xs text-slate-400">Leave DPD blank to list loans past each product&apos;s default threshold.</p>}
      </Card>

      {report.error && <ErrorBox error={report.error} />}
      {needsCustomer && !applied.customerId && <Card><p className="text-sm text-slate-500">Choose a customer to view their statement. Leave the dates blank for every entry, or set From and To for a period.</p></Card>}
      {needsInvestor && !applied.investorId && <Card><p className="text-sm text-slate-500">Choose an investor to view their statement.</p></Card>}
      {needsLoan && !applied.loanId && <Card><p className="text-sm text-slate-500">Choose a loan to view this report.</p></Card>}
      {needsAccount && !applied.glAccountId && <Card><p className="text-sm text-slate-500">Choose a ledger account to view its statement.</p></Card>}
      {r && showPdf && <PdfPanel doc={pdf.data && { ...pdf.data, title: r.title }} loading={pdf.isFetching} error={pdf.error} onClose={() => setShowPdf(false)} />}
      {r && !showPdf && (
        <>
          {r.summary?.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {r.summary.map((s) => (
                <div key={s.label} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
                  <span className="text-slate-500">{s.label}:</span> <span className="font-semibold tabular-nums">{fmt(s.value, s.type)}</span>
                </div>
              ))}
            </div>
          )}
          <Card bodyClassName="p-0">
            <Table
              dense
              numbered={false}
              mobile="scroll"
              rows={r.rows.map((row, i) => ({ ...row, __i: i }))}
              rowKey="__i"
              columns={r.columns.map((c) => ({
                key: c.key,
                label: c.label,
                align: ['money', 'int', 'pct'].includes(c.type) ? 'right' : undefined,
                render: (row) => (row._bold ? <span className="font-semibold text-slate-900">{fmt(row[c.key], c.type)}</span> : fmt(row[c.key], c.type)),
              }))}
              empty={<p className="py-10 text-center text-sm text-slate-500">No records match the selected filters.</p>}
              footer={
                r.totals && r.rows.length > 0 && (
                  <tr>
                    {r.columns.map((c) => (
                      <td key={c.key} className={`td ${['money', 'int', 'pct'].includes(c.type) ? 'num' : ''}`}>{fmt(r.totals[c.key], c.type)}</td>
                    ))}
                  </tr>
                )
              }
            />
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">{r.rows.length} row(s)</p>
          </Card>
        </>
      )}
    </>
  );
}
