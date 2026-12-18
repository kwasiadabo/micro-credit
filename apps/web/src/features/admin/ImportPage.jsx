import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleAlert, Download, FileUp, Info } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Badge, Button, Card, Loading, PageHeader } from '../../components/ui.jsx';
import RateFixCard from './RateFixCard.jsx';

const STEPS = [
  { kind: 'customers', n: 1, text: 'Every customer with their old ID, phone and branch. The old ID links their collateral and loans in the next steps.' },
  { kind: 'savings', n: 2, text: 'Each customer\'s collateral balance in the old system, including any cash collateral. Opens a collateral account with the balance brought forward.' },
  { kind: 'loans', n: 3, text: 'Loans still being repaid: the original terms and either what has been repaid or what is still owed. The schedule is rebuilt and arrears worked out from today.' },
  { kind: 'payments', n: 4, text: 'Optional: each payment the old system recorded on those loans, with its date. They list the amount repaid before the import one by one on the loan\'s Repayments tab (balances don\'t change), and a wrong one can then be reversed. They can\'t add up to more than what each loan was imported as having repaid.' },
];

function Step({ step, template, onDone }) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [showCols, setShowCols] = useState(false);
  const send = (mode) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post(`/migration/${step.kind}?mode=${mode}`, fd);
  };
  const check = useAction(() => send('check'), { onSuccess: setResult });
  const run = useAction(() => send('import'), {
    success: (r) => (r.committed ? `${r.ok} ${template.title.toLowerCase()} imported` : 'Nothing was imported — fix the rows listed'),
    invalidate: ['migration-status', 'customers', 'loans', 'prior-payments', 'accounting-dashboard'],
    onSuccess: (r) => {
      setResult(r);
      if (r.committed) { setFile(null); onDone?.(); }
    },
  });
  const bad = result?.rows.filter((r) => r.errors) ?? [];
  return (
    <Card title={<span className="flex items-center gap-2"><span className="grid size-6 place-items-center rounded-full bg-brand-700 text-xs font-bold text-white">{step.n}</span>{template.title}</span>} actions={<Button size="sm" variant="secondary" icon={Download} onClick={() => api.file(`/migration/templates/${step.kind}`, undefined, { download: true })}>Template</Button>}>
      <p className="text-sm text-slate-600">{step.text}</p>
      <button type="button" className="mt-1 text-xs text-brand-700 underline" onClick={() => setShowCols((v) => !v)}>{showCols ? 'Hide' : 'Show'} the columns</button>
      {showCols && (
        <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
          {template.columns.map((c) => <li key={c.key}><span className={c.required ? 'font-semibold text-slate-900' : ''}>{c.heading}{c.required ? ' *' : ''}</span>{c.help && <span className="text-slate-500"> — {c.help}</span>}</li>)}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); e.target.value = ''; }} aria-label={`${template.title} file`} />
        <Button variant="secondary" icon={FileUp} onClick={() => fileRef.current?.click()}>{file ? file.name : 'Choose file'}</Button>
        <Button variant="secondary" disabled={!file} loading={check.isPending} onClick={() => check.mutate()}>Check</Button>
        <Button disabled={!file || !result || result.errors > 0 || result.committed || !result.ok} loading={run.isPending} onClick={() => run.mutate()}>Import {result && !result.errors && !result.committed ? `${result.ok} rows` : ''}</Button>
      </div>
      {result && (
        <div className="mt-4 space-y-3">
          <p className={`flex items-center gap-2 text-sm font-semibold ${result.errors ? 'text-rose-700' : 'text-emerald-700'}`}>
            {result.errors ? <CircleAlert className="size-4" /> : <CheckCircle2 className="size-4" />}
            {result.committed ? `Imported ${result.ok} rows.` : result.errors ? `${result.errors} row(s) need fixing; ${result.ok} are fine. Nothing has been saved.` : `All ${result.ok} rows are fine. Compare the totals with the old system, then import.`}
          </p>
          {result.totals.length > 0 && (
            <table className="w-full max-w-xl text-xs">
              <thead className="text-xs text-slate-500"><tr><th className="py-1 text-left font-medium">Branch</th><th className="py-1 text-right font-medium">Rows</th>{step.kind !== 'customers' && <th className="py-1 text-right font-medium">{step.kind === 'loans' ? 'Principal outstanding' : step.kind === 'payments' ? 'Amount' : 'Balance'}</th>}{step.kind === 'loans' && <th className="py-1 text-right font-medium">Total owed</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {result.totals.map((t) => <tr key={t.branch}><td className="py-1">{t.branch}</td><td className="py-1 text-right tabular-nums">{t.rows}</td>{step.kind !== 'customers' && <td className="py-1 text-right tabular-nums">{money(t.amount)}</td>}{step.kind === 'loans' && <td className="py-1 text-right tabular-nums">{money(t.owing)}</td>}</tr>)}
              </tbody>
            </table>
          )}
          {bad.length > 0 && (
            <div className="max-h-80 overflow-y-auto rounded-lg border border-rose-200">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-rose-50 text-xs text-rose-800"><tr><th className="px-3 py-1.5 text-left font-medium">Row</th><th className="px-3 py-1.5 text-left font-medium">Reference</th><th className="px-3 py-1.5 text-left font-medium">Problem</th></tr></thead>
                <tbody className="divide-y divide-rose-100">
                  {bad.map((r) => <tr key={r.row}><td className="px-3 py-1.5 tabular-nums">{r.row}</td><td className="px-3 py-1.5">{r.ref}</td><td className="px-3 py-1.5 text-rose-700">{r.errors.join(' · ')}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}
          {!result.errors && (step.kind === 'loans' || step.kind === 'payments') && (
            <ul className="max-h-48 overflow-y-auto text-xs text-slate-600">{result.rows.map((r) => <li key={r.row}>{r.ref}: {r.info}</li>)}</ul>
          )}
        </div>
      )}
    </Card>
  );
}

export default function ImportPage() {
  const status = useApi('migration-status', '/migration/status');
  if (status.isLoading) return <Loading />;
  const s = status.data;
  return (
    <>
      <PageHeader title="Bring data over from the old system" subtitle="Customers, collateral balances, loans still being repaid and their payment history, from Excel or CSV. Every file is checked first; a file with any problem saves nothing." />
      <div className="mb-4 flex gap-3 rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-900 ring-1 ring-brand-100">
        <Info className="mt-0.5 size-4 shrink-0" />
        <div>
          <p>Do the steps in order. Export each list from the old system, copy it into the template (any column order), check, compare the totals with the old system's reports, then import.</p>
          <p className="mt-1">
            {s.booksOpenedDate
              ? `The books were opened on ${date(s.booksOpenedDate)}: each import also posts the balances against Opening balance equity, for the accountant to reclassify.`
              : <>The books aren't open yet. After the import, <Link className="font-semibold underline" to="/accounting/opening">enter the opening balances</Link>: loans and collateral are filled in from the imported records; add the bank and cash balances there.</>}
          </p>
          <p className="mt-2 flex flex-wrap gap-2"><Badge>{s.customers} customers imported</Badge><Badge>{s.savings} collateral accounts</Badge><Badge>{s.loans} loans</Badge></p>
        </div>
      </div>
      <div className="space-y-5">
        {STEPS.map((st) => <Step key={st.kind} step={st} template={s.templates[st.kind]} onDone={() => status.refetch()} />)}
        <RateFixCard />
      </div>
    </>
  );
}
