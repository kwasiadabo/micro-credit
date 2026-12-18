import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ClipboardCheck, Lock } from 'lucide-react';
import { companyWide, portfolioOnly } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { bankLabel, useBankAccounts, useBranches, useOfficers, toOptions } from '../../lib/lookups.js';
import { date, dateTime, humanize, money, moneyPlain, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Pagination, Select, Stat, Table, Tabs, Textarea, pageStart } from '../../components/ui.jsx';
import { toMinor } from '../accounting/common.jsx';

const plain = (v) => v.replace(/[,\s]/g, '');
const AMOUNT = /^\d+(\.\d{1,2})?$/;
const METHODS = [['CASH', 'Cash'], ['MOBILE_MONEY', 'Mobile money'], ['BANK_TRANSFER', 'Bank transfer'], ['CHEQUE', 'Cheque']];
const STATUS = {
  AGREED: ['green', 'Agrees'],
  SHORT: ['red', 'Short'],
  OVER: ['amber', 'Over'],
  METHOD: ['amber', 'Methods differ'],
  CHANGED: ['violet', 'Receipts changed since'],
  WAITING: ['blue', 'Yet to account'],
  NONE: ['slate', 'Nothing recorded'],
};
export const AccountBadge = ({ status }) => <Badge tone={STATUS[status]?.[0]}>{STATUS[status]?.[1] ?? status}</Badge>;
const Difference = ({ v }) => (v == null ? '—' : v === 0 ? <span className="text-emerald-700">Nil</span> : <span className="font-semibold text-rose-600">{v < 0 ? 'Short' : 'Over'} {money(Math.abs(v))}</span>);

/** Each loan officer accounts for the day's collections; the money is checked against what was recorded. */
export default function DailyAccountsPage() {
  const [query, setQuery] = useSearchParams();
  const tab = query.get('tab') ?? 'day';
  const setTab = (v) => setQuery({ tab: v }, { replace: true });
  const [open, setOpen] = useState(null); // { officerId, officer, date }
  const missed = useApi('collection-missing', '/collections/accounts/missing');
  const owed = useApi('shortages', '/collections/shortages', { status: 'OWED', pageSize: 1 });
  const over = useApi('overages', '/collections/overages', { status: 'UNRESOLVED', pageSize: 1 });
  return (
    <>
      <PageHeader title="Daily accounts" subtitle="Each loan officer hands over the day's collections. Enter what they bring and it is checked against what was recorded." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'day', label: 'By day' },
          { value: 'missed', label: 'Missed days', count: missed.data?.rows.length || undefined },
          { value: 'shortages', label: 'Shortages', count: owed.data?.officers.filter((o) => o.owed > 0).length || undefined },
          { value: 'overages', label: 'Overages', count: over.data?.officers.filter((o) => o.unresolved > 0).length || undefined },
          { value: 'past', label: 'Past accounts' },
        ]}
      />
      {tab === 'day' ? <Day onOpen={setOpen} /> : tab === 'missed' ? <Missed q={missed} onOpen={setOpen} /> : tab === 'shortages' ? <Shortages /> : tab === 'overages' ? <Overages /> : <Past onOpen={setOpen} />}
      <Modal open={!!open} onClose={() => setOpen(null)} wide title={open ? `${open.officer} — ${date(open.date)}` : ''}>
        {open && <OfficerAccount key={`${open.officerId}-${open.date}`} {...open} onDone={() => setOpen(null)} />}
      </Modal>
    </>
  );
}

function Day({ onOpen }) {
  const { user } = useAuth();
  const branches = useBranches();
  const [query] = useSearchParams(); // ?officer=ID&date=…: opened from Today's collections
  const [f, setF] = useState({ date: query.get('date') ?? todayIso(), branchId: '', officerId: query.get('officer') ?? '' });
  const officers = useOfficers(f.branchId || undefined);
  const { data, isLoading, error } = useApi('collection-accounts', '/collections/accounts', { date: f.date || undefined, branchId: f.branchId || undefined, officerId: f.officerId || undefined });
  const t = data?.totals;
  return (
    <>
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Day"><Input type="date" max={todayIso()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          {companyWide(user) && <Field label="Branch"><Select className="w-44" value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value, officerId: '' })} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
          <Field label="Loan officer"><Select className="w-48" value={f.officerId} onChange={(e) => setF({ ...f, officerId: e.target.value })} placeholder="All officers" options={toOptions(officers.data)} /></Field>
        </div>
      </Card>
      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Recorded" value={money(t.recorded)} />
            <Stat label="Accounted for" value={money(t.declared)} sub={`${t.taken} officer${t.taken === 1 ? '' : 's'}`} tone="green" />
            <Stat label="Difference" value={t.difference ? `${t.difference < 0 ? 'Short' : 'Over'} ${money(Math.abs(t.difference))}` : 'Nil'} tone={t.difference ? 'red' : undefined} sub="on accounts taken" />
            <Stat label="Yet to account" value={t.waiting} sub={money(t.waitingAmount)} tone={t.waiting ? 'red' : undefined} />
          </div>
          <Card title="Loan officers" bodyClassName="p-0">
            <Table
              rowKey="officerId"
              rows={data.rows}
              columns={[
                { key: 'officer', label: 'Officer', primary: true, render: (r) => <span className="font-medium text-slate-900">{r.officer}</span> },
                companyWide(user) && { key: 'branch', label: 'Branch', render: (r) => r.branch ?? '—' },
                { key: 'receipts', label: 'Receipts', align: 'right' },
                { key: 'recorded', label: 'Recorded', align: 'right', emphasis: true, render: (r) => money(r.recorded) },
                { key: 'declared', label: 'Handed over', align: 'right', render: (r) => (r.declared == null ? '—' : money(r.declared)) },
                { key: 'difference', label: 'Difference', align: 'right', render: (r) => <Difference v={r.difference} /> },
                { key: 'status', label: 'Status', render: (r) => <span className="inline-flex flex-wrap gap-1"><AccountBadge status={r.status} />{r.byOthers > 0 && <Badge tone="amber">{money(r.byOthers)} entered by office</Badge>}</span> },
                { key: 'taken', label: 'Taken by', hideOnMobile: true, render: (r) => (r.takenBy ? <span className="text-xs">{r.takenBy}<span className="block text-slate-500">{dateTime(r.takenAt)}</span></span> : '—') },
                { key: 'a', label: '', align: 'right', render: (r) => <Button size="sm" variant={r.status === 'WAITING' || r.status === 'CHANGED' ? 'primary' : 'secondary'} icon={ClipboardCheck} onClick={() => onOpen({ officerId: r.officerId, officer: r.officer, date: data.date })}>{r.declared == null ? 'Take account' : 'Open'}</Button> },
              ].filter(Boolean)}
              empty={<p className="py-10 text-center text-sm text-slate-500">No loan officers to show.</p>}
            />
          </Card>
        </>
      )}
    </>
  );
}

