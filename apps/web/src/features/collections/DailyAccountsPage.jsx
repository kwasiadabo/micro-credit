import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { companyWide } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, useOfficers, toOptions } from '../../lib/lookups.js';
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
  const [tab, setTab] = useState('day');
  const [open, setOpen] = useState(null); // { officerId, officer, date }
  return (
    <>
      <PageHeader title="Daily accounts" subtitle="Each loan officer hands over the day's collections. Enter what they bring and it is checked against what was recorded." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'day', label: 'By day' }, { value: 'past', label: 'Past accounts' }]} />
      {tab === 'day' ? <Day onOpen={setOpen} /> : <Past onOpen={setOpen} />}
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
    { success: `${data.officer.name}'s account saved`, invalidate: ['collection-accounts', 'collection-account'], onSuccess: onDone, onError: (e) => e.code === 'RECORDS_CHANGED' && refetch() },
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
