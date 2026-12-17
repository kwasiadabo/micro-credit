import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileSpreadsheet, Printer, Trash2, Upload } from 'lucide-react';
import { CASE_KIND_LABELS, ROLE_LABELS, RECOMMENDED_TWO_FACTOR_ROLES } from '@mc/shared';
import { useRoles } from '../../lib/lookups.js';
import { CASH_STATE } from './CustomerRisk.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime, fullName, humanize, money, moneyPlain, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, Tabs, Textarea } from '../../components/ui.jsx';

const monthAgo = () => { const d = new Date(); d.setUTCDate(1); return d.toISOString().slice(0, 10); };
const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

function ReviewQueue() {
  const { can } = useAuth();
  const { data, isLoading } = useApi('review-queue', '/compliance/review-queue');
  const [open, setOpen] = useState(null);
  const [notes, setNotes] = useState('');
  const decide = useAction((decision) => api.post(`/compliance/customers/${open.id}/review-match`, { decision, notes }), { success: 'Decision recorded', invalidate: ['review-queue'], onSuccess: () => { setOpen(null); setNotes(''); } });
  if (isLoading) return <Loading />;
  return (
    <Card bodyClassName="p-0">
      <Table
        rows={data}
        columns={[
          { key: 'name', label: 'Customer', primary: true, render: (c) => <Link to={`/customers/${c.id}`} className="font-medium text-brand-700">{fullName(c)}<span className="block text-xs font-normal text-slate-500">{c.customerNo} · born {date(c.dateOfBirth)} · {c.idNumber ?? 'no ID'}</span></Link> },
          { key: 'matches', label: 'Similar listed names', render: (c) => (c.amlMatches ?? []).filter((m) => !m.dismissed).map((m) => <span key={m.entryId} className="block text-xs"><Badge tone={m.kind === 'SANCTION' ? 'red' : 'violet'}>{m.listName}</Badge> {m.name}{m.dateOfBirth ? `, born ${m.dateOfBirth}` : ''}{m.country ? `, ${m.country}` : ''} · {Math.round(m.score * 100)}%</span>) },
          { key: 'at', label: 'Found', render: (c) => <span className="text-xs">{dateTime(c.amlCheckedAt)}</span> },
          { key: 'a', label: '', align: 'right', render: (c) => can('compliance.manage') && <Button size="sm" onClick={() => setOpen(c)}>Review</Button> },
        ]}
        empty={<p className="py-10 text-center text-sm text-slate-500">No possible matches waiting.</p>}
      />
      <Modal open={!!open} onClose={() => setOpen(null)} title={`Review — ${open ? fullName(open) : ''}`} footer={<><Button variant="secondary" onClick={() => decide.mutate('FALSE_POSITIVE')} loading={decide.isPending} disabled={notes.trim().length < 5}>Not the same person</Button><Button variant="danger" onClick={() => decide.mutate('CONFIRMED')} loading={decide.isPending} disabled={notes.trim().length < 5}>Confirmed match</Button></>}>
        <p className="mb-3 text-sm text-slate-600">Compare the date of birth, nationality, ID and address with the listing. <b>Confirmed</b> on a sanctions list blacklists the customer (report it to the FIC); on a PEP list it marks them as a PEP with high risk (enhanced due diligence, senior approval for loans).</p>
        <Field label="Reasons *"><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Different date of birth and Ghana Card number" /></Field>
      </Modal>
    </Card>
  );
}

const DUE_REASON = {
  ID_EXPIRED: { tone: 'red', label: 'ID expired' },
  ID_EXPIRING: { tone: 'amber', label: 'ID expiring' },
  REVIEW_OVERDUE: { tone: 'red', label: 'Review overdue' },
  REVIEW_DUE: { tone: 'amber', label: 'Review due' },
  NO_REVIEW_DATE: { tone: 'slate', label: 'No review date' },
};