function Past({ onOpen }) {
  const { user } = useAuth();
  const officers = useOfficers();
  const [f, setF] = useState({ officerId: '', from: '', to: '', differences: '' });
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setPage(1); setF((x) => ({ ...x, [k]: e.target.value })); };
  const list = useList('collection-accounts', '/collections/accounts/history', { page, officerId: f.officerId || undefined, from: f.from || undefined, to: f.to || undefined, differences: f.differences || undefined });
  return (
    <>
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Loan officer"><Select className="w-48" value={f.officerId} onChange={set('officerId')} placeholder="All officers" options={toOptions(officers.data)} /></Field>
          <Field label="From"><Input type="date" max={todayIso()} value={f.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" max={todayIso()} value={f.to} onChange={set('to')} /></Field>
          <Field label="Show"><Select className="w-44" value={f.differences} onChange={set('differences')} options={[{ value: '', label: 'All accounts' }, { value: 'true', label: 'With a difference' }]} /></Field>
        </div>
      </Card>
      {list.error ? <ErrorBox error={list.error} /> : (
        <Card title="Past accounts" bodyClassName="p-0">
          <Table
            rows={list.data?.data}
            startIndex={pageStart(list.data?.meta)}
            columns={[
              { key: 'date', label: 'Day', render: (r) => date(r.date) },
              { key: 'officer', label: 'Officer', primary: true, render: (r) => r.officer?.name },
              companyWide(user) && { key: 'branch', label: 'Branch', render: (r) => r.branch?.name ?? '—' },
              { key: 'recorded', label: 'Recorded', align: 'right', render: (r) => money(r.recorded) },
              { key: 'declared', label: 'Handed over', align: 'right', render: (r) => money(r.declared) },
              { key: 'difference', label: 'Difference', align: 'right', emphasis: true, render: (r) => <Difference v={r.difference} /> },
              { key: 'status', label: 'Status', render: (r) => <AccountBadge status={r.status} /> },
              { key: 'notes', label: 'Notes', hideOnMobile: true, render: (r) => <span className="text-xs">{r.notes ?? '—'}</span> },
              { key: 'taker', label: 'Taken by', hideOnMobile: true, render: (r) => <span className="text-xs">{r.taker?.name}</span> },
              { key: 'a', label: '', align: 'right', render: (r) => <Button size="sm" variant="secondary" onClick={() => onOpen({ officerId: r.officerId, officer: r.officer?.name, date: r.date })}>Open</Button> },
            ].filter(Boolean)}
            empty={<p className="py-10 text-center text-sm text-slate-500">No accounts match.</p>}
          />
          <Pagination meta={list.data?.meta} onPage={setPage} />
        </Card>
      )}
    </>
  );
}

function OfficerAccount({ officerId, date: day, onDone }) {
  const { data, error, refetch } = useApi('collection-account', `/collections/accounts/${officerId}`, { date: day }, { refetchOnWindowFocus: false });
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return <AccountForm key={data.account?.updatedAt ?? 'new'} data={data} refetch={refetch} onDone={onDone} />;
}

