import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, FileText, HandCoins, Printer, Search } from 'lucide-react';
import { PAYMENT_METHODS, companyWide, portfolioOnly } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, useOfficers, toOptions } from '../../lib/lookups.js';
import { date, humanize, money, moneyPlain, pct, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Stat, Table } from '../../components/ui.jsx';

export default function CollectionsPage() {
  const { user, can } = useAuth();
  const isOfficer = portfolioOnly(user);
  const branches = useBranches();
  const [f, setF] = useState({ date: todayIso(), officerId: '', branchId: '', q: '', show: 'pending' });
  const officers = useOfficers(f.branchId || undefined);
  const params = { date: f.date, officerId: f.officerId || undefined, branchId: f.branchId || undefined };
  const { data, isLoading, error } = useApi('collections', '/collections', params);
  const [collect, setCollect] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const isToday = f.date === todayIso();

  const q = f.q.trim().toLowerCase();
  const rows = (data?.rows ?? []).filter(
    (r) =>
      (f.show === 'all' || (f.show === 'pending' ? r.remaining > 0 : r.collected > 0)) &&
      (!q || [r.customer, r.phone, r.loanNo, r.location, r.business].some((v) => v?.toLowerCase().includes(q))),
  );
  const t = data?.totals;
  const exportParams = { ...params, date: f.date };

  return (
    <>
      <PageHeader
        title={isOfficer ? 'My collections' : 'Collections'}
        subtitle={`Instalments due ${isToday ? 'today' : `on ${date(f.date)}`} plus arrears brought forward — who to visit and how much to collect.`}
        actions={
          <>
            <Button variant="secondary" icon={Printer} onClick={() => api.file('/reports/collection-sheet', { ...exportParams, format: 'pdf' })}>Print sheet</Button>
            <Button variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/reports/collection-sheet', { ...exportParams, format: 'xlsx' }, { download: true })}>Excel</Button>
          </>
        }
      />
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Collection date"><Input type="date" max={todayIso()} value={f.date} onChange={set('date')} /></Field>
          {companyWide(user) && <Field label="Branch"><Select className="w-44" value={f.branchId} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
          {!isOfficer && <Field label="Loan officer"><Select className="w-48" value={f.officerId} onChange={set('officerId')} placeholder="All officers" options={toOptions(officers.data)} /></Field>}
          <Field label="Show">
            <Select className="w-44" value={f.show} onChange={set('show')} options={[{ value: 'pending', label: 'Still to collect' }, { value: 'collected', label: 'Collected' }, { value: 'all', label: 'Everyone' }]} />
          </Field>
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Customer, phone, loan no. or location" value={f.q} onChange={set('q')} />
          </div>
        </div>
      </Card>

      {error && <ErrorBox error={error} />}
      {isLoading || !data ? (
        <Loading />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Customers to see" value={t.customers} sub={`${t.paidInFull} paid in full`} />
            <Stat label="Due that day" value={money(t.dueToday)} />
            <Stat label="Arrears brought forward" value={money(t.arrears)} tone={t.arrears ? 'red' : undefined} />
            <Stat label="Collected" value={money(t.collected)} tone="green" sub={`${pct(t.collectionRate)} of amount due collected`} />
            <Stat label="Still to collect" value={money(t.remaining)} sub={`of ${money(t.toCollect)}`} />
          </div>

          {!isOfficer && data.officers.length > 1 && (
            <Card title="By loan officer" className="mb-4" bodyClassName="p-0">
              <Table
                dense
                rowKey="officer"
                rows={data.officers}
                columns={[
                  { key: 'officer', label: 'Officer', render: (o) => <button className="font-medium text-brand-700 hover:underline" onClick={() => setF((x) => ({ ...x, officerId: String(data.rows.find((r) => r.officer === o.officer)?.officerId ?? '') }))}>{o.officer}</button> },
                  { key: 'customers', label: 'Customers', align: 'right' },
                  { key: 'dueToday', label: 'Due', align: 'right', render: (o) => money(o.dueToday) },
                  { key: 'arrears', label: 'Arrears b/f', align: 'right', render: (o) => money(o.arrears) },
                  { key: 'toCollect', label: 'To collect', align: 'right', emphasis: true, render: (o) => <span className="font-medium">{money(o.toCollect)}</span> },
                  { key: 'collected', label: 'Collected', align: 'right', render: (o) => money(o.collected) },
                  { key: 'remaining', label: 'Still to collect', align: 'right', render: (o) => money(o.remaining) },
                  { key: 'rate', label: 'Rate', align: 'right', render: (o) => <RateBadge v={o.collectionRate} /> },
                ]}
              />
            </Card>
          )}

          <Card title={`Collection list (${rows.length})`} bodyClassName="p-0">
            <Table
              rowKey="loanId"
              rows={rows}
              columns={[
                {
                  key: 'customer',
                  label: 'Customer',
                  render: (r) => (
                    <div>
                      <Link to={`/customers/${r.customerId}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{r.customer}</Link>
                      <p className="text-xs text-slate-500">{r.business || r.customerNo}</p>
                    </div>
                  ),
                },
                { key: 'phone', label: 'Phone', render: (r) => <a href={`tel:${r.phone.split(' ')[0]}`} className="text-brand-700 hover:underline">{r.phone}</a> },
                { key: 'location', label: 'Location', className: 'max-w-48 truncate', render: (r) => r.location || '—' },
                { key: 'loan', label: 'Loan', render: (r) => <Link to={`/loans/${r.loanId}`} className="font-mono text-xs text-brand-600 hover:underline">{r.loanNo}</Link> },
                { key: 'freq', label: 'Repays', render: (r) => <span className="text-xs">{humanize(r.frequency)} · {r.product}</span> },
                !isOfficer && { key: 'officer', label: 'Officer', render: (r) => r.officer },
                { key: 'dueToday', label: 'Due', align: 'right', render: (r) => (r.dueToday ? money(r.dueToday) : '—') },
                { key: 'arrears', label: 'Arrears b/f', align: 'right', render: (r) => (r.arrears ? <span className="text-rose-600">{money(r.arrears)} <span className="text-xs">({r.daysPastDue}d)</span></span> : '—') },
                { key: 'toCollect', label: 'To collect', align: 'right', emphasis: true, render: (r) => <span className="font-semibold">{money(r.toCollect)}</span> },
                { key: 'collected', label: 'Collected', align: 'right', render: (r) => (r.collected ? <span className="text-emerald-700">{money(r.collected)}</span> : '—') },
                {
                  key: 'status',
                  label: '',
                  render: (r) =>
                    r.toCollect === 0 ? <Badge tone="blue">Paid ahead</Badge> : r.remaining === 0 ? <Badge tone="green">Paid</Badge> : r.collected > 0 ? <Badge tone="amber">Part paid</Badge> : null,
                },
                {
                  key: 'a',
                  label: '',
                  align: 'right',
                  render: (r) => (
                    <span className="inline-flex items-center justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={FileText} onClick={() => api.file(`/loans/${r.loanId}/statement`, undefined, { title: `Loan statement ${r.loanNo}` })} title={`Loan statement ${r.loanNo}: every payment and the balance`} aria-label={`Loan statement ${r.loanNo}`} />
                      {isToday && r.remaining > 0 && can('repayments.post') && <Button size="sm" icon={HandCoins} onClick={() => setCollect(r)}>Collect</Button>}
                    </span>
                  ),
                },
              ].filter(Boolean)}
              empty={<p className="py-10 text-center text-sm text-slate-500">{f.show === 'pending' ? 'Nothing left to collect. ' : ''}No customers match.</p>}
            />
          </Card>
        </>
      )}
      <CollectModal row={collect} onClose={() => setCollect(null)} />
    </>
  );
}

function RateBadge({ v }) {
  return <Badge tone={v >= 90 ? 'green' : v >= 60 ? 'amber' : 'red'}>{pct(v)}</Badge>;
}

export function CollectModal({ row, onClose }) {
  const [f, setF] = useState(null);
  const v = f ?? (row && { amount: moneyPlain(row.remaining), method: 'CASH', reference: '' });
  const act = useAction(() => api.post(`/loans/${row.loanId}/repayments`, { ...v, paymentDate: todayIso() }), {
    success: (r) => `${row.customer}: ${money(r.amount)} received. Receipt ${r.receiptNo} — kept under Receipts`,
    invalidate: ['collections', 'dashboard', 'loan', 'loans', 'repayments', 'receipts'],
    onSuccess: () => {
      setF(null);
      onClose();
    },
  });
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value });
  return (
    <Modal
      open={!!row}
      onClose={() => { setF(null); onClose(); }}
      title={row ? `Collect from ${row.customer}` : ''}
      footer={<><Button variant="secondary" onClick={() => { setF(null); onClose(); }}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Post payment</Button></>}
    >
      {row && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            {row.loanNo} · due today {money(row.dueToday)}{row.arrears ? `, arrears ${money(row.arrears)}` : ''}. Still to collect <strong>{money(row.remaining)}</strong>.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount (GH₵) *"><Input inputMode="decimal" value={v.amount} onChange={set('amount')} autoFocus /></Field>
            <Field label="Method"><Select value={v.method} onChange={set('method')} options={PAYMENT_METHODS.map((m) => ({ value: m, label: humanize(m) }))} /></Field>
            <Field label="Reference" className="sm:col-span-2"><Input value={v.reference} onChange={set('reference')} placeholder="MoMo transaction ID, etc." /></Field>
          </div>
        </div>
      )}
    </Modal>
  );
}
