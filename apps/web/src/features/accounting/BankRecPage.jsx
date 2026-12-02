import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleAlert, Link2, Unlink, Upload, Wand2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs, Textarea } from '../../components/ui.jsx';
import { AccountSelect, CONTROL_KEYS, toMinor, useGlAccounts } from './common.jsx';

const inv = ['bank-rec', 'bank-statement', 'accounting-dashboard', 'gl-accounts', 'journals'];

/** "31/12/2026", "2026-12-31", "31-12-2026" → ISO. */
function isoDate(s) {
  const t = String(s ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
function splitCsv(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if ((ch === ',' || ch === ';' || ch === '\t') && !q) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
/**
 * Bank statement CSV → lines. Needs a header row with a date column and either an amount column (negative =
 * money out) or separate debit/withdrawal and credit/deposit columns.
 */
export function parseStatement(text) {
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).map(splitCsv);
  const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)));
  if (hi < 0) return { error: 'No header row with a "Date" column was found.' };
  const h = rows[hi].map((c) => c.toLowerCase());
  const col = (re) => h.findIndex((c) => re.test(c));
  const di = col(/date/);
  const desc = col(/desc|narr|details|particular|remark/);
  const ref = col(/ref|cheque|chq|doc/);
  const amt = col(/^amount|^amt/);
  const out = col(/debit|withdraw|money out|paid out/);
  const inn = col(/credit|deposit|money in|paid in|lodg/);
  if (amt < 0 && (out < 0 || inn < 0)) return { error: 'Need an "Amount" column, or both "Debit/Withdrawal" and "Credit/Deposit" columns.' };
  const lines = [];
  const skipped = [];
  for (const r of rows.slice(hi + 1)) {
    const d = isoDate(r[di]);
    const n = (v) => toMinor(String(v ?? '').replace(/[^\d.-]/g, ''));
    const amount = amt >= 0 ? n(r[amt]) : n(r[inn]) - n(r[out]);
    if (!d || !amount) { skipped.push(r.join(', ')); continue; }
    lines.push({ date: d, description: desc >= 0 ? r[desc] : '', reference: ref >= 0 ? r[ref] : '', amount });
  }
  return { lines, skipped };
}

