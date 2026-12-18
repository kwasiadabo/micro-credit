import { useEffect, useState } from 'react';
import { CLASS_NAMES, PAR_BUCKETS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, money, moneyPlain, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table } from '../../components/ui.jsx';
import { useBookStatus } from './common.jsx';

const inv = ['book-status', 'provision', 'accounting-dashboard', 'gl-accounts', 'journals', 'report'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function lastYearEnd(startMonth) {
  const t = todayIso();
  const [y, m] = t.split('-').map(Number);
  const fyStartYear = m >= startMonth ? y : y - 1; // the current year started then; the previous one ended the day before
  const d = new Date(Date.UTC(fyStartYear, startMonth - 1, 0));
  return d.toISOString().slice(0, 10);
}

function SettingsCard({ status, provision, manage }) {
  const [f, setF] = useState(null);
  useEffect(() => {
    if (status && provision) setF({ financialYearStartMonth: String(status.financialYearStartMonth ?? 1), voucherApprovalLimit: moneyPlain(status.voucherApprovalLimit), rates: Object.fromEntries(PAR_BUCKETS.map((b) => [b.key, String(provision.rates[b.key])])), days: Object.fromEntries(Object.entries(provision.classificationDays ?? {}).map(([k, v]) => [k, String(v)])) });
  }, [status, provision]);
  const save = useAction(
    () => api.put('/accounting/settings', { financialYearStartMonth: Number(f.financialYearStartMonth), voucherApprovalLimit: f.voucherApprovalLimit, provisionRates: Object.fromEntries(Object.entries(f.rates).map(([k, v]) => [k, Number(v)])), classificationDays: Object.fromEntries(Object.entries(f.days).map(([k, v]) => [k, Number(v)])) }),
    { success: 'Book-keeping settings saved', invalidate: inv },
  );
  if (!f) return null;
  return (
    <Card title="Settings" actions={manage && <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Financial year starts in"><Select disabled={!manage} value={f.financialYearStartMonth} onChange={(e) => setF({ ...f, financialYearStartMonth: e.target.value })} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} /></Field>
        <Field label="Vouchers above this need approval (GH₵)"><Input disabled={!manage} inputMode="decimal" value={f.voucherApprovalLimit} onChange={(e) => setF({ ...f, voucherApprovalLimit: e.target.value })} /></Field>
      </div>
      <p className="mt-4 mb-2 text-sm font-medium text-slate-700">Loan classes: first day past due of each</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.keys(CLASS_NAMES).filter((k) => k !== 'CURRENT').map((k) => (
          <Field key={k} label={CLASS_NAMES[k]}><Input disabled={!manage} inputMode="numeric" value={f.days[k] ?? ''} onChange={(e) => setF({ ...f, days: { ...f.days, [k]: e.target.value } })} /></Field>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">Defaults: OLEM from day 1, substandard 31, doubtful 61, loss 91 (Bank of Ghana). Used for the loan classification report and the provision.</p>
      <p className="mt-4 mb-2 text-sm font-medium text-slate-700">Provision rates (% of principal outstanding)</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(provision.buckets ?? PAR_BUCKETS).map((b) => (
          <Field key={b.key} label={b.label}><Input disabled={!manage} inputMode="decimal" value={f.rates[b.key]} onChange={(e) => setF({ ...f, rates: { ...f.rates, [b.key]: e.target.value } })} /></Field>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">Defaults: 1%, 5%, 25%, 50%, 100%. Check them against the current Bank of Ghana guidance for your licence tier.</p>
    </Card>
  );
}

export default function CloseBooksPage() {
  const { can, user } = useAuth();
  const manage = can('accounting.manage');
  const status = useBookStatus();
  const provision = useApi('provision', '/accounting/provision');
  const [through, setThrough] = useState('');
  const [confirm, setConfirm] = useState(null);
  const run = useAction(() => api.post('/accounting/provision'), { success: (r) => `Provision posted (${r.journal.journalNo})`, invalidate: inv });
  const close = useAction((body) => api.post('/accounting/close', body), { success: (r) => (r.booksClosedThrough ? `Books closed through ${date(r.booksClosedThrough)}` : 'All periods re-opened'), invalidate: inv, onSuccess: () => setConfirm(null) });
  const yearEnd = useAction((end) => api.post('/accounting/year-end', { yearEnd: end }), { success: (r) => `Year closed: ${money(r.profit)} moved to retained earnings`, invalidate: inv, onSuccess: () => setConfirm(null) });

  if (status.isLoading || provision.isLoading) return <Loading />;
  const s = status.data;
  const p = provision.data;
  const ye = lastYearEnd(s.financialYearStartMonth || 1);

  return (
    <>
      <PageHeader title="Month-end & year-end" subtitle="Provision for loan losses, lock finished periods, and close the financial year." />
      {!s.booksOpenedDate ? (
        <Card><p className="text-sm text-slate-500">Open the books first (Accounting → Enter opening balances).</p></Card>
      ) : (
        <div className="space-y-5">
          <Card
            title="Loan loss provision"
            bodyClassName="p-0"
            actions={manage && <Button size="sm" disabled={!p.totals.adjustment} loading={run.isPending} onClick={() => run.mutate()}>{p.totals.adjustment ? `Post adjustment ${money(p.totals.adjustment)}` : 'Up to date'}</Button>}
          >
            <Table
              dense
              numbered={false}
              rows={p.branches.map((b) => ({ ...b, id: b.branchId ?? 0 }))}
              columns={[
                { key: 'branch', label: 'Branch', primary: true, render: (b) => b.branch ?? 'Company' },
                ...PAR_BUCKETS.map((bk) => ({ key: bk.key, label: `${CLASS_NAMES[bk.key]} · ${p.rates[bk.key]}%`, align: 'right', hideOnMobile: true, render: (b) => <span title={`Principal ${money(b.buckets[bk.key].principal)}`}>{money(b.buckets[bk.key].required)}</span> })),
                { key: 'required', label: 'Required', align: 'right', emphasis: true, render: (b) => money(b.required) },
                { key: 'current', label: 'Held', align: 'right', render: (b) => money(b.current) },
                { key: 'adj', label: 'Adjustment', align: 'right', render: (b) => <span className={b.adjustment ? 'font-semibold' : 'text-slate-400'}>{money(b.adjustment)}</span> },
              ]}
              footer={<tr><td className="td">Total</td>{PAR_BUCKETS.map((b) => <td key={b.key} className="td num hidden lg:table-cell" />)}<td className="td num">{money(p.totals.required)}</td><td className="td num">{money(p.totals.current)}</td><td className="td num">{money(p.totals.adjustment)}</td></tr>}
              empty={<p className="py-8 text-center text-sm text-slate-500">No active loans.</p>}
            />
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Run at each month-end after the end-of-day job. An increase is charged to Loan loss provision expense; a decrease releases it. Write-offs are charged against the allowance.</p>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Close a period">
              <p className="mb-3 text-sm text-slate-600">
                {s.booksClosedThrough ? <>The books are closed through <strong>{date(s.booksClosedThrough)}</strong>.</> : 'No period is closed yet.'} Once closed, no voucher or journal can be dated in it; loan and collateral transactions dated there are posted on the first open day.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Close through"><Input type="date" min={s.booksOpenedDate} max={todayIso()} value={through} onChange={(e) => setThrough(e.target.value)} /></Field>
                {manage && <Button disabled={!through} onClick={() => setConfirm({ kind: 'close' })}>Close</Button>}
                {can('accounting.reopen') && s.booksClosedThrough && <Button variant="ghost" onClick={() => setConfirm({ kind: 'reopen' })}>Re-open all</Button>}
              </div>
            </Card>
            <Card title="Year-end">
              <p className="mb-3 text-sm text-slate-600">Moves the year's income and expenses to retained earnings (per branch) and closes the year. The year's income statement still shows its figures. Run it once, after the last provision and adjustments for the year.</p>
              {manage && <Button variant="secondary" disabled={ye < s.booksOpenedDate} onClick={() => setConfirm({ kind: 'year' })}>Close the year ending {date(ye)}</Button>}
              {ye < s.booksOpenedDate && <p className="mt-2 text-xs text-slate-500">The first year-end will be available after the current financial year ends.</p>}
            </Card>
          </div>
          <SettingsCard status={s} provision={p} manage={manage} />
        </div>
      )}
      {confirm && (
        <Modal
          open
          onClose={() => setConfirm(null)}
          title={confirm.kind === 'year' ? `Close the year ending ${date(ye)}?` : confirm.kind === 'reopen' ? 'Re-open every period?' : `Close the books through ${date(through)}?`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
              <Button
                variant={confirm.kind === 'reopen' ? 'danger' : 'primary'}
                loading={close.isPending || yearEnd.isPending}
                onClick={() => (confirm.kind === 'year' ? yearEnd.mutate(ye) : close.mutate({ through: confirm.kind === 'reopen' ? null : through }))}
              >
                Confirm
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            {confirm.kind === 'year' ? 'The closing entry is posted on the last day of the year and the year is locked.' : confirm.kind === 'reopen' ? 'Entries can then be dated in periods that were closed. This is recorded in the audit log.' : 'Entries still waiting for approval in this period must be approved or rejected first.'}
          </p>
        </Modal>
      )}
    </>
  );
}