function AccountForm({ data, refetch, onDone }) {
  const { user } = useAuth();
  const { account, receipts, others } = data;
  const [declared, setDeclared] = useState(() => Object.fromEntries(METHODS.map(([m]) => [m, account ? moneyPlain(account.lines.find((l) => l.method === m)?.declared ?? 0) : ''])));
  const [include, setInclude] = useState(() => account?.includedIds ?? []);
  const [notes, setNotes] = useState(account?.notes ?? '');

  const items = [...receipts, ...others.filter((o) => include.includes(o.repaymentId))];
  const total = (list) => list.reduce((a, r) => a + r.amount, 0);
  const lines = METHODS.map(([method, label]) => {
    const recorded = total(items.filter((r) => r.method === method));
    const typed = declared[method].trim();
    const handed = typed === '' ? (recorded ? null : 0) : AMOUNT.test(plain(typed)) ? toMinor(plain(typed)) : null;
    return { method, label, recorded, handed, valid: handed != null };
  });
  const recorded = total(items);
  const complete = lines.every((l) => l.valid);
  const handedOver = lines.reduce((a, l) => a + (l.valid ? l.handed : 0), 0);
  const agrees = complete && lines.every((l) => l.handed === l.recorded);
  const own = data.officer.id === user.id;

  const save = useAction(
    () => api.put(`/collections/accounts/${data.officer.id}`, {
      date: data.date,
      declared: Object.fromEntries(lines.map((l) => [l.method, plain(declared[l.method]) || '0'])),
      include: items.filter((r) => others.includes(r)).map((r) => r.repaymentId),
      recordedSeen: recorded,
      notes: notes || null,
    }),
    { success: `${data.officer.name}'s account saved`, invalidate: ['collection-accounts', 'collection-account', 'collection-missing', 'shortages', 'overages'], onSuccess: onDone, onError: (e) => e.code === 'RECORDS_CHANGED' && refetch() },
  );

  const receiptColumns = [
    { key: 'customer', label: 'Customer', primary: true, render: (r) => r.customer },
    { key: 'receiptNo', label: 'Receipt / account', render: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
    { key: 'for', label: 'For', render: (r) => (r.loanId ? <Link to={`/loans/${r.loanId}`} className="font-mono text-xs text-brand-600 hover:underline">{r.loanNo}</Link> : humanize(r.kind)) },
    { key: 'method', label: 'Method', render: (r) => <span className="text-xs">{humanize(r.method)}{r.reference && <span className="block text-slate-500">{r.reference}</span>}</span> },
    { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => money(r.amount) },
  ];

  return (
    <div className="space-y-5">
      {account && (
        <p className="text-sm text-slate-600">
          Taken by {account.taker?.name} on {dateTime(account.updatedAt)}: {money(account.declared)} against {money(account.recorded)} recorded. <AccountBadge status={account.status} />
        </p>
      )}
      {data.changed && <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-800">Receipts for this day were added, reversed or changed after the account was taken. The figures below are the latest: check and save again.</p>}

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full divide-y divide-slate-100">
          <thead className="bg-slate-50/70"><tr><th className="th">Method</th><th className="th text-right">Recorded</th><th className="th text-right">Handed over (GH₵)</th><th className="th text-right">Difference</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l) => (
              <tr key={l.method}>
                <td className="td">{l.label}</td>
                <td className="td num">{money(l.recorded)}</td>
                <td className="td text-right"><Input aria-label={`${l.label} handed over`} inputMode="decimal" className="ml-auto w-28 text-right" value={declared[l.method]} onChange={(e) => setDeclared({ ...declared, [l.method]: e.target.value })} placeholder={l.recorded ? '' : '0.00'} disabled={own} /></td>
                <td className="td num">{l.valid ? <Difference v={l.handed - l.recorded} /> : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
            <tr><td className="td">Total</td><td className="td num">{money(recorded)}</td><td className="td num">{money(handedOver)}</td><td className="td num">{complete ? <Difference v={handedOver - recorded} /> : '—'}</td></tr>
          </tfoot>
        </table>
      </div>

      {own ? <p className="text-sm text-slate-600">Someone else must take your account.</p> : (
        <>
          {complete && (() => {
            const cash = lines.find((l) => l.method === 'CASH');
            const short = Math.max(0, recorded - handedOver, cash.recorded - cash.handed);
            const over = short + handedOver - recorded;
            return (
              <>
                {short > 0 && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{money(short)} short{short > recorded - handedOver ? ' in cash' : ''} goes on the shortage register as money {data.officer.name} owes, until it is paid back or written off (Shortages tab).</p>}
                {over > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{money(over)} over goes on the overage register (Overages tab). It is usually a payment that was never entered: post it to the customer&apos;s loan and take this account again.</p>}
              </>
            );
          })()}
          <Field label={complete && !agrees ? 'Notes * (explain the difference)' : 'Notes'}><Textarea value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. GH₵ 20 short, to be paid tomorrow" /></Field>
          <div className="flex justify-end"><Button disabled={!complete || (!agrees && !notes.trim())} loading={save.isPending} onClick={() => save.mutate()}>{account ? 'Save changes' : 'Save account'}</Button></div>
        </>
      )}

      <section>
        <h4 className="mb-2 text-sm font-semibold text-slate-900">Recorded by {data.officer.name} ({receipts.length})</h4>
        <div className="overflow-hidden rounded-lg border border-slate-200"><Table dense rowKey="key" rows={receipts} columns={receiptColumns} empty={<p className="py-6 text-center text-sm text-slate-500">Nothing recorded for this day.</p>} /></div>
      </section>
      {others.length > 0 && (
        <section>
          <h4 className="text-sm font-semibold text-slate-900">Entered by office staff for this officer's customers ({others.length})</h4>
          <p className="mb-2 text-sm text-slate-500">Tick the payments the officer collected. Leave the ones customers paid at the office.</p>
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <Table
              dense
              rowKey="key"
              rows={others}
              columns={[
                { key: 'sel', label: '', render: (r) => <input type="checkbox" className="size-4" aria-label={`Collected by the officer: ${r.receiptNo}`} disabled={own} checked={include.includes(r.repaymentId)} onChange={(e) => setInclude(e.target.checked ? [...include, r.repaymentId] : include.filter((x) => x !== r.repaymentId))} /> },
                ...receiptColumns,
                { key: 'by', label: 'Entered by', render: (r) => <span className="text-xs">{r.recordedBy ?? '—'}</span> },
              ]}
            />
          </div>
        </section>
      )}
    </div>
  );
}

// --- Missed days -----------------------------------------------------------------------------------------------
function Missed({ q, onOpen }) {
  const { user } = useAuth();
  const { data, isLoading, error } = q;
  if (error) return <ErrorBox error={error} />;
  if (isLoading || !data) return <Loading />;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Days not accounted for" value={data.rows.length} tone={data.rows.length ? 'red' : 'green'} sub="last 31 days, to yesterday" />
        <Stat label="Loan officers" value={data.officers} />
        <Stat label="Money not accounted for" value={money(data.total)} tone={data.total ? 'red' : undefined} />
        <Stat label="Oldest" value={data.oldest ? date(data.oldest) : '—'} sub={data.block ? `Collecting stops after ${data.block.afterDays} day${data.block.afterDays === 1 ? '' : 's'}` : 'No block on collecting'} />
      </div>
      <Card title="Days a loan officer took money and nobody took the account" bodyClassName="p-0">
        <Table
          rowKey="key"
          rows={data.rows.map((r) => ({ ...r, key: `${r.officerId}-${r.date}` }))}
          columns={[
            { key: 'date', label: 'Day', render: (r) => date(r.date) },
            { key: 'officer', label: 'Officer', primary: true, render: (r) => <span className="font-medium text-slate-900">{r.officer}</span> },
            companyWide(user) && { key: 'branch', label: 'Branch', render: (r) => r.branch ?? '—' },
            { key: 'receipts', label: 'Receipts', align: 'right' },
            { key: 'recorded', label: 'Recorded', align: 'right', emphasis: true, render: (r) => money(r.recorded) },
            { key: 'a', label: '', align: 'right', render: (r) => <Button size="sm" icon={ClipboardCheck} onClick={() => onOpen({ officerId: r.officerId, officer: r.officer, date: r.date })}>Take account</Button> },
          ].filter(Boolean)}
          empty={<p className="py-10 text-center text-sm text-slate-500">Every day with collections has been accounted for.</p>}
        />
      </Card>
    </>
  );
}

// --- Shortage register -----------------------------------------------------------------------------------------
const SHORTAGE = { OPEN: ['red', 'Owed'], IN_PAYROLL: ['amber', 'In draft payroll'], CLEARED: ['green', 'Paid back'], WAIVED: ['slate', 'Written off'], CANCELLED: ['slate', 'Cancelled'] };
const ShortageBadge = ({ status }) => <Badge tone={SHORTAGE[status]?.[0]}>{SHORTAGE[status]?.[1] ?? status}</Badge>;

function Shortages() {
  const { user } = useAuth();
  const officers = useOfficers();
  const [f, setF] = useState({ officerId: '', status: 'OWED' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const set = (k) => (e) => { setPage(1); setF((x) => ({ ...x, [k]: e.target.value })); };
  const list = useList('shortages', '/collections/shortages', { page, officerId: f.officerId || undefined, status: f.status || undefined });
  const d = list.data?.data;
  return (
    <>
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Loan officer"><Select className="w-48" value={f.officerId} onChange={set('officerId')} placeholder="All officers" options={toOptions(officers.data)} /></Field>
          <Field label="Show"><Select className="w-44" value={f.status} onChange={set('status')} options={[{ value: 'OWED', label: 'Still owed' }, { value: '', label: 'All' }, { value: 'CLEARED', label: 'Paid back' }, { value: 'WAIVED', label: 'Written off' }]} /></Field>
        </div>
      </Card>
      {list.error ? <ErrorBox error={list.error} /> : !d ? <Loading /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Owed by officers" value={money(d.totals.owed)} tone={d.totals.owed ? 'red' : 'green'} />
            <Stat label="Short in all" value={money(d.totals.short)} />
            <Stat label="Paid back" value={money(d.totals.recovered)} tone="green" />
            <Stat label="Written off" value={money(d.totals.waived)} />
          </div>
          <Card title="By loan officer" className="mb-4" bodyClassName="p-0">
            <Table
              rowKey="officerId"
              rows={d.officers}
              columns={[
                { key: 'officer', label: 'Officer', primary: true, render: (r) => <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => { setPage(1); setF({ officerId: String(r.officerId), status: '' }); }}>{r.officer}</button> },
                companyWide(user) && { key: 'branch', label: 'Branch', render: (r) => r.branch ?? '—' },
                { key: 'count', label: 'Short days', align: 'right' },
                { key: 'short', label: 'Short', align: 'right', render: (r) => money(r.short) },
                { key: 'recovered', label: 'Paid back', align: 'right', render: (r) => money(r.recovered) },
                { key: 'waived', label: 'Written off', align: 'right', render: (r) => money(r.waived) },
                { key: 'owed', label: 'Owed', align: 'right', emphasis: true, render: (r) => (r.owed ? <span className="font-semibold text-rose-600">{money(r.owed)}</span> : 'Nil') },
                { key: 'lastDate', label: 'Last short', hideOnMobile: true, render: (r) => date(r.lastDate) },
              ].filter(Boolean)}
              empty={<p className="py-8 text-center text-sm text-slate-500">No shortages.</p>}
            />
          </Card>
          <Card title="Shortages" bodyClassName="p-0">
            <Table
              rows={d.rows}
              startIndex={pageStart(list.data?.meta)}
              columns={[
                { key: 'date', label: 'Day', render: (r) => date(r.date) },
                { key: 'officer', label: 'Officer', primary: true, render: (r) => r.officer?.name },
                { key: 'amount', label: 'Short', align: 'right', render: (r) => money(r.amount) },
                { key: 'recovered', label: 'Paid back', align: 'right', render: (r) => money(r.recovered) },
                { key: 'owed', label: 'Owed', align: 'right', emphasis: true, render: (r) => money(r.owed) },
                { key: 'status', label: 'Status', render: (r) => <span className="inline-flex flex-wrap gap-1"><ShortageBadge status={r.status} />{r.fromPay && r.owed > 0 && <Badge tone="blue">From pay</Badge>}</span> },
                { key: 'notes', label: 'Account notes', hideOnMobile: true, render: (r) => <span className="text-xs">{r.account?.notes ?? '—'}</span> },
                { key: 'a', label: '', align: 'right', render: (r) => <Button size="sm" variant={r.status === 'OPEN' ? 'primary' : 'secondary'} onClick={() => setOpen(r.id)}>Open</Button> },
              ]}
              empty={<p className="py-10 text-center text-sm text-slate-500">No shortages match.</p>}
            />
            <Pagination meta={list.data?.meta} onPage={setPage} />
          </Card>
        </>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} wide title="Shortage">
        {open && <ShortageDetail id={open} />}
      </Modal>
    </>
  );
}

const RECOVERY = [['CASH', 'Cash'], ['MOBILE_MONEY', 'Mobile money'], ['BANK_TRANSFER', 'Bank transfer']];

function ShortageDetail({ id }) {
  const { user } = useAuth();
  const { data: s, error } = useApi('shortage', `/collections/shortages/${id}`);
  const banks = useBankAccounts();
  const [pay, setPay] = useState({ amount: '', method: 'CASH', date: todayIso(), reference: '', bankAccountId: '' });
  const [reason, setReason] = useState('');
  const inv = ['shortage', 'shortages'];
  const recover = useAction(() => api.post(`/collections/shortages/${id}/recover`, { amount: plain(pay.amount), method: pay.method, date: pay.date, reference: pay.reference || null, bankAccountId: pay.method === 'BANK_TRANSFER' && pay.bankAccountId ? Number(pay.bankAccountId) : null }), { success: 'Payment recorded', invalidate: inv, onSuccess: () => setPay((p) => ({ ...p, amount: '', reference: '' })) });
  const waive = useAction(() => api.post(`/collections/shortages/${id}/waive`, { reason }), { success: 'Written off', invalidate: inv });
  const fromPay = useAction((v) => api.put(`/collections/shortages/${id}/from-pay`, { fromPay: v }), { success: 'Saved', invalidate: inv });
  if (error) return <ErrorBox error={error} />;
  if (!s) return <Loading />;
  const own = s.officerId === user.id;
  const open = s.status === 'OPEN' && !own;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <span className="font-semibold text-slate-900">{s.officer?.name}</span>
        <span>· short on {date(s.date)}{s.branch ? ` · ${s.branch.name}` : ''}</span>
        <ShortageBadge status={s.status} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Short" value={money(s.amount)} />
        <Stat label="Paid back" value={money(s.recovered)} tone="green" />
        <Stat label="Written off" value={money(s.waived)} />
        <Stat label="Owed" value={money(s.owed)} tone={s.owed ? 'red' : 'green'} />
      </div>
      {s.account && <p className="text-sm text-slate-600">Account: {money(s.account.declared)} handed over against {money(s.account.recorded)} recorded.{s.account.notes ? ` “${s.account.notes}”` : ''}</p>}
      {s.status === 'IN_PAYROLL' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Being taken from a draft payroll. Approving the payroll clears it; discarding the payroll makes it owed again.</p>}
      {own && s.owed > 0 && <p className="text-sm text-slate-600">Someone else must deal with your own shortage.</p>}

      {open && (
        <section className="rounded-xl p-4 ring-1 ring-slate-200">
          <h4 className="mb-3 text-sm font-semibold text-slate-900">Record money paid back</h4>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Amount (GH₵)"><Input inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} placeholder={moneyPlain(s.owed)} /></Field>
            <Field label="Method"><Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} options={RECOVERY.map(([value, label]) => ({ value, label }))} /></Field>
            <Field label="Date"><Input type="date" max={todayIso()} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
            <Field label="Reference"><Input value={pay.reference} maxLength={100} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
            {pay.method === 'BANK_TRANSFER' && <div className="sm:col-span-2"><Field label="Into bank account"><Select value={pay.bankAccountId} onChange={(e) => setPay({ ...pay, bankAccountId: e.target.value })} placeholder="Receipts clearing" options={toOptions(banks.data, bankLabel)} /></Field></div>}
          </div>
          <p className="mt-2 text-xs text-slate-500">Booked: Dr {pay.method === 'CASH' ? 'branch cash' : pay.method === 'MOBILE_MONEY' ? 'MoMo' : 'bank'}, Cr Cash shortages and overages (5110).</p>
          <div className="mt-3 flex justify-end"><Button disabled={!AMOUNT.test(plain(pay.amount))} loading={recover.isPending} onClick={() => recover.mutate()}>Record payment</Button></div>
        </section>
      )}
      {open && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl p-4 ring-1 ring-slate-200">
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={s.fromPay} disabled={fromPay.isPending} onChange={(e) => fromPay.mutate(e.target.checked)} /><span>Take it from the officer&apos;s pay<span className="block text-xs text-slate-500">Only with the officer&apos;s written agreement. The next payroll deducts what is owed (never more than leaves the net pay at zero; the rest waits for the following month). The officer&apos;s user account must be linked to their employee record.</span></span></label>
          </div>
          <div className="rounded-xl p-4 ring-1 ring-slate-200">
            <Field label="Write off what is owed (reason)"><Textarea rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Robbery, police report no. …" /></Field>
            <div className="mt-2 flex justify-end"><Button variant="secondary" disabled={reason.trim().length < 5} loading={waive.isPending} onClick={() => waive.mutate()}>Write off {money(s.owed)}</Button></div>
          </div>
        </section>
      )}

      <section>
        <h4 className="mb-2 text-sm font-semibold text-slate-900">Paid back and written off</h4>
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <Table
            dense
            rows={s.recoveries}
            columns={[
              { key: 'date', label: 'Date', render: (r) => date(r.date) },
              { key: 'method', label: 'How', primary: true, render: (r) => (r.method === 'WAIVER' ? 'Written off' : r.method === 'PAYROLL' ? 'From pay' : humanize(r.method)) },
              { key: 'reference', label: 'Reference / reason', render: (r) => <span className="text-xs">{r.reference ?? r.notes ?? '—'}</span> },
              { key: 'by', label: 'By', hideOnMobile: true, render: (r) => <span className="text-xs">{r.recorder?.name ?? '—'}</span> },
              { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (r) => money(r.amount) },
            ]}
            empty={<p className="py-6 text-center text-sm text-slate-500">Nothing yet.</p>}
          />
        </div>
      </section>
    </div>
  );
}

