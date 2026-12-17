import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileSpreadsheet, Printer, Trash2, Upload } from 'lucide-react';
import { BUREAU_LABELS, BUREAUS, CASE_KIND_LABELS, MONITORING_RULE_LABELS, MONITORING_RULES, ROLE_LABELS, RECOMMENDED_TWO_FACTOR_ROLES, SCORE_FACTOR_LABELS, SCORE_FACTORS } from '@mc/shared';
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
  EDD_PENDING: { tone: 'violet', label: 'Enhanced due diligence needed' },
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

/** Transaction monitoring alerts: clear with reasons, or escalate to a suspicious transaction report. */
function MonitoringAlerts() {
  const { can } = useAuth();
  const [status, setStatus] = useState('OPEN');
  const [rule, setRule] = useState('');
  const { data, isLoading } = useApi('monitoring-alerts', '/compliance/monitoring/alerts', { status: status || undefined, rule: rule || undefined });
  const [open, setOpen] = useState(null);
  const [notes, setNotes] = useState('');
  const run = useAction(() => api.post('/compliance/monitoring/run'), { success: (r) => (r.total ? `${r.total} new alert(s)` : 'Checks run: nothing new'), invalidate: ['monitoring-alerts'] });
  const decide = useAction((decision) => api.post(`/compliance/monitoring/alerts/${open.id}/review`, { decision, notes }), { success: (r) => (r.reportNo ? `Escalated: suspicious report ${r.reportNo}` : 'Alert cleared'), invalidate: ['monitoring-alerts', 'suspicious'], onSuccess: () => { setOpen(null); setNotes(''); } });
  return (
    <Card bodyClassName="p-0">
      <div className="filter-bar flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any status" options={['OPEN', 'CLEARED', 'ESCALATED'].map((v) => ({ value: v, label: humanize(v) }))} />
        <Select className="w-72" value={rule} onChange={(e) => setRule(e.target.value)} placeholder="Every rule" options={MONITORING_RULES.map((v) => ({ value: v, label: MONITORING_RULE_LABELS[v] }))} />
        <span className="flex-1 text-xs text-slate-500">The checks run every end of day.</span>
        {can('compliance.manage') && <Button size="sm" variant="secondary" loading={run.isPending} onClick={() => run.mutate()}>Run checks now</Button>}
      </div>
      {isLoading ? <Loading /> : (
        <Table
          rows={data}
          columns={[
            { key: 'd', label: 'Raised', render: (a) => <span className="text-xs">{date(a.alertDate)}<span className="block text-slate-500">{a.branch?.name}</span></span> },
            { key: 'r', label: 'Pattern', primary: true, render: (a) => <span><span className="font-medium">{a.ruleLabel}</span><span className="block text-xs text-slate-600">{a.details}</span></span> },
            { key: 'who', label: 'Who', render: (a) => (a.customer ? <Link to={`/customers/${a.customer.id}`} className="text-brand-700">{fullName(a.customer)}</Link> : a.staff ? <span>{a.staff.name} <span className="text-xs text-slate-500">(staff)</span></span> : '—') },
            { key: 'amt', label: 'Amount', align: 'right', render: (a) => (a.amount == null ? '—' : money(a.amount)) },
            { key: 's', label: 'Status', render: (a) => <span><Badge tone={a.status === 'OPEN' ? 'amber' : a.status === 'ESCALATED' ? 'red' : 'green'}>{humanize(a.status)}</Badge>{a.reviewer && <span className="block text-xs text-slate-500">{a.reviewer.name}: {a.reviewNotes}</span>}</span> },
            { key: 'a', label: '', align: 'right', render: (a) => a.status === 'OPEN' && can('compliance.manage') && <Button size="sm" onClick={() => setOpen(a)}>Review</Button> },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No alerts.</p>}
        />
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.ruleLabel ?? ''} footer={<><Button variant="secondary" loading={decide.isPending} disabled={notes.trim().length < 10} onClick={() => decide.mutate('CLEARED')}>Clear: explained</Button>{open?.customerId && <Button variant="danger" loading={decide.isPending} disabled={notes.trim().length < 10} onClick={() => decide.mutate('ESCALATED')}>Escalate to a suspicious report</Button>}</>}>
        <p className="mb-3 text-sm text-slate-700">{open?.details}</p>
        <Field label="What was checked and found *"><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Called the customer: proceeds of a land sale, saw the sale agreement" /></Field>
        <p className="mt-2 text-xs text-slate-500">Escalating opens a suspicious transaction report for the FIC (Suspicious reports tab). Never tell the customer.</p>
      </Modal>
    </Card>
  );
}

/** Customers past the retention period: anonymised for good (personal data and files), financial records kept. */
function Retention() {
  const { data, isLoading } = useApi('retention', '/compliance/retention');
  const [open, setOpen] = useState(null);
  const [f, setF] = useState({ reason: 'Retention period ended', confirmCustomerNo: '' });
  const act = useAction(() => api.post(`/compliance/customers/${open.id}/anonymise`, f), { success: (r) => `${r.customerNo} anonymised${r.documentsRemoved ? `; ${r.documentsRemoved} document(s) deleted` : ''}`, invalidate: ['retention', 'customers', 'customer'], onSuccess: () => { setOpen(null); setF({ reason: 'Retention period ended', confirmCustomerNo: '' }); } });
  if (isLoading || !data) return <Loading />;
  return (
    <Card bodyClassName="p-0" title={`Past the retention period (${data.customers.length})`}>
      <p className="border-b border-slate-100 p-4 text-sm text-slate-600">Customer records are kept {data.retentionYears} years after the last activity (Compliance settings; the Anti-Money Laundering Act requires at least 5). Listed: customers with no activity since before {date(data.cutoff)}, no open loan, no money held and no open case. <b>Anonymise</b> removes their personal data, documents and photos for good; the customer number and every financial record stay.</p>
      <Table
        rows={data.customers}
        columns={[
          { key: 'c', label: 'Customer', primary: true, render: (c) => <Link to={`/customers/${c.id}`} className="font-medium text-brand-700">{c.name}<span className="block text-xs font-normal text-slate-500">{c.customerNo} · {c.branch}</span></Link> },
          { key: 's', label: 'Status', render: (c) => <StatusBadge status={c.status} /> },
          { key: 'l', label: 'Last activity', render: (c) => date(c.lastActivity) },
          { key: 'a', label: '', align: 'right', render: (c) => <Button size="sm" variant="danger" onClick={() => setOpen(c)}>Anonymise</Button> },
        ]}
        empty={<p className="py-10 text-center text-sm text-slate-500">No customer is past the retention period.</p>}
      />
      <Modal open={!!open} onClose={() => setOpen(null)} title={`Anonymise ${open?.name ?? ''}`} footer={<><Button variant="secondary" onClick={() => setOpen(null)}>Cancel</Button><Button variant="danger" loading={act.isPending} disabled={f.confirmCustomerNo !== open?.customerNo || f.reason.trim().length < 10} onClick={() => act.mutate()}>Anonymise for good</Button></>}>
        <p className="mb-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-900 ring-1 ring-rose-200">Their name, ID, phone, address, business, income, notes, documents and photos are removed and can&apos;t be brought back. Loans, payments and the books keep the customer number {open?.customerNo}.</p>
        <Field label="Reason *"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <Field label={`Type ${open?.customerNo ?? ''} to confirm`} className="mt-3"><Input value={f.confirmCustomerNo} onChange={(e) => setF({ ...f, confirmCustomerNo: e.target.value.trim().toUpperCase() })} /></Field>
      </Modal>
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
  const { can } = useAuth();
  const [month, setMonth] = useState(lastMonth());
  const [bureau, setBureau] = useState('');
  const [editing, setEditing] = useState(false);
  const { data, isLoading } = useApi('bureau-file', '/compliance/bureau-file', { month, bureau: bureau || undefined });
  const params = { month, bureau: bureau || undefined };
  return (
    <Card title="Monthly data for the credit bureaus">
      <p className="mb-3 text-sm text-slate-600">Licensed lenders send their loan data to the credit bureaus every month. The file lists every loan that was running in the month with the borrower&apos;s identity, balances, arrears and Bank of Ghana classification. Choose a bureau to get the file in its own layout (set once with <b>Columns for this bureau</b>); <b>Standard</b> has every column. Balances are as at the time you download, so download it at month end.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Month"><Input type="month" max={todayIso().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
        <Field label="Layout"><Select value={bureau} onChange={(e) => setBureau(e.target.value)} options={[{ value: '', label: 'Standard (all columns)' }, ...BUREAUS.map((b) => ({ value: b, label: BUREAU_LABELS[b] }))]} /></Field>
        <Button icon={Download} onClick={() => api.file('/compliance/bureau-file', { ...params, format: 'csv' }, { download: true })}>CSV</Button>
        <Button variant="secondary" icon={FileSpreadsheet} onClick={() => api.file('/compliance/bureau-file', { ...params, format: 'xlsx' })}>Excel</Button>
        {bureau && can('bureau.report') && <Button variant="ghost" onClick={() => setEditing(true)}>Columns for this bureau</Button>}
        {isLoading || !data ? null : <p className="text-sm text-slate-600">{data.rows.length} loans{data.summary[1].value ? <span className="text-amber-700"> · {data.summary[1].value} without an ID number</span> : ''}{bureau && <span className="text-slate-500"> · {data.layout ? `${data.columns.length} columns in ${BUREAU_LABELS[bureau]}'s layout` : 'no layout set for this bureau yet: standard columns'}</span>}</p>}
      </div>
      {editing && data && <BureauLayoutModal bureau={bureau} standard={data.standardColumns} layout={data.layout} onClose={() => setEditing(false)} />}
    </Card>
  );
}

const DATE_FORMATS = [['YYYY-MM-DD', '2026-12-31'], ['DD/MM/YYYY', '31/12/2026'], ['DD-MM-YYYY', '31-12-2026'], ['YYYYMMDD', '20261231']];

/** Which standard columns a bureau takes, in its order and under its own headings; its date and amount formats. */
function BureauLayoutModal({ bureau, standard, layout, onClose }) {
  const start = layout?.columns?.length
    ? [...layout.columns.map((c) => ({ ...c, on: true })), ...standard.filter((s) => !layout.columns.some((c) => c.key === s.key)).map((s) => ({ key: s.key, header: s.label, on: false }))]
    : standard.map((s) => ({ key: s.key, header: s.label, on: true }));
  const [cols, setCols] = useState(start);
  const [dateFormat, setDateFormat] = useState(layout?.dateFormat ?? 'YYYY-MM-DD');
  const [amounts, setAmounts] = useState(layout?.amounts ?? 'CEDIS');
  const label = Object.fromEntries(standard.map((s) => [s.key, s.label]));
  const save = useAction(() => api.put(`/compliance/bureau-layouts/${bureau}`, { columns: cols.filter((c) => c.on).map(({ key, header }) => ({ key, header: header.trim() || label[key] })), dateFormat, amounts }), { success: 'Layout saved', invalidate: ['bureau-file'], onSuccess: onClose });
  const reset = useAction(() => api.put(`/compliance/bureau-layouts/${bureau}`, { columns: null }), { success: 'Back to the standard columns', invalidate: ['bureau-file'], onSuccess: onClose });
  const move = (i, d) => setCols((x) => { const y = [...x]; const j = i + d; if (j < 0 || j >= y.length) return x; [y[i], y[j]] = [y[j], y[i]]; return y; });
  const set = (i, patch) => setCols((x) => x.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  return (
    <Modal open wide onClose={onClose} title={`Columns for ${BUREAU_LABELS[bureau]}`} footer={<>{layout && <Button variant="ghost" loading={reset.isPending} onClick={() => reset.mutate()}>Use standard columns</Button>}<Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!cols.some((c) => c.on)} onClick={() => save.mutate()}>Save layout</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Tick the columns the bureau&apos;s template has, put them in its order and type its heading for each. The file for this bureau then comes out ready to upload.</p>
      <div className="mb-3 grid gap-3 sm:grid-cols-2">
        <Field label="Dates as"><Select value={dateFormat} onChange={(e) => setDateFormat(e.target.value)} options={DATE_FORMATS.map(([v, ex]) => ({ value: v, label: `${v} (${ex})` }))} /></Field>
        <Field label="Amounts in"><Select value={amounts} onChange={(e) => setAmounts(e.target.value)} options={[{ value: 'CEDIS', label: 'Cedis (1234.50)' }, { value: 'PESEWAS', label: 'Pesewas (123450)' }]} /></Field>
      </div>
      <div className="max-h-[50vh] overflow-y-auto rounded-lg ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-3 py-2">Use</th><th className="px-3 py-2">Our column</th><th className="px-3 py-2">Bureau&apos;s heading</th><th className="px-3 py-2" /></tr></thead>
          <tbody>
            {cols.map((c, i) => (
              <tr key={c.key} className={`border-t border-slate-100 ${c.on ? '' : 'opacity-50'}`}>
                <td className="px-3 py-1.5"><input type="checkbox" className="size-4 accent-brand-700" checked={c.on} onChange={(e) => set(i, { on: e.target.checked })} /></td>
                <td className="px-3 py-1.5 text-slate-600">{label[c.key]}</td>
                <td className="px-3 py-1.5"><Input value={c.header} disabled={!c.on} onChange={(e) => set(i, { header: e.target.value })} /></td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right"><Button size="sm" variant="ghost" onClick={() => move(i, -1)} disabled={i === 0}>↑</Button><Button size="sm" variant="ghost" onClick={() => move(i, 1)} disabled={i === cols.length - 1}>↓</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

const SUB_TONE = { SENT: 'amber', ACCEPTED: 'green', PARTLY_REJECTED: 'red', REJECTED: 'red' };
const SUB_LABEL = { SENT: 'Sent: no answer yet', ACCEPTED: 'Accepted', PARTLY_REJECTED: 'Some records rejected', REJECTED: 'Rejected' };

/** Each month's file sent to each bureau, the bureau's answer, and resubmissions. */
function BureauSubmissions() {
  const { can } = useAuth();
  const { data } = useApi('bureau-submissions', '/compliance/bureau-submissions', { months: 6 });
  const [send, setSend] = useState(null); // { month, bureau, resubmissionOfId }
  const [ack, setAck] = useState(null);
  if (!data) return <Loading />;
  const manage = can('bureau.report');
  return (
    <Card title="Submissions to the bureaus" bodyClassName="p-0" actions={manage && <Button size="sm" icon={Upload} onClick={() => setSend({ month: lastMonth(), bureau: data.bureaus[0]?.code ?? 'XDS' })}>Record a submission</Button>}>
      <div className="overflow-x-auto p-4">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-3">Month</th>{data.bureaus.map((b) => <th key={b.code} className="py-1 pr-3">{b.label}</th>)}</tr></thead>
          <tbody>
            {data.months.map((m) => (
              <tr key={m.month} className="border-t border-slate-100">
                <td className="py-1.5 pr-3 font-medium">{m.month}</td>
                {data.bureaus.map((b) => {
                  const x = m.byBureau[b.code];
                  return <td key={b.code} className="py-1.5 pr-3">{x ? <Badge tone={SUB_TONE[x.status]}>{SUB_LABEL[x.status]}</Badge> : <span className="text-xs text-rose-700">Not sent</span>}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Table
        rows={data.submissions}
        columns={[
          { key: 'm', label: 'Month', render: (x) => <span className="font-medium">{x.month}<span className="block text-xs text-slate-500">{x.bureau}</span></span> },
          { key: 's', label: 'Sent', render: (x) => <span className="text-xs">{date(x.sentDate)} · {x.records} records{x.resubmissionOfId ? ' · resubmission' : ''}<span className="block text-slate-500">{x.recorder?.name}{x.fileName ? ` · ${x.fileName}` : ''}</span></span> },
          { key: 'st', label: 'Answer', primary: true, render: (x) => <span><Badge tone={SUB_TONE[x.status]}>{SUB_LABEL[x.status]}</Badge>{x.acknowledgedDate && <span className="block text-xs text-slate-500">{date(x.acknowledgedDate)}{x.acknowledgementRef ? ` · ${x.acknowledgementRef}` : ''}</span>}{x.errors && <span className="block text-xs text-rose-700">{x.rejectedRecords} rejected: {x.errors}</span>}</span> },
          { key: 'a', label: '', align: 'right', render: (x) => manage && <span className="flex justify-end gap-1">{x.status === 'SENT' && <Button size="sm" variant="secondary" onClick={() => setAck(x)}>Record answer</Button>}{['PARTLY_REJECTED', 'REJECTED'].includes(x.status) && <Button size="sm" variant="secondary" onClick={() => setSend({ month: x.month, bureau: x.bureau, resubmissionOfId: x.id })}>Resubmit</Button>}</span> },
        ]}
        empty={<p className="py-8 text-center text-sm text-slate-500">No submissions recorded yet.</p>}
      />
      {send && <SubmitModal initial={send} onClose={() => setSend(null)} />}
      {ack && <AckModal submission={ack} onClose={() => setAck(null)} />}
    </Card>
  );
}

function SubmitModal({ initial, onClose }) {
  const [f, setF] = useState({ sentDate: todayIso(), fileName: '', notes: '', ...initial });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const act = useAction(() => api.post('/compliance/bureau-submissions', { ...f, fileName: f.fileName || null, notes: f.notes || null }), { success: (s) => `Recorded: ${s.records} records sent to ${s.bureau}`, invalidate: ['bureau-submissions'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={initial.resubmissionOfId ? 'Record a resubmission' : 'Record a submission'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Record</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Month of data"><Input type="month" max={lastMonth()} value={f.month} disabled={!!initial.resubmissionOfId} onChange={set('month')} /></Field>
        <Field label="Bureau"><Select value={f.bureau} disabled={!!initial.resubmissionOfId} onChange={set('bureau')} options={BUREAUS.map((b) => ({ value: b, label: BUREAU_LABELS[b] }))} /></Field>
        <Field label="Sent on"><Input type="date" max={todayIso()} value={f.sentDate} onChange={set('sentDate')} /></Field>
        <Field label="File name"><Input value={f.fileName} onChange={set('fileName')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={set('notes')} /></Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">The number of loans in the month&apos;s file is counted and kept with the record.</p>
    </Modal>
  );
}

function AckModal({ submission: x, onClose }) {
  const [f, setF] = useState({ status: 'ACCEPTED', acknowledgedDate: todayIso(), acknowledgementRef: '', rejectedRecords: '', errors: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const act = useAction(() => api.put(`/compliance/bureau-submissions/${x.id}`, { ...f, acknowledgementRef: f.acknowledgementRef || null, rejectedRecords: f.rejectedRecords ? Number(f.rejectedRecords) : 0, errors: f.errors || null }), { success: 'Answer recorded', invalidate: ['bureau-submissions'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`${x.bureau} answer for ${x.month}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Record</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Answer"><Select value={f.status} onChange={set('status')} options={['ACCEPTED', 'PARTLY_REJECTED', 'REJECTED'].map((v) => ({ value: v, label: SUB_LABEL[v] }))} /></Field>
        <Field label="On"><Input type="date" max={todayIso()} min={x.sentDate} value={f.acknowledgedDate} onChange={set('acknowledgedDate')} /></Field>
        <Field label="Bureau reference"><Input value={f.acknowledgementRef} onChange={set('acknowledgementRef')} /></Field>
        {f.status === 'PARTLY_REJECTED' && <Field label="Records rejected"><Input inputMode="numeric" value={f.rejectedRecords} onChange={set('rejectedRecords')} /></Field>}
        {f.status !== 'ACCEPTED' && <Field label="Errors given *" className="sm:col-span-2"><Textarea rows={3} value={f.errors} onChange={set('errors')} placeholder="e.g. 2 records: missing Ghana Card number (LN0000012, LN0000031)" /></Field>}
      </div>
      {f.status !== 'ACCEPTED' && <p className="mt-2 text-xs text-slate-500">Correct the records, then use <b>Resubmit</b> when the corrected file is sent.</p>}
    </Modal>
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
    if (data) setF({ maxDtiPct: String(data.maxDtiPct), creditCheckFrom: data.creditCheckFrom == null ? '' : moneyPlain(data.creditCheckFrom), ctrThreshold: moneyPlain(data.ctrThreshold), twoFactorRoles: data.twoFactorRoles, idleTimeoutMinutes: String(data.idleTimeoutMinutes ?? 15), inactiveDisableDays: String(data.inactiveDisableDays ?? 90), screenOnSave: data.screenOnSave, kycBeforeLoan: data.kycBeforeLoan !== false, consentBeforeLoan: data.consentBeforeLoan !== false, eddBeforeLoan: data.eddBeforeLoan !== false, relatedPartyHeadOffice: data.relatedPartyHeadOffice !== false, acceptanceBeforePayout: data.acceptanceBeforePayout !== false, retentionYears: String(data.retentionYears), kycReviewMonths: Object.fromEntries(Object.entries(data.kycReviewMonths).map(([k, v]) => [k, String(v)])), caseDays: Object.fromEntries(Object.entries(data.caseDays).map(([k, v]) => [k, String(v)])), monitoring: Object.fromEntries(Object.entries(data.monitoring).map(([k, v]) => [k, k === 'largeRepaymentFrom' ? moneyPlain(v) : String(v)])), maxExposure: data.maxExposure == null ? '' : moneyPlain(data.maxExposure), recommendationBeforeApproval: !!data.recommendationBeforeApproval, scorecard: { weights: Object.fromEntries(Object.entries(data.scorecard.weights).map(([k, v]) => [k, String(v)])), grades: Object.fromEntries(Object.entries(data.scorecard.grades).map(([k, v]) => [k, String(v)])), minGrade: data.scorecard.minGrade ?? '' } });
  }, [data]);
  const save = useAction(() => api.put('/compliance/settings', { ...f, maxDtiPct: Number(f.maxDtiPct), creditCheckFrom: f.creditCheckFrom || null, maxExposure: f.maxExposure || null, scorecard: { ...f.scorecard, minGrade: f.scorecard.minGrade || null } }), { success: 'Compliance settings saved', invalidate: ['compliance-settings'] });
  const card = (part, k, v) => setF({ ...f, scorecard: { ...f.scorecard, [part]: { ...f.scorecard[part], [k]: v } } });
  const points = f ? SCORE_FACTORS.reduce((t, k) => t + (Number(f.scorecard.weights[k]) || 0), 0) : 100;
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
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.eddBeforeLoan} onChange={(e) => setF({ ...f, eddBeforeLoan: e.target.checked })} /><span>…and, for high-risk and politically exposed customers, only once enhanced due diligence is approved <span className="text-slate-500">(source of wealth; a compliance manager approves; recommended)</span></span></label>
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
            <Field label="Keep customer records for (years after the last activity)" hint="At least 5 (Anti-Money Laundering Act); then they can be anonymised (Data retention tab)" className="mt-3 max-w-xs"><Input inputMode="numeric" value={f.retentionYears} onChange={(e) => setF({ ...f, retentionYears: e.target.value })} /></Field>
            <p className="mb-1 mt-3 text-sm text-slate-700">Transaction monitoring</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[['windowDays', 'Look back (days)'], ['largeRepaymentPct', 'Large repayment: % of the loan'], ['largeRepaymentFrom', 'Large repayment from (GH₵)'], ['earlyPayoffPct', 'Paid off within % of the term'], ['reversalsPerStaff', 'Reversals by one person in 30 days'], ['sharedPhone', 'Customers on one phone'], ['sharedAddress', 'Customers at one address']].map(([k, label]) => (
                <Field key={k} label={label}><Input inputMode="decimal" value={f.monitoring[k]} onChange={(e) => setF({ ...f, monitoring: { ...f.monitoring, [k]: e.target.value } })} /></Field>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-500">KYC reviews: set when KYC is verified, and from each review. With KYC before a loan, a loan waits while the review is overdue or the ID has expired.</p>
          </div>
        </div>
      </Card>
      <Card title="Credit scorecard and limits" actions={<Button size="sm" loading={save.isPending} disabled={points !== 100} onClick={() => save.mutate()}>Save</Button>}>
        <p className="mb-2 text-sm text-slate-700">Points for each factor <span className={points === 100 ? 'text-slate-500' : 'font-medium text-red-600'}>({points} of 100)</span></p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {SCORE_FACTORS.map((k) => <Field key={k} label={SCORE_FACTOR_LABELS[k]}><Input inputMode="numeric" value={f.scorecard.weights[k]} onChange={(e) => card('weights', k, e.target.value)} /></Field>)}
        </div>
        <p className="mb-2 mt-3 text-sm text-slate-700">Lowest score for each grade <span className="text-slate-500">(below C is grade D)</span></p>
        <div className="grid grid-cols-3 gap-2">
          {['A', 'B', 'C'].map((k) => <Field key={k} label={`Grade ${k}`}><Input inputMode="numeric" value={f.scorecard.grades[k]} onChange={(e) => card('grades', k, e.target.value)} /></Field>)}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Approve without a reason down to grade" hint="Below it, the approver writes why"><Select value={f.scorecard.minGrade} onChange={(e) => setF({ ...f, scorecard: { ...f.scorecard, minGrade: e.target.value } })}><option value="">Any grade</option><option value="A">A</option><option value="B">B</option><option value="C">C</option></Select></Field>
          <Field label="Most one customer may owe (GH₵)" hint="Loan principal: active, approved and applied for. Blank = no limit"><Input inputMode="decimal" value={f.maxExposure} onChange={(e) => setF({ ...f, maxExposure: e.target.value })} placeholder="No limit" /></Field>
        </div>
        <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={f.recommendationBeforeApproval} onChange={(e) => setF({ ...f, recommendationBeforeApproval: e.target.checked })} /><span>A loan officer&apos;s recommendation is needed before an individual loan is approved <span className="block text-xs text-slate-500">A loan the officer does not recommend can be approved only with a written reason, whatever this setting.</span></span></label>
        <p className="mt-3 text-xs text-slate-500">The score is worked out when the loan is applied for and again when it is approved. Each factor is scored on its usual scale and then scaled to the points set here.</p>
      </Card>
      <Card title="Sign-in and accounts" actions={<Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <Field label="Sign out after this many idle minutes" hint="No key press, click or touch for this long ends the session. 0 = never"><Input inputMode="numeric" value={f.idleTimeoutMinutes} onChange={(e) => setF({ ...f, idleTimeoutMinutes: e.target.value })} /></Field>
          <Field label="Switch off accounts unused for (days)" hint="Checked at end of day; administrators are only flagged in the access review. 0 = never"><Input inputMode="numeric" value={f.inactiveDisableDays} onChange={(e) => setF({ ...f, inactiveDisableDays: e.target.value })} /></Field>
        </div>
        <p className="mb-1 text-sm font-semibold text-slate-800">Two-step sign-in</p>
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
    can('compliance.view') && { value: 'alerts', label: 'Monitoring alerts' },
    can('compliance.view') && { value: 'str', label: 'Suspicious reports' },
    can('compliance.view') && { value: 'ctr', label: 'Cash transactions' },
    (can('bureau.report') || can('compliance.view')) && { value: 'bureau', label: 'Credit bureau file' },
    can('compliance.view') && { value: 'lists', label: 'Watchlists' },
    (can('compliance.view') || can('collateral.release')) && { value: 'collateral', label: 'Collateral' },
    can('compliance.manage') && { value: 'retention', label: 'Data retention' },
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
      {tab === 'alerts' && <MonitoringAlerts />}
      {tab === 'str' && <Suspicious />}
      {tab === 'ctr' && <CashReport />}
      {tab === 'bureau' && <div className="space-y-5">{can('bureau.report') && <BureauFile />}<BureauSubmissions /></div>}
      {tab === 'lists' && <Watchlists />}
      {tab === 'collateral' && <CollateralRegister />}
      {tab === 'retention' && <Retention />}
      {tab === 'settings' && <Settings />}
    </>
  );
}