/** Ongoing due diligence: IDs expired or expiring, KYC reviews overdue or due soon, verified customers never reviewed. */
function KycDue() {
  const [within, setWithin] = useState('30');
  const { data, isLoading } = useApi('kyc-due', '/compliance/kyc-due', { within });
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar flex flex-wrap items-center gap-2 border-b border-slate-100 p-3 text-sm">
        <span className="text-slate-600">Due within</span>
        <Select className="w-36" value={within} onChange={(e) => setWithin(e.target.value)} options={[['0', 'Today (overdue)'], ['30', '30 days'], ['60', '60 days'], ['90', '90 days']].map(([value, label]) => ({ value, label }))} />
        <span className="text-xs text-slate-500">Open the customer and click <b>Review KYC</b>. A loan waits while the ID has expired or the review is overdue.</span>
      </div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data}
          columns={[
            { key: 'name', label: 'Customer', primary: true, render: (c) => <Link to={`/customers/${c.id}`} className="font-medium text-brand-700">{fullName(c)}<span className="block text-xs font-normal text-slate-500">{c.customerNo} · {c.phone}</span></Link> },
            { key: 'why', label: 'Needs', render: (c) => <span className="flex flex-wrap gap-1">{c.reasons.map((r) => <Badge key={r} tone={DUE_REASON[r].tone}>{DUE_REASON[r].label}</Badge>)}</span> },
            { key: 'exp', label: 'ID expiry', render: (c) => (c.idExpiryDate ? date(c.idExpiryDate) : '—') },
            { key: 'due', label: 'Review due', render: (c) => (c.kycReviewDue ? date(c.kycReviewDue) : '—') },
            { key: 'last', label: 'Last reviewed', hideOnMobile: true, render: (c) => (c.kycReviewedAt ? date(c.kycReviewedAt) : '—') },
            { key: 'risk', label: 'Risk', render: (c) => <Badge tone={c.riskRating === 'HIGH' ? 'red' : c.riskRating === 'MEDIUM' ? 'amber' : 'slate'}>{humanize(c.riskRating)}</Badge> },
            { key: 'b', label: 'Branch', hideOnMobile: true, render: (c) => <span className="text-xs">{c.branch?.name}<span className="block text-slate-500">{c.officer?.name}</span></span> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">Every customer's KYC is up to date.</p>}
        />
      )}
    </Card>
  );
}

