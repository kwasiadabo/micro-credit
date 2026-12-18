import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Table, Textarea } from '../../components/ui.jsx';
import { AccountSelect, accountLabel, toMinor } from './common.jsx';

export default function OpeningBalancesPage() {
  const nav = useNavigate();
  const { data: d, isLoading, error } = useApi('opening-balances', '/accounting/opening-balances');
  const [rows, setRows] = useState([]);
  const [narration, setNarration] = useState('');
  const [confirm, setConfirm] = useState(false);
  // Start with one line per cash and bank account, the balances most companies need to enter.
  useEffect(() => {
    if (d && !rows.length) setRows(d.enterable.filter((a) => a.isCash).map((a) => ({ accountId: a.id, debit: '', credit: '' })));
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useAction(
    () => api.post('/accounting/opening-balances', { narration: narration || null, lines: rows.filter((r) => r.accountId && (toMinor(r.debit) || toMinor(r.credit))).map((r) => ({ accountId: r.accountId, debit: r.debit || undefined, credit: r.credit || undefined })) }),
    { success: 'The books are open — postings from now on are automatic', invalidate: ['accounting-dashboard', 'book-status', 'gl-accounts', 'opening-balances'], onSuccess: () => nav('/accounting') },
  );

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (d.booksOpenedDate) return <Card><p className="text-sm text-slate-600">The books were opened on {date(d.booksOpenedDate)}. <Link className="text-brand-700 underline" to="/accounting">Go to Accounting</Link></p></Card>;

  const set = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const sys = d.system.reduce((a, l) => a + l.debit - l.credit, 0);
  const entered = rows.reduce((a, r) => a + toMinor(r.debit) - toMinor(r.credit), 0);
  const balancing = -(sys + entered); // the opening balance equity line: + credit / − debit
  const usable = new Set(d.enterable.map((a) => a.id));

  return (
    <>
      <PageHeader
        back={<Link to="/accounting" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Accounting</Link>}
        title="Opening balances"
        subtitle={`The general ledger starts today, ${date(d.date)}. Enter the balances from your previous books; the system adds what it already knows.`}
        actions={<Button onClick={() => setConfirm(true)}>Open the books</Button>}
      />
      <div className="space-y-5">
        <Card title="From the loan and collateral records" bodyClassName="p-0">
          <Table
            dense
            rows={d.system.map((l, i) => ({ ...l, id: i }))}
            columns={[
              { key: 'account', label: 'Account', primary: true, render: (l) => `${l.code} ${l.name}` },
              { key: 'branch', label: 'Branch', render: (l) => l.branch ?? 'Company' },
              { key: 'memo', label: 'Source', hideOnMobile: true, render: (l) => <span className="text-xs text-slate-500">{l.memo}</span> },
              { key: 'debit', label: 'Debit', align: 'right', render: (l) => (l.debit ? money(l.debit) : '') },
              { key: 'credit', label: 'Credit', align: 'right', render: (l) => (l.credit ? money(l.credit) : '') },
            ]}
            empty={<p className="py-6 text-center text-sm text-slate-500">No loans or collateral yet — nothing to bring forward.</p>}
          />
        </Card>

        <Card title="Balances you enter" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setRows((rs) => [...rs, { accountId: '', debit: '', credit: '' }])}>Add line</Button>}>
          <p className="mb-3 text-sm text-slate-600">
            Cash counted in each branch, bank balances per the bank statement, mobile money, staff advances, fixed assets (debits); borrowings, payables and share capital (credits). Leave a line blank to skip it.
          </p>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[minmax(0,2.5fr)_9rem_9rem_auto]">
                <AccountSelect className="col-span-2 sm:col-span-1" accounts={d.enterable} value={r.accountId} onChange={(v) => set(i, { accountId: v })} aria-label={`Account, line ${i + 1}`} filter={(a) => usable.has(a.id)} />
                <Input inputMode="decimal" placeholder="Debit" value={r.debit} onChange={(e) => set(i, { debit: e.target.value, credit: '' })} aria-label={`Debit, line ${i + 1}`} />
                <Input inputMode="decimal" placeholder="Credit" value={r.credit} onChange={(e) => set(i, { credit: e.target.value, debit: '' })} aria-label={`Credit, line ${i + 1}`} />
                <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove line" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} />
              </div>
            ))}
          </div>
          <dl className="mt-4 grid gap-1 border-t border-slate-100 pt-3 text-sm sm:max-w-md">
            <div className="flex justify-between"><dt className="text-slate-600">From the records (net debit)</dt><dd className="tabular-nums">{money(sys)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-600">You entered (net debit)</dt><dd className="tabular-nums">{money(entered)}</dd></div>
            <div className="flex justify-between font-semibold"><dt>Opening balance equity ({balancing >= 0 ? 'credit' : 'debit'})</dt><dd className="tabular-nums">{money(Math.abs(balancing))}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-slate-500">The balancing figure goes to Opening balance equity. Later, move it to share capital and retained earnings with a journal.</p>
        </Card>
      </div>

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Open the books today?"
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button><Button loading={open.isPending} onClick={() => open.mutate()}>Open the books</Button></>}
      >
        <p className="mb-3 text-sm text-slate-600">This can only be done once. From now on every loan, collateral and fee transaction is posted to the ledger automatically.</p>
        <ul className="mb-3 space-y-1 text-sm">
          {rows.filter((r) => r.accountId && (toMinor(r.debit) || toMinor(r.credit))).map((r, i) => (
            <li key={i} className="flex justify-between"><span>{accountLabel(d.enterable.find((a) => a.id === r.accountId))}</span><span className="tabular-nums">{r.debit ? `Dr ${money(toMinor(r.debit))}` : `Cr ${money(toMinor(r.credit))}`}</span></li>
          ))}
        </ul>
        <Field label="Narration (optional)"><Textarea value={narration} onChange={(e) => setNarration(e.target.value)} placeholder="e.g. Balances brought forward from the manual books at 30 November" /></Field>
      </Modal>
    </>
  );
}
