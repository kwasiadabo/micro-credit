import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeftRight, BookOpen, CheckCircle2, CircleAlert, FileMinus, FilePlus, NotebookPen, Scale } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, money } from '../../lib/format.js';
import { Button, Card, ErrorBox, Loading, PageHeader, Stat, Table } from '../../components/ui.jsx';

/** New-entry buttons shared by the overview and the journals list. */
export function EntryActions() {
  const nav = useNavigate();
  const { can } = useAuth();
  if (!can('accounting.post')) return null;
  return (
    <>
      <Button variant="secondary" icon={FileMinus} onClick={() => nav('/accounting/new/payment')}>Payment</Button>
      <Button variant="secondary" icon={FilePlus} onClick={() => nav('/accounting/new/receipt')}>Receipt</Button>
      <Button variant="secondary" icon={ArrowLeftRight} onClick={() => nav('/accounting/new/transfer')}>Transfer</Button>
      <Button variant="secondary" icon={NotebookPen} onClick={() => nav('/accounting/new/journal')}>Journal</Button>
    </>
  );
}

function ControlCard({ control }) {
  if (!control?.open) return null;
  return (
    <Card title={<span className="flex items-center gap-2">Control check {control.ok ? <CheckCircle2 className="size-4 text-emerald-600" /> : <CircleAlert className="size-4 text-rose-600" />}</span>}>
      <p className="mb-3 text-sm text-slate-600">The ledger compared with the loan and savings records it summarises. Every line should agree.</p>
      <ul className="divide-y divide-slate-100 text-sm">
        {control.checks.map((c) => (
          <li key={c.key} className="flex flex-col gap-1 py-2">
            <span className="flex items-center gap-2">
              {c.ok ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : <CircleAlert className="size-4 shrink-0 text-rose-600" />}
              {c.label}
            </span>
            <span className="pl-6 text-xs text-slate-500 tabular-nums">
              Ledger {money(c.ledger)} · records {money(c.records)}
              {!c.ok && <span className="ml-1 font-semibold text-rose-600">· difference {money(c.difference)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function AccountingPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const { data: d, isLoading, error } = useApi('accounting-dashboard', '/accounting/dashboard');
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;

  if (!d.booksOpenedDate) {
    return (
      <>
        <PageHeader title="Accounting" subtitle="The general ledger, vouchers, cash and bank, and the financial statements." />
        <Card>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl text-sm text-slate-600">
              <p className="font-semibold text-slate-900">The books are not open yet</p>
              <p className="mt-1">
                Start the general ledger by entering opening balances. The system fills in the loan portfolio, customer savings and collateral from its own records; you add the cash in each branch, the bank balances, fixed assets, borrowings and capital. From then on every disbursement, repayment, fee and savings transaction is posted automatically.
              </p>
            </div>
            {can('accounting.manage') ? <Button className="shrink-0" icon={BookOpen} onClick={() => nav('/accounting/opening')}>Enter opening balances</Button> : <p className="text-sm text-slate-500">Ask the accountant to open the books.</p>}
          </div>
        </Card>
      </>
    );
  }

  const totalCash = d.cash.reduce((a, c) => a + c.balance, 0);
  return (
    <>
      <PageHeader title="Accounting" subtitle={`Books opened ${date(d.booksOpenedDate)}${d.booksClosedThrough ? ` · closed through ${date(d.booksClosedThrough)}` : ''}`} actions={<EntryActions />} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Cash and bank" value={money(totalCash)} sub={`${d.cash.length} accounts`} />
        <Link to="/accounting/journals?tab=pending" className="block"><Stat label="Awaiting approval" value={d.pendingEntries} sub="Vouchers and journals" tone={d.pendingEntries ? 'red' : undefined} /></Link>
        <Link to="/accounting/cash-count" className="block"><Stat label="Cash counts to approve" value={d.pendingCounts} /></Link>
        <Link to="/accounting/bank" className="block"><Stat label="Unmatched bank lines" value={d.unmatchedBankLines} sub="Bank reconciliation" /></Link>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card title="Cash position" className="min-w-0 xl:col-span-2" bodyClassName="p-0">
          <Table
            dense
            numbered={false}
            rows={d.cash}
            onRowClick={(a) => nav(`/reports/general-ledger?glAccountId=${a.id}`)}
            columns={[
              { key: 'name', label: 'Account', primary: true, render: (a) => <span><span className="font-mono text-xs text-slate-400">{a.code}</span> {a.name}</span> },
              { key: 'in', label: 'In today', align: 'right', hideOnMobile: true, render: (a) => (a.inToday ? money(a.inToday) : '—') },
              { key: 'out', label: 'Out today', align: 'right', hideOnMobile: true, render: (a) => (a.outToday ? money(a.outToday) : '—') },
              { key: 'balance', label: 'Balance', align: 'right', emphasis: true, render: (a) => <span className={a.balance < 0 ? 'font-semibold text-rose-600' : 'font-semibold'}>{money(a.balance)}</span> },
            ]}
            footer={<tr><td className="td" colSpan={3}>Total</td><td className="td num">{money(totalCash)}</td></tr>}
          />
        </Card>
        <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-1 xl:content-start">
          <ControlCard control={d.control} />
          <Card title="Statements">
            <ul className="space-y-1.5 text-sm">
              {[['trial-balance', 'Trial balance'], ['income-statement', 'Income statement'], ['balance-sheet', 'Balance sheet'], ['cash-flow', 'Cash flow'], ['day-book', 'Day book']].map(([k, label]) => (
                <li key={k}><Link className="inline-flex items-center gap-2 text-brand-700 hover:underline" to={`/reports/${k}`}><Scale className="size-3.5" />{label}</Link></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