// --- Dashboard warnings ------------------------------------------------------------------------------------------
/** For people who take daily accounts: days loan officers have not accounted for. */
export function AccountsBanner() {
  const { can } = useAuth();
  const { data } = useApi('collection-missing', '/collections/accounts/missing', undefined, { enabled: can('collections.account'), staleTime: 5 * 60_000 });
  if (!data?.rows.length) return null;
  const days = data.rows.length;
  return (
    <Link to="/collections/accounts?tab=missed" className="mb-4 flex items-start gap-3 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-900 ring-1 ring-rose-200">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>
        {days} day{days === 1 ? '' : 's'} of collections by {data.officers} loan officer{data.officers === 1 ? '' : 's'} ({money(data.total)}) not accounted for, the oldest {date(data.oldest)}.{' '}
        <span className="font-semibold underline">Take the accounts</span>
      </span>
    </Link>
  );
}

/** For a loan officer: their own days still to account for, and whether collecting is stopped. */
export function MyAccountsBanner() {
  const { user } = useAuth();
  const { data } = useApi('my-accounts', '/collections/accounts/mine', undefined, { enabled: portfolioOnly(user), staleTime: 5 * 60_000 });
  const older = (data?.open ?? []).filter((r) => r.date < todayIso());
  if (!data?.blockedBy && !older.length) return null;
  return (
    <div className={`mb-4 flex items-start gap-3 rounded-lg px-4 py-3 text-sm ring-1 ${data.blockedBy ? 'bg-rose-50 text-rose-900 ring-rose-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
      {data.blockedBy ? <Lock className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
      <span>
        {data.blockedBy
          ? `You can't take payments until your collections of ${date(data.blockedBy)} are accounted for. Hand them over to your branch manager.`
          : `Your collections of ${older.map((r) => date(r.date)).join(', ')} have not been accounted for yet. Hand them over to your branch manager.`}
      </span>
    </div>
  );
}

