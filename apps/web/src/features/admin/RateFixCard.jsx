import { useEffect, useMemo, useState } from 'react';
import { Percent, Wrench } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { money } from '../../lib/format.js';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Select, Table, Textarea, cx } from '../../components/ui.jsx';

const BASIS = {
  PAID: { label: 'The upload gave the amount repaid so far', hint: 'What each customer had repaid stays the same; their balance goes up by the extra interest.' },
  OWED: { label: 'The upload gave the balance still owed', hint: 'The balance owed at import stays the same; the extra interest counts as repaid before the import.' },
};

/**
 * Imported loans whose interest rate came in as a fraction (0.26 instead of 26%): find them and correct the chosen
 * ones (rate × 100) through Correct loan, so schedules, payments and loan accounts follow. Penalties stay as imported.
 */
export default function RateFixCard() {
  const branches = useBranches();
  const [branchId, setBranchId] = useState('');
  const [below, setBelow] = useState('1');
  const list = useApi('rate-fix', '/migration/rate-fix', { branchId: branchId || undefined, below: below || 1 });
  const rows = list.data?.rows ?? [];
  const [picked, setPicked] = useState(new Set());
  useEffect(() => setPicked(new Set(rows.map((r) => r.id))), [list.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [basis, setBasis] = useState('');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState(null);
  const chosen = useMemo(() => rows.filter((r) => picked.has(r.id)), [rows, picked]);
  const fix = useAction(() => api.post('/migration/rate-fix', { loanIds: chosen.map((r) => r.id), basis, reason }), {
    success: (r) => `${r.fixed} loan${r.fixed === 1 ? '' : 's'} corrected${r.failed ? `, ${r.failed} not` : ''}`,
    invalidate: ['rate-fix', 'loans', 'loan'],
    onSuccess: (r) => { setResult(r); setConfirm(false); },
  });
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const balanceAfter = (r) => (basis === 'OWED' ? r.balanceIfOwedKept : basis === 'PAID' ? r.balanceIfPaidKept : null);

  return (
    <Card title={<span className="flex items-center gap-2"><Percent className="size-4 text-brand-700" />Fix imported interest rates</span>}>
      <p className="mb-3 text-sm text-slate-600">For loans uploaded with the rate as a fraction (0.26 instead of 26). Each chosen loan&apos;s rate is multiplied by 100 and the loan is corrected: its schedule is rebuilt, payments are applied again and its account adjusted. Penalties stay as they were imported. Every change is in the audit log.</p>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Branch"><Select className="w-48" value={branchId} onChange={(e) => setBranchId(e.target.value)} placeholder="All branches" options={toOptions(branches.data)} /></Field>
        <Field label="Rates below (%)" hint="Imported rates under this are treated as fractions"><Input className="w-28" inputMode="decimal" value={below} onChange={(e) => setBelow(e.target.value)} /></Field>
      </div>
      {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : !rows.length ? (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">No imported running loans with a rate below {below}%{branchId ? ' in this branch' : ''}.</p>
      ) : (
        <>
          <fieldset className="mb-3 grid gap-2 sm:grid-cols-2" aria-label="What the upload gave">
            {Object.entries(BASIS).map(([k, b]) => (
              <label key={k} className={cx('cursor-pointer rounded-xl p-3 text-sm ring-1', basis === k ? 'bg-brand-50 ring-2 ring-brand-500' : 'ring-slate-200 hover:bg-slate-50')}>
                <span className="flex items-center gap-2 font-medium"><input type="radio" name="basis" className="accent-brand-700" checked={basis === k} onChange={() => setBasis(k)} />{b.label}</span>
                <span className="mt-1 block text-xs text-slate-500">{b.hint}</span>
              </label>
            ))}
          </fieldset>
          <div className="-mx-5 border-y border-slate-100">
            <Table
              dense
              rows={rows}
              columns={[
                { key: 'pick', label: '', render: (r) => <input type="checkbox" className="size-4 accent-brand-700" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Fix ${r.loanNo}`} /> },
                { key: 'loan', label: 'Loan', primary: true, render: (r) => <span><span className="font-mono text-xs">{r.loanNo}</span> <span className="text-xs text-slate-400">old {r.externalRef}</span><span className="block font-medium">{r.customer}</span></span> },
                { key: 'branch', label: 'Branch', render: (r) => r.branch },
                { key: 'rate', label: 'Rate', render: (r) => <span className="tabular-nums">{r.rate}% → <b>{r.newRate}%</b></span> },
                { key: 'rep', label: 'Total to repay', align: 'right', render: (r) => <span className="tabular-nums">{money(r.repayable)} → <b>{money(r.newRepayable)}</b></span> },
                { key: 'bal', label: 'Balance owed', align: 'right', render: (r) => <span className="tabular-nums">{money(r.balance)}{basis && <> → <b>{money(balanceAfter(r))}</b></>}</span> },
              ]}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm text-slate-600">{chosen.length} of {rows.length} loans chosen</span>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(rows.map((r) => r.id)))}>Select all</Button>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
            <Button icon={Wrench} disabled={!chosen.length || !basis} onClick={() => { setResult(null); setConfirm(true); }}>Fix {chosen.length} loan{chosen.length === 1 ? '' : 's'}</Button>
          </div>
          {!basis && <p className="mt-2 text-xs text-amber-700">Choose what the upload gave (repaid so far, or balance still owed) — it decides each customer&apos;s balance.</p>}
        </>
      )}
      {result && (
        <div className="mt-4 rounded-lg p-3 text-sm ring-1 ring-slate-200">
          <p><Badge tone="green">{result.fixed} corrected</Badge> {result.failed > 0 && <Badge tone="red">{result.failed} not corrected</Badge>}</p>
          {result.results.filter((x) => !x.ok).map((x) => <p key={x.id} className="mt-1 text-rose-700"><span className="font-mono text-xs">{x.loanNo}</span>: {x.error}</p>)}
        </div>
      )}
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Fix the rate on ${chosen.length} loan${chosen.length === 1 ? '' : 's'}?`}
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button><Button icon={Wrench} loading={fix.isPending} disabled={reason.trim().length < 10} onClick={() => fix.mutate()}>Fix now</Button></>}
      >
        <div className="space-y-3 text-sm">
          <p>Each rate is multiplied by 100 (e.g. 0.26% → 26%). <b>{BASIS[basis]?.label}</b>: {BASIS[basis]?.hint}</p>
          <p>Total to repay on these loans goes up by <b>{money(chosen.reduce((a, r) => a + r.newRepayable - r.repayable, 0))}</b>.</p>
          <Field label="Reason *" hint="At least 10 characters; kept on every loan's audit record"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Achimota upload of 2nd Dec.: rates entered as fractions" /></Field>
        </div>
      </Modal>
    </Card>
  );
}