/** Related parties (insiders and people close to them) and what they owe. */
function RelatedParties() {
  const { data, isLoading } = useApi('related-parties', '/compliance/related-parties');
  return (
    <Card
      bodyClassName="p-0"
      title="Related-party exposure"
      actions={<span className="flex gap-1"><Button size="sm" variant="secondary" icon={Printer} onClick={() => api.file('/compliance/related-parties', { format: 'pdf' }, { title: 'Related-party exposure' })}>PDF</Button><Button size="sm" variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/compliance/related-parties', { format: 'xlsx' }, { download: true })}>Excel</Button></span>}
    >
      {isLoading || !data ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
            {data.summary.map((s) => <div key={s.label}><p className="text-xs text-slate-500">{s.label}</p><p className="text-lg font-semibold">{s.type === 'money' ? money(s.value) : s.type === 'pct' ? `${s.value}%` : s.value}</p></div>)}
          </div>
          <Table
            rows={data.rows}
            rowKey="customerId"
            columns={[
              { key: 'customer', label: 'Customer', primary: true, render: (r) => <Link to={`/customers/${r.customerId}`} className="font-medium text-brand-700">{r.customer}<span className="block text-xs font-normal text-slate-500">{r.customerNo} · {r.branch}</span></Link> },
              { key: 'rel', label: 'Related as', render: (r) => <span className="text-sm">{humanize(r.relation)}<span className="block text-xs text-slate-500">{r.relatedTo}</span></span> },
              { key: 'loans', label: 'Loans', hideOnMobile: true, render: (r) => <span className="font-mono text-xs">{r.loans || '—'}</span> },
              { key: 'pending', label: 'Applied / approved', align: 'right', render: (r) => (r.pending ? money(r.pending) : '—') },
              { key: 'out', label: 'Outstanding', align: 'right', emphasis: true, render: (r) => money(r.outstanding) },
              { key: 'arr', label: 'Arrears', align: 'right', render: (r) => (r.arrears ? <span className="text-rose-700">{money(r.arrears)}</span> : '—') },
              { key: 'dpd', label: 'Days late', align: 'right', render: (r) => r.dpd || '—' },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No customer is marked as a related party. Mark one when editing the customer (Related party).</p>}
          />
        </>
      )}
    </Card>
  );
}

function Suspicious() {
  const { can } = useAuth();
  const [status, setStatus] = useState('OPEN');
  const { data, isLoading } = useApi('suspicious', '/compliance/suspicious', { status: status || undefined });
  const [open, setOpen] = useState(null);
  const [f, setF] = useState({ status: 'SUBMITTED', decision: '', ficReference: '' });
  const act = useAction(() => api.put(`/compliance/suspicious/${open.id}`, { ...f, ficReference: f.ficReference || null }), { success: 'Report updated', invalidate: ['suspicious'], onSuccess: () => setOpen(null) });
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar border-b border-slate-100 p-3"><Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any status" options={['OPEN', 'SUBMITTED', 'CLOSED'].map((s) => ({ value: s, label: humanize(s) }))} /></div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data}
          columns={[
            { key: 'no', label: 'Report', render: (r) => <span className="font-mono text-xs">{r.reportNo}<span className="block font-sans text-slate-500">{date(r.createdAt)}</span></span> },
            { key: 'c', label: 'Customer', render: (r) => <Link to={`/customers/${r.customer.id}`} className="text-brand-700">{fullName(r.customer)}<span className="block text-xs text-slate-500">{r.customer.customerNo}</span></Link> },
            { key: 'g', label: 'Grounds', primary: true, render: (r) => <span className="text-sm">{r.grounds}{r.amount ? <span className="block text-xs text-slate-500">Amount {money(r.amount)}</span> : null}</span> },
            { key: 'by', label: 'Raised by', render: (r) => r.creator?.name },
            { key: 's', label: 'Status', render: (r) => <span><StatusBadge status={r.status} />{r.ficReference && <span className="block text-xs text-slate-500">FIC {r.ficReference}</span>}</span> },
            { key: 'a', label: '', align: 'right', render: (r) => r.status === 'OPEN' && can('compliance.manage') && <Button size="sm" onClick={() => { setOpen(r); setF({ status: 'SUBMITTED', decision: '', ficReference: '' }); }}>Decide</Button> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No reports.</p>}
        />
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={`Report ${open?.reportNo ?? ''}`} footer={<><Button variant="secondary" onClick={() => setOpen(null)}>Cancel</Button><Button loading={act.isPending} disabled={f.decision.trim().length < 5 || (f.status === 'SUBMITTED' && !f.ficReference)} onClick={() => act.mutate()}>Save</Button></>}>
        <div className="grid gap-3">
          <Field label="Decision"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={[{ value: 'SUBMITTED', label: 'Filed with the FIC (goAML)' }, { value: 'CLOSED', label: 'Closed: not suspicious after review' }]} /></Field>
          {f.status === 'SUBMITTED' && <Field label="FIC reference *"><Input value={f.ficReference} onChange={(e) => setF({ ...f, ficReference: e.target.value })} /></Field>}
          <Field label="Reasons *"><Textarea rows={3} value={f.decision} onChange={(e) => setF({ ...f, decision: e.target.value })} /></Field>
        </div>
      </Modal>
    </Card>
  );
}

function CashReport() {
  const [f, setF] = useState({ from: monthAgo(), to: todayIso() });
  const { data, isLoading } = useApi('ctr', '/compliance/cash-transactions', f);
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar flex flex-wrap items-end gap-3 border-b border-slate-100 p-3">
        <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><Input type="date" max={todayIso()} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Button variant="secondary" icon={Printer} onClick={() => api.file('/compliance/cash-transactions', { ...f, format: 'pdf' })}>PDF</Button>
        <Button variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/compliance/cash-transactions', { ...f, format: 'xlsx' })}>Excel</Button>
        {data && <p className="ml-auto text-xs text-slate-500">Threshold {money(data.summary[0].value)}: one transaction, or a customer&apos;s total in a day</p>}
      </div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data.rows.map((r, i) => ({ ...r, id: i }))}
          columns={[
            { key: 'date', label: 'Date', render: (r) => date(r.date) },
            { key: 'c', label: 'Customer', primary: true, render: (r) => <Link to={`/customers/${r.customerId}`} className="text-brand-700">{r.customer}<span className="block text-xs text-slate-500">{r.customerNo} · {r.idNumber ?? 'no ID'}</span></Link> },
            { key: 'dir', label: 'In / out', render: (r) => r.direction },
            { key: 'what', label: 'Transactions', render: (r) => <span className="text-xs">{r.what}<span className="block text-slate-500">{r.basis}</span></span> },
            { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => money(r.amount) },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No cash transactions at or above the threshold.</p>}
        />
      )}
    </Card>
  );
}