// --- Overage register ------------------------------------------------------------------------------------------
const OVERAGE = { OPEN: ['amber', 'Unresolved'], KEEP_PENDING: ['violet', 'Keep: awaiting approval'], CLEARED: ['green', 'Accounted for'], REFUNDED: ['blue', 'Refunded'], KEPT: ['slate', 'Kept as income'], CANCELLED: ['slate', 'Cancelled'] };
const OverageBadge = ({ status }) => <Badge tone={OVERAGE[status]?.[0]}>{OVERAGE[status]?.[1] ?? status}</Badge>;

function Overages() {
  const { user } = useAuth();
  const officers = useOfficers();
  const [f, setF] = useState({ officerId: '', status: 'UNRESOLVED' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const set = (k) => (e) => { setPage(1); setF((x) => ({ ...x, [k]: e.target.value })); };
  const list = useList('overages', '/collections/overages', { page, officerId: f.officerId || undefined, status: f.status || undefined });
  const d = list.data?.data;
  return (
    <>
      <p className="mb-4 text-sm text-slate-600">More handed over than recorded is almost always a payment that was never entered, so the customer&apos;s loan still shows it unpaid. Find the customer, post the payment, then take the day&apos;s account again: the overage clears. An overage never makes up for a shortage.</p>
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Loan officer"><Select className="w-48" value={f.officerId} onChange={set('officerId')} placeholder="All officers" options={toOptions(officers.data)} /></Field>
          <Field label="Show"><Select className="w-52" value={f.status} onChange={set('status')} options={[{ value: 'UNRESOLVED', label: 'Unresolved' }, { value: 'KEEP_PENDING', label: 'Awaiting approval to keep' }, { value: '', label: 'All' }, { value: 'CLEARED', label: 'Accounted for' }, { value: 'REFUNDED', label: 'Refunded' }, { value: 'KEPT', label: 'Kept as income' }]} /></Field>
        </div>
      </Card>
      {list.error ? <ErrorBox error={list.error} /> : !d ? <Loading /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Unresolved" value={money(d.totals.unresolved)} tone={d.totals.unresolved ? 'red' : 'green'} sub={d.pendingKeep ? `${d.pendingKeep} awaiting approval to keep` : undefined} />
            <Stat label="Over (still on the register)" value={money(d.totals.over)} />
            <Stat label="Refunded" value={money(d.totals.refunded)} />
            <Stat label="Kept as income" value={money(d.totals.kept)} />
          </div>
          <Card title="By loan officer" className="mb-4" bodyClassName="p-0">
            <Table
              rowKey="officerId"
              rows={d.officers}
              columns={[
                { key: 'officer', label: 'Officer', primary: true, render: (r) => <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => { setPage(1); setF({ officerId: String(r.officerId), status: '' }); }}>{r.officer}</button> },
                companyWide(user) && { key: 'branch', label: 'Branch', render: (r) => r.branch ?? '—' },
                { key: 'count', label: 'Days over', align: 'right' },
                { key: 'over', label: 'Over', align: 'right', render: (r) => money(r.over) },
                { key: 'refunded', label: 'Refunded', align: 'right', render: (r) => money(r.refunded) },
                { key: 'kept', label: 'Kept', align: 'right', render: (r) => money(r.kept) },
                { key: 'unresolved', label: 'Unresolved', align: 'right', emphasis: true, render: (r) => (r.unresolved ? <span className="font-semibold text-amber-700">{money(r.unresolved)}</span> : 'Nil') },
                { key: 'lastDate', label: 'Last over', hideOnMobile: true, render: (r) => date(r.lastDate) },
              ].filter(Boolean)}
              empty={<p className="py-8 text-center text-sm text-slate-500">No overages.</p>}
            />
          </Card>
          <Card title="Overages" bodyClassName="p-0">
            <Table
              rows={d.rows}
              startIndex={pageStart(list.data?.meta)}
              columns={[
                { key: 'date', label: 'Day', render: (r) => date(r.date) },
                { key: 'officer', label: 'Officer', primary: true, render: (r) => r.officer?.name },
                { key: 'amount', label: 'Over', align: 'right', render: (r) => money(r.amount) },
                { key: 'unresolved', label: 'Unresolved', align: 'right', emphasis: true, render: (r) => money(r.unresolved) },
                { key: 'status', label: 'Status', render: (r) => <OverageBadge status={r.status} /> },
                { key: 'notes', label: 'Account notes', hideOnMobile: true, render: (r) => <span className="text-xs">{r.account?.notes ?? '—'}</span> },
                { key: 'a', label: '', align: 'right', render: (r) => <Button size="sm" variant={r.status === 'OPEN' || r.status === 'KEEP_PENDING' ? 'primary' : 'secondary'} onClick={() => setOpen(r.id)}>Open</Button> },
              ]}
              empty={<p className="py-10 text-center text-sm text-slate-500">No overages match.</p>}
            />
            <Pagination meta={list.data?.meta} onPage={setPage} />
          </Card>
        </>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} wide title="Overage">
        {open && <OverageDetail id={open} />}
      </Modal>
    </>
  );
}

const HISTORY = { REFUND: 'Refunded', KEEP_REQUEST: 'Asked to keep as income', KEEP: 'Kept as income (approved)', REJECT: 'Keeping rejected' };

function OverageDetail({ id }) {
  const { user } = useAuth();
  const { data: o, error } = useApi('overage', `/collections/overages/${id}`);
  const banks = useBankAccounts();
  const [pay, setPay] = useState({ amount: '', method: 'CASH', date: todayIso(), reference: '', bankAccountId: '' });
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const inv = ['overage', 'overages'];
  const refund = useAction(() => api.post(`/collections/overages/${id}/refund`, { amount: plain(pay.amount), method: pay.method, date: pay.date, reference: pay.reference || null, bankAccountId: pay.method === 'BANK_TRANSFER' && pay.bankAccountId ? Number(pay.bankAccountId) : null }), { success: 'Refund recorded', invalidate: inv, onSuccess: () => setPay((p) => ({ ...p, amount: '', reference: '' })) });
  const keep = useAction(() => api.post(`/collections/overages/${id}/keep`, { reason }), { success: 'Sent for approval', invalidate: inv });
  const decide = useAction((approve) => api.post(`/collections/overages/${id}/keep/decide`, { approve, notes: notes || null }), { success: 'Saved', invalidate: inv });
  if (error) return <ErrorBox error={error} />;
  if (!o) return <Loading />;
  const own = o.officerId === user.id;
  const open = o.status === 'OPEN' && !own;
  const mayDecide = o.status === 'KEEP_PENDING' && !own && o.keepRequestedBy !== user.id;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <span className="font-semibold text-slate-900">{o.officer?.name}</span>
        <span>· over on {date(o.date)}{o.branch ? ` · ${o.branch.name}` : ''}</span>
        <OverageBadge status={o.status} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Over" value={money(o.amount)} />
        <Stat label="Refunded" value={money(o.refunded)} />
        <Stat label="Kept" value={money(o.kept)} />
        <Stat label="Unresolved" value={money(o.unresolved)} tone={o.unresolved ? 'red' : 'green'} />
      </div>
      {o.account && <p className="text-sm text-slate-600">Account: {money(o.account.declared)} handed over against {money(o.account.recorded)} recorded.{o.account.notes ? ` “${o.account.notes}”` : ''}</p>}
      {o.unresolved > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">First look for the customer who paid: ask the officer, check customers who called about a missing receipt, and customers due that day. Post the payment with the day&apos;s date, then take the account for {date(o.date)} again on the By day tab.</p>}
      {own && o.unresolved > 0 && <p className="text-sm text-slate-600">Someone else must deal with your own overage.</p>}

      {open && (
        <section className="rounded-xl p-4 ring-1 ring-slate-200">
          <h4 className="mb-3 text-sm font-semibold text-slate-900">Refund it</h4>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Amount (GH₵)"><Input inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} placeholder={moneyPlain(o.unresolved)} /></Field>
            <Field label="Method"><Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} options={RECOVERY.map(([value, label]) => ({ value, label }))} /></Field>
            <Field label="Date"><Input type="date" max={todayIso()} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
            <Field label="Paid to / reference"><Input value={pay.reference} maxLength={100} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
            {pay.method === 'BANK_TRANSFER' && <div className="sm:col-span-2"><Field label="From bank account"><Select value={pay.bankAccountId} onChange={(e) => setPay({ ...pay, bankAccountId: e.target.value })} placeholder="Receipts clearing" options={toOptions(banks.data, bankLabel)} /></Field></div>}
          </div>
          <p className="mt-2 text-xs text-slate-500">Booked: Dr Cash shortages and overages (5110), Cr {pay.method === 'CASH' ? 'branch cash' : pay.method === 'MOBILE_MONEY' ? 'MoMo' : 'bank'}.</p>
          <div className="mt-3 flex justify-end"><Button disabled={!AMOUNT.test(plain(pay.amount))} loading={refund.isPending} onClick={() => refund.mutate()}>Record refund</Button></div>
        </section>
      )}
      {open && (
        <section className="rounded-xl p-4 ring-1 ring-slate-200">
          <Field label={`Keep ${money(o.unresolved)} as income (reason)`} hint="Only when nobody can be found who paid it. Someone else must approve."><Textarea rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. No customer came forward in 30 days" /></Field>
          <div className="mt-2 flex justify-end"><Button variant="secondary" disabled={reason.trim().length < 5} loading={keep.isPending} onClick={() => keep.mutate()}>Ask to keep it</Button></div>
        </section>
      )}
      {o.status === 'KEEP_PENDING' && (
        <section className="rounded-xl bg-violet-50 p-4 ring-1 ring-violet-200">
          <p className="text-sm text-violet-900">{o.keepRequester?.name ?? 'Someone'} asked to keep {money(o.unresolved)} as income: “{o.keepReason}”.</p>
          {mayDecide ? (
            <>
              <div className="mt-3"><Field label="Notes"><Input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></Field></div>
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="secondary" loading={decide.isPending} onClick={() => decide.mutate(false)}>Reject</Button>
                <Button loading={decide.isPending} onClick={() => decide.mutate(true)}>Approve: keep as income</Button>
              </div>
            </>
          ) : <p className="mt-1 text-xs text-violet-800">Someone other than the person who asked must approve or reject it.</p>}
        </section>
      )}

      <section>
        <h4 className="mb-2 text-sm font-semibold text-slate-900">What has been done</h4>
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <Table
            dense
            rows={(o.history ?? []).map((h, i) => ({ ...h, id: i }))}
            columns={[
              { key: 'at', label: 'When', render: (h) => dateTime(h.at) },
              { key: 'type', label: 'What', primary: true, render: (h) => `${HISTORY[h.type] ?? h.type}${h.method ? ` (${humanize(h.method)})` : ''}` },
              { key: 'notes', label: 'Reference / reason', render: (h) => <span className="text-xs">{h.reference ?? h.notes ?? '—'}</span> },
              { key: 'by', label: 'By', hideOnMobile: true, render: (h) => <span className="text-xs">{h.byName ?? '—'}</span> },
              { key: 'amount', label: 'Amount', align: 'right', render: (h) => (h.amount ? money(h.amount) : '—') },
            ]}
            empty={<p className="py-6 text-center text-sm text-slate-500">Nothing yet.</p>}
          />
        </div>
      </section>
    </div>
  );
}