function ImportModal({ accountId, onClose }) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseStatement(text) : null), [text]);
  const imp = useAction(() => api.post(`/accounting/bank/${accountId}/statement`, { lines: parsed.lines.map((l) => ({ ...l, amount: (l.amount / 100).toFixed(2) })) }), {
    success: (r) => `${r.imported} statement lines loaded`,
    invalidate: inv,
    onSuccess: onClose,
  });
  const readFile = (file) => file && file.text().then(setText);
  return (
    <Modal open wide onClose={onClose} title="Load bank statement" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!parsed?.lines?.length} loading={imp.isPending} onClick={() => imp.mutate()}>Load {parsed?.lines?.length ?? 0} lines</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Download the statement from internet banking as CSV and choose the file, or paste it below. It needs a header row with Date, Description, Reference and either Amount (negative for money out) or Debit and Credit columns.</p>
      <input type="file" accept=".csv,text/csv,text/plain" className="mb-3 block text-sm" onChange={(e) => readFile(e.target.files?.[0])} aria-label="Statement file" />
      <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Date,Description,Reference,Amount\n02/12/2026,CHQ 700002 paid,700002,-980.00'} aria-label="Statement CSV" />
      {parsed?.error && <p className="mt-2 text-sm text-rose-600">{parsed.error}</p>}
      {parsed?.lines?.length > 0 && (
        <div className="mt-3 max-h-56 overflow-y-auto rounded-lg border border-slate-200 text-sm">
          <table className="w-full">
            <tbody className="divide-y divide-slate-100">
              {parsed.lines.map((l, i) => (
                <tr key={i}><td className="px-3 py-1.5 whitespace-nowrap">{date(l.date)}</td><td className="px-3 py-1.5">{l.description}<span className="block text-xs text-slate-400">{l.reference}</span></td><td className={`px-3 py-1.5 text-right tabular-nums ${l.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{money(l.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {parsed?.skipped?.length > 0 && <p className="mt-2 text-xs text-slate-500">{parsed.skipped.length} row(s) without a date or amount were skipped.</p>}
    </Modal>
  );
}

function RecordModal({ line, accounts, onClose }) {
  const [accountId, setAccountId] = useState('');
  const [narration, setNarration] = useState(line.description ?? '');
  const act = useAction(() => api.post(`/accounting/bank-lines/${line.id}/record`, { accountId, narration: narration || null }), { success: (j) => `Recorded as ${j.journalNo} and matched`, invalidate: inv, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Record bank item in the books" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!accountId} loading={act.isPending} onClick={() => act.mutate()}>Record {money(Math.abs(line.amount))}</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{date(line.date)} · {line.description} · <span className={line.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}>{money(line.amount)}</span></p>
      <div className="space-y-3">
        <Field label={line.amount < 0 ? 'Charge to (expense) *' : 'Credit to (income) *'}><AccountSelect accounts={accounts} filter={(a) => !a.isCash && !CONTROL_KEYS.includes(a.systemKey)} value={accountId} onChange={setAccountId} /></Field>
        <Field label="Details"><Input value={narration} onChange={(e) => setNarration(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function MatchModal({ line, candidates, onClose }) {
  const options = candidates.filter((c) => c.amount === line.amount);
  const [pick, setPick] = useState(options[0]?.id ?? '');
  const act = useAction(() => api.post(`/accounting/bank-lines/${line.id}/match`, { journalLineId: Number(pick) }), { success: 'Matched', invalidate: inv, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Match to the books" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!pick} loading={act.isPending} onClick={() => act.mutate()}>Match</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{date(line.date)} · {line.description} · {money(line.amount)}</p>
      {options.length ? (
        <Field label="Ledger entry with the same amount"><Select value={pick} onChange={(e) => setPick(e.target.value)} options={options.map((c) => ({ value: c.id, label: `${date(c.date)} · ${c.journalNo} · ${c.narration}` }))} /></Field>
      ) : (
        <p className="text-sm text-slate-500">No unmatched entry in the books has this amount. Record it instead if it is a bank charge or interest.</p>
      )}
    </Modal>
  );
}

export default function BankRecPage() {
  const { can } = useAuth();
  const accounts = useGlAccounts();
  const banks = (accounts.data ?? []).filter((a) => a.systemKey === 'BANK');
  const [accountId, setAccountId] = useState('');
  useEffect(() => {
    if (!accountId && banks.length) setAccountId(String(banks[0].id));
  }, [banks, accountId]);
  const [asOf, setAsOf] = useState(todayIso());
  const [statementBalance, setStatementBalance] = useState('');
  const [tab, setTab] = useState('statement');
  const [modal, setModal] = useState(null);
  const rec = useApi('bank-rec', `/accounting/bank/${accountId}/reconciliation`, { asOf, statementBalance: statementBalance || undefined }, { enabled: !!accountId });
  const statement = useApi('bank-statement', `/accounting/bank/${accountId}/statement`, undefined, { enabled: !!accountId });
  const auto = useAction(() => api.post(`/accounting/bank/${accountId}/auto-match`), { success: (r) => `${r.matched} line(s) matched automatically`, invalidate: inv });
  const unmatch = useAction((id) => api.post(`/accounting/bank-lines/${id}/unmatch`), { success: 'Match removed', invalidate: inv });

  if (accounts.isLoading) return <Loading />;
  const r = rec.data;
  const post = can('accounting.post');
  const sum = (xs) => (xs ?? []).reduce((a, x) => a + x.amount, 0);
  const candidates = r ? [...r.unpresented, ...r.uncleared] : [];

  return (
    <>
      <PageHeader
        title="Bank reconciliation"
        subtitle="Load the bank statement, match it to the books, and record bank charges or interest the books don't have yet."
        actions={post && accountId && (
          <>
            <Button variant="secondary" icon={Upload} onClick={() => setModal({ kind: 'import' })}>Load statement</Button>
            <Button variant="secondary" icon={Wand2} loading={auto.isPending} onClick={() => auto.mutate()}>Match automatically</Button>
          </>
        )}
      />
      {!banks.length ? (
        <Card><p className="text-sm text-slate-500">No company bank accounts yet. An administrator adds them under Administration → Bank accounts.</p></Card>
      ) : (
        <>
          <Card className="mb-4">
            <div className="filter-bar flex flex-wrap items-end gap-3">
              <Field label="Bank account" className="w-80"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)} options={banks.map((b) => ({ value: b.id, label: b.name }))} /></Field>
              <Field label="As at"><Input type="date" max={todayIso()} value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
              <Field label="Statement closing balance"><Input inputMode="decimal" className="w-44" value={statementBalance} onChange={(e) => setStatementBalance(e.target.value)} placeholder="From the statement" /></Field>
            </div>
          </Card>
          {r && (
            <div className="grid gap-5 lg:grid-cols-5">
              <Card title="Reconciliation" className="lg:col-span-2">
                <dl className="space-y-1.5 text-sm">
                  <div className="flex justify-between"><dt>Balance per books</dt><dd className="tabular-nums font-medium">{money(r.books)}</dd></div>
                  <div className="flex justify-between text-slate-600"><dt>+ Payments not yet through the bank ({r.unpresented.length})</dt><dd className="tabular-nums">{money(-sum(r.unpresented) || 0)}</dd></div>
                  <div className="flex justify-between text-slate-600"><dt>− Deposits not yet through the bank ({r.uncleared.length})</dt><dd className="tabular-nums">{money(-sum(r.uncleared) || 0)}</dd></div>
                  <div className="flex justify-between text-slate-600"><dt>± Bank items not in the books ({r.statementOnly.length})</dt><dd className="tabular-nums">{money(sum(r.statementOnly))}</dd></div>
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold"><dt>Balance the statement should show</dt><dd className="tabular-nums">{money(r.expectedStatementBalance)}</dd></div>
                  {r.statementBalance != null && (
                    <>
                      <div className="flex justify-between"><dt>Statement closing balance</dt><dd className="tabular-nums">{money(r.statementBalance)}</dd></div>
                      <div className={`flex items-center justify-between rounded-lg px-2 py-1.5 font-semibold ${r.difference === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
                        <dt className="flex items-center gap-1.5">{r.difference === 0 ? <CheckCircle2 className="size-4" /> : <CircleAlert className="size-4" />}{r.difference === 0 ? 'Reconciled' : 'Unexplained difference'}</dt>
                        <dd className="tabular-nums">{money(r.difference)}</dd>
                      </div>
                    </>
                  )}
                </dl>
                <p className="mt-3 text-xs text-slate-500">{r.matchedCount} statement line(s) matched to the books.</p>
              </Card>
              <div className="lg:col-span-3">
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { value: 'statement', label: 'Statement', count: statement.data?.filter((s) => !s.matchedLineId).length },
                    { value: 'unpresented', label: 'Not through the bank: payments', count: r.unpresented.length },
                    { value: 'uncleared', label: 'Deposits', count: r.uncleared.length },
                  ]}
                />
                <Card bodyClassName="p-0">
                  {tab === 'statement' ? (
                    <Table
                      dense
                      rows={statement.data}
                      columns={[
                        { key: 'date', label: 'Date', render: (s) => date(s.date) },
                        { key: 'desc', label: 'Description', primary: true, render: (s) => <span>{s.description}{s.reference && <span className="block text-xs text-slate-400">{s.reference}</span>}</span> },
                        { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (s) => <span className={s.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}>{money(s.amount)}</span> },
                        {
                          key: 'state',
                          label: '',
                          align: 'right',
                          render: (s) =>
                            s.matchedLineId ? (
                              <span className="inline-flex items-center gap-1"><Badge tone="green">Matched</Badge>{post && <Button size="sm" variant="ghost" icon={Unlink} aria-label="Unmatch" onClick={() => unmatch.mutate(s.id)} />}</span>
                            ) : (
                              post && (
                                <span className="inline-flex gap-1">
                                  <Button size="sm" variant="ghost" icon={Link2} onClick={() => setModal({ kind: 'match', line: s })}>Match</Button>
                                  <Button size="sm" variant="secondary" onClick={() => setModal({ kind: 'record', line: s })}>Record</Button>
                                </span>
                              )
                            ),
                        },
                      ]}
                      empty={<p className="py-10 text-center text-sm text-slate-500">No statement loaded yet.</p>}
                    />
                  ) : (
                    <Table
                      dense
                      rows={tab === 'unpresented' ? r.unpresented : r.uncleared}
                      columns={[
                        { key: 'date', label: 'Date', render: (l) => date(l.date) },
                        { key: 'no', label: 'Journal', render: (l) => <span className="font-mono text-xs">{l.journalNo}</span> },
                        { key: 'narration', label: 'Details', primary: true, render: (l) => <span>{l.narration}{l.reference && <span className="block text-xs text-slate-400">{l.reference}</span>}</span> },
                        { key: 'amount', label: 'Amount', align: 'right', emphasis: true, render: (l) => money(Math.abs(l.amount)) },
                      ]}
                      empty={<p className="py-10 text-center text-sm text-slate-500">Nothing outstanding.</p>}
                    />
                  )}
                </Card>
              </div>
            </div>
          )}
        </>
      )}
      {modal?.kind === 'import' && <ImportModal accountId={accountId} onClose={() => setModal(null)} />}
      {modal?.kind === 'record' && <RecordModal line={modal.line} accounts={accounts.data} onClose={() => setModal(null)} />}
      {modal?.kind === 'match' && <MatchModal line={modal.line} candidates={candidates} onClose={() => setModal(null)} />}
    </>
  );
}