function BureauFile() {
  const [month, setMonth] = useState(lastMonth());
  const { data, isLoading } = useApi('bureau-file', '/compliance/bureau-file', { month });
  return (
    <Card title="Monthly data for the credit bureaus">
      <p className="mb-3 text-sm text-slate-600">Licensed lenders send their loan data to the credit bureaus every month. The file lists every loan that was running in the month with the borrower&apos;s identity, balances, arrears and Bank of Ghana classification. Map the columns to each bureau&apos;s template when uploading. Balances are as at the time you download, so download it at month end.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Month"><Input type="month" max={todayIso().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
        <Button icon={Download} onClick={() => api.file('/compliance/bureau-file', { month, format: 'csv' }, { download: true })}>CSV</Button>
        <Button variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/compliance/bureau-file', { month, format: 'xlsx' })}>Excel</Button>
        {isLoading ? null : <p className="text-sm text-slate-600">{data.rows.length} loans{data.summary[1].value ? <span className="text-amber-700"> · {data.summary[1].value} without an ID number</span> : ''}</p>}
      </div>
    </Card>
  );
}

function Watchlists() {
  const { can } = useAuth();
  const { data, isLoading } = useApi('watchlists', '/compliance/watchlists');
  const [f, setF] = useState({ listName: '', kind: 'SANCTION', file: null });
  const up = useAction(() => {
    const fd = new FormData();
    fd.append('listName', f.listName);
    fd.append('kind', f.kind);
    fd.append('file', f.file);
    return api.post('/compliance/watchlists', fd);
  }, { success: (r) => (r.saved ? `${r.entries} names saved; ${r.screened} customers screened, ${r.possibleMatches} possible match(es)` : `Not saved: ${r.errors.map((e) => `row ${e.row}: ${e.message}`).slice(0, 3).join('; ')}`), invalidate: ['watchlists', 'review-queue'] });
  const del = useAction((name) => api.del(`/compliance/watchlists/${encodeURIComponent(name)}`), { success: 'List removed', invalidate: ['watchlists', 'review-queue'] });
  if (isLoading) return <Loading />;
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Lists in use" className="lg:col-span-2" bodyClassName="p-0">
        <Table
          rowKey="listName"
          rows={data.lists.map((l) => ({ ...l, id: `${l.listName}-${l.kind}` }))}
          columns={[
            { key: 'n', label: 'List', primary: true, render: (l) => <span className="font-medium">{l.listName}</span> },
            { key: 'k', label: 'Type', render: (l) => <Badge tone={l.kind === 'SANCTION' ? 'red' : 'violet'}>{l.kind === 'PEP' ? 'PEP' : 'Sanctions'}</Badge> },
            { key: 'e', label: 'Names', align: 'right', render: (l) => l.entries },
            { key: 'u', label: 'Uploaded', render: (l) => date(l.uploadedAt) },
            { key: 'a', label: '', align: 'right', render: (l) => can('compliance.manage') && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove list" onClick={() => window.confirm(`Remove ${l.listName}?`) && del.mutate(l.listName)} /> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No lists yet. Upload the UN consolidated sanctions list (as Ghana must apply it) and a list of politically exposed persons.</p>}
        />
      </Card>
      {can('compliance.manage') && (
        <Card title="Upload or replace a list">
          <div className="space-y-3">
            <Field label="List name" hint="e.g. UN, OFAC, GHANA PEP. Uploading the same name replaces it."><Input value={f.listName} onChange={(e) => setF({ ...f, listName: e.target.value.toUpperCase() })} /></Field>
            <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={[{ value: 'SANCTION', label: 'Sanctions' }, { value: 'PEP', label: 'Politically exposed persons' }]} /></Field>
            <Field label="File (Excel or CSV)" hint={`Columns: ${data.template.map((c) => c.heading).join(', ')}`}><Input type="file" accept=".xlsx,.csv" onChange={(e) => setF({ ...f, file: e.target.files?.[0] ?? null })} /></Field>
            <Button icon={Upload} loading={up.isPending} disabled={!f.listName || !f.file} onClick={() => up.mutate()}>Upload and screen everyone</Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/** Collateral: cash held against loans (the usual kind) and, separately, items pledged. */
function CollateralRegister() {
  const [kind, setKind] = useState('cash');
  return (
    <>
      <div className="mb-3 inline-flex rounded-lg bg-slate-100 p-1 text-sm" role="group" aria-label="Kind of collateral">
        {[['cash', 'Cash collateral'], ['items', 'Other security (items)']].map(([v, label]) => (
          <button key={v} type="button" aria-pressed={kind === v} onClick={() => setKind(v)} className={`rounded-md px-3 py-1.5 font-medium ${kind === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{label}</button>
        ))}
      </div>
      {kind === 'cash' ? <CashRegister /> : <ItemRegister />}
    </>
  );
}

function CashRegister() {
  const [status, setStatus] = useState('HELD');
  const [q, setQ] = useState('');
  const { data, isLoading } = useApi('cash-collateral', '/compliance/cash-collateral', { status: status || undefined, q: q || undefined });
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        <Input className="min-w-56 flex-1" placeholder="Customer name or number, loan number" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any state" options={Object.entries(CASH_STATE).map(([value, s]) => ({ value, label: s.label }))} />
        {data && <span className="text-sm text-slate-600">{data.totals.loans} loan(s) · <b>{money(data.totals.held)}</b> held{data.totals.awaiting ? ` · ${money(data.totals.awaiting)} not paid yet` : ''}</span>}
        <Link to="/reports/cash-collateral" className="ml-auto text-sm font-medium text-brand-700 hover:underline">Full report, PDF &amp; Excel</Link>
      </div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data.rows}
          rowKey="loanId"
          columns={[
            { key: 'c', label: 'Customer', primary: true, render: (r) => <Link to={`/customers/${r.customer.id}`} className="text-brand-700">{fullName(r.customer)}</Link> },
            { key: 'l', label: 'Loan', render: (r) => <Link to={`/loans/${r.loanId}`} className="font-mono text-xs text-brand-700">{r.loanNo}</Link> },
            { key: 'b', label: 'Branch', hideOnMobile: true, render: (r) => r.branch?.name },
            { key: 'req', label: 'Required', align: 'right', render: (r) => money(r.required) },
            { key: 'held', label: 'Held now', align: 'right', emphasis: true, render: (r) => money(r.held) },
            { key: 'ap', label: 'Applied to loan', align: 'right', hideOnMobile: true, render: (r) => (r.applied ? money(r.applied) : '—') },
            { key: 'pd', label: 'Paid', hideOnMobile: true, render: (r) => (r.paidDate ? `${date(r.paidDate)}${r.migrated ? ' (previous system)' : ''}` : '—') },
            { key: 's', label: 'State', render: (r) => <Badge tone={CASH_STATE[r.state].tone}>{CASH_STATE[r.state].label}</Badge> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No cash collateral.</p>}
        />
      )}
    </Card>
  );
}

function ItemRegister() {
  const [status, setStatus] = useState('HELD');
  const [q, setQ] = useState('');
  const { data, isLoading } = useApi('collateral', '/compliance/collateral', { status: status || undefined, q: q || undefined });
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar flex flex-wrap gap-2 border-b border-slate-100 p-3">
        <Input className="min-w-56 flex-1" placeholder="Description, registration or serial no., COL number" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any status" options={['HELD', 'RELEASED', 'REALISED'].map((s) => ({ value: s, label: humanize(s) }))} />
      </div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data}
          columns={[
            { key: 'no', label: 'No.', render: (k) => <span className="font-mono text-xs">{k.collateralNo}</span> },
            { key: 'd', label: 'Item', primary: true, render: (k) => <span>{k.description}<span className="block text-xs text-slate-500">{humanize(k.type)}{k.identifier ? ` · ${k.identifier}` : ''}{k.storageLocation ? ` · ${k.storageLocation}` : ''}</span></span> },
            { key: 'c', label: 'Customer', render: (k) => <Link to={`/customers/${k.customer.id}`} className="text-brand-700">{fullName(k.customer)}</Link> },
            { key: 'l', label: 'Loan', render: (k) => (k.loan ? <Link to={`/loans/${k.loan.id}`} className="font-mono text-xs text-brand-700">{k.loan.loanNo}</Link> : '—') },
            { key: 'fsv', label: 'Forced sale', align: 'right', render: (k) => money(k.forcedSaleValue) },
            { key: 'ins', label: 'Insured to', hideOnMobile: true, render: (k) => (k.insuredUntil ? <span className={k.insuredUntil < todayIso() ? 'text-rose-600' : ''}>{date(k.insuredUntil)}</span> : '—') },
            { key: 's', label: 'Status', render: (k) => <StatusBadge status={k.status} /> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No items pledged.</p>}
        />
      )}
    </Card>
  );
}

function Settings() {
  const { data } = useApi('compliance-settings', '/compliance/settings');
  const roles = useRoles();
  const [f, setF] = useState(null);
  useEffect(() => {
    if (data) setF({ maxDtiPct: String(data.maxDtiPct), creditCheckFrom: data.creditCheckFrom == null ? '' : moneyPlain(data.creditCheckFrom), ctrThreshold: moneyPlain(data.ctrThreshold), twoFactorRoles: data.twoFactorRoles, screenOnSave: data.screenOnSave, kycBeforeLoan: data.kycBeforeLoan !== false, consentBeforeLoan: data.consentBeforeLoan !== false, relatedPartyHeadOffice: data.relatedPartyHeadOffice !== false, acceptanceBeforePayout: data.acceptanceBeforePayout !== false, kycReviewMonths: Object.fromEntries(Object.entries(data.kycReviewMonths).map(([k, v]) => [k, String(v)])), caseDays: Object.fromEntries(Object.entries(data.caseDays).map(([k, v]) => [k, String(v)])) });
  }, [data]);
  const save = useAction(() => api.put('/compliance/settings', { ...f, maxDtiPct: Number(f.maxDtiPct), creditCheckFrom: f.creditCheckFrom || null }), { success: 'Compliance settings saved', invalidate: ['compliance-settings'] });
  if (!f) return <Loading />;
  const toggleRole = (r) => setF({ ...f, twoFactorRoles: f.twoFactorRoles.includes(r) ? f.twoFactorRoles.filter((x) => x !== r) : [...f.twoFactorRoles, r] });
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Lending rules" actions={<Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
        <div className="grid gap-3">
          <Field label="Most of a customer's income repayments may take (%)" hint="Above this, approving needs a written reason"><Input inputMode="decimal" value={f.maxDtiPct} onChange={(e) => setF({ ...f, maxDtiPct: e.target.value })} /></Field>
          <Field label="Credit bureau check needed for loans from (GH₵)" hint="Blank = never required"><Input inputMode="decimal" value={f.creditCheckFrom} onChange={(e) => setF({ ...f, creditCheckFrom: e.target.value })} placeholder="Never" /></Field>
          <Field label="Cash transaction report threshold (GH₵)"><Input inputMode="decimal" value={f.ctrThreshold} onChange={(e) => setF({ ...f, ctrThreshold: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.screenOnSave} onChange={(e) => setF({ ...f, screenOnSave: e.target.checked })} />Screen customers against the lists when they are registered or renamed</label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.kycBeforeLoan} onChange={(e) => setF({ ...f, kycBeforeLoan: e.target.checked })} /><span>Approve and pay out loans only to customers whose KYC is verified <span className="text-slate-500">(customer due diligence; recommended)</span></span></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.consentBeforeLoan} onChange={(e) => setF({ ...f, consentBeforeLoan: e.target.checked })} /><span>…and only once the customer&apos;s consent to the use of their personal data and their declaration are recorded <span className="text-slate-500">(Data Protection Act; recommended)</span></span></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.acceptanceBeforePayout} onChange={(e) => setF({ ...f, acceptanceBeforePayout: e.target.checked })} /><span>Pay out a loan only once the customer has accepted the key facts and agreement issued to them <span className="text-slate-500">(proof of the terms presented; recommended)</span></span></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.relatedPartyHeadOffice} onChange={(e) => setF({ ...f, relatedPartyHeadOffice: e.target.checked })} /><span>Loans to related parties (directors, shareholders, staff and people close to them) are approved by head office only <span className="text-slate-500">(recommended)</span></span></label>
          <div>
            <p className="mb-1 text-sm text-slate-700">KYC review every (months), by risk rating</p>
            <div className="grid grid-cols-3 gap-2">
              {['LOW', 'MEDIUM', 'HIGH'].map((k) => <Field key={k} label={humanize(k)}><Input inputMode="numeric" value={f.kycReviewMonths[k]} onChange={(e) => setF({ ...f, kycReviewMonths: { ...f.kycReviewMonths, [k]: e.target.value } })} /></Field>)}
            </div>
            <p className="mb-1 mt-3 text-sm text-slate-700">Days to resolve complaints and requests</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Object.keys(f.caseDays).map((k) => <Field key={k} label={CASE_KIND_LABELS[k]}><Input inputMode="numeric" value={f.caseDays[k]} onChange={(e) => setF({ ...f, caseDays: { ...f.caseDays, [k]: e.target.value } })} /></Field>)}
            </div>
            <p className="mt-1 text-xs text-slate-500">KYC reviews: set when KYC is verified, and from each review. With KYC before a loan, a loan waits while the review is overdue or the ID has expired.</p>
          </div>
        </div>
      </Card>
      <Card title="Two-step sign-in" actions={<Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
        <p className="mb-3 text-sm text-slate-600">Roles ticked must confirm every sign-in with a code from an authenticator app; they are taken through the set-up the next time they sign in. Recommended: {RECOMMENDED_TWO_FACTOR_ROLES.map((r) => ROLE_LABELS[r].toLowerCase()).join(', ')}.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {(roles.data ?? []).filter((r) => r.active).map((r) => <label key={r.code} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={f.twoFactorRoles.includes(r.code)} onChange={() => toggleRole(r.code)} />{r.name}</label>)}
        </div>
      </Card>
    </div>
  );
}

export default function CompliancePage() {
  const { can } = useAuth();
  const tabs = [
    can('compliance.view') && { value: 'review', label: 'Name matches' },
    can('customers.verify') && { value: 'kyc', label: 'KYC reviews due' },
    (can('compliance.view') || can('customers.verify')) && { value: 'related', label: 'Related parties' },
    can('compliance.view') && { value: 'str', label: 'Suspicious reports' },
    can('compliance.view') && { value: 'ctr', label: 'Cash transactions' },
    can('bureau.report') && { value: 'bureau', label: 'Credit bureau file' },
    can('compliance.view') && { value: 'lists', label: 'Watchlists' },
    (can('compliance.view') || can('collateral.release')) && { value: 'collateral', label: 'Collateral' },
    can('compliance.manage') && { value: 'settings', label: 'Settings' },
  ].filter(Boolean);
  const [tab, setTab] = useState(tabs[0]?.value);
  return (
    <>
      <PageHeader title="Compliance" subtitle="Anti-money laundering, credit reporting and lending rules." />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'review' && <ReviewQueue />}
      {tab === 'kyc' && <KycDue />}
      {tab === 'related' && <RelatedParties />}
      {tab === 'str' && <Suspicious />}
      {tab === 'ctr' && <CashReport />}
      {tab === 'bureau' && <BureauFile />}
      {tab === 'lists' && <Watchlists />}
      {tab === 'collateral' && <CollateralRegister />}
      {tab === 'settings' && <Settings />}
    </>
  );
}
