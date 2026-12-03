import { useState } from 'react';
import { Calculator, Play, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime, money, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, PageHeader, StatusBadge, Table } from '../../components/ui.jsx';

/**
 * One-off: running flat loans made before instalments were split evenly get equal instalments
 * (e.g. 209.99 × 11 + 210.11 → 12 × 210.00). Check first, then recalculate.
 */
function RecalcFlatCard() {
  const [preview, setPreview] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const check = useAction(() => api.get('/eod/recalc-flat'), { onSuccess: (r) => { setPreview(r); setConfirm(false); } });
  const apply = useAction(() => api.post('/eod/recalc-flat'), {
    success: (r) => `${r.changed.length} loan${r.changed.length === 1 ? '' : 's'} recalculated to equal instalments`,
    invalidate: ['loans', 'loan', 'dashboard'],
    onSuccess: (r) => { setPreview({ ...r, applied: true }); setConfirm(false); },
  });
  const n = preview?.changed.length ?? 0;
  return (
    <Card title="Equal instalments for older flat loans" className="mb-4">
      <p className="text-sm text-slate-600">
        Flat loans now have equal instalments: 2,000 + 520 over 12 months is 12 × 210.00, where older loans show 209.99 with 210.11 at the end. This gives running flat loans equal instalments too. Each loan keeps its total principal and interest, due dates, charges and penalties, so what the customer owes doesn&apos;t change; payments already made are applied again to the new instalments. Loans with an interest or charges waiver are left as they are. Safe to run again.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" icon={Search} loading={check.isPending} onClick={() => check.mutate()}>Check loans</Button>
        {preview && !preview.applied && n > 0 && !confirm && <Button icon={Calculator} onClick={() => setConfirm(true)}>Recalculate {n} loan{n === 1 ? '' : 's'}</Button>}
        {confirm && (
          <span className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200">
            Change the instalments of {n} running loan{n === 1 ? '' : 's'}? Make sure tonight&apos;s backup exists.
            <Button size="sm" variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button size="sm" loading={apply.isPending} onClick={() => apply.mutate()}>Yes, recalculate</Button>
          </span>
        )}
      </div>
      {preview && (
        <div className="mt-4">
          <p className="text-sm font-medium">
            {preview.applied ? `Done: ${n} recalculated` : n ? `${n} of ${preview.checked} running flat loans would change` : `All ${preview.checked} running flat loans already have equal instalments`}
            {preview.skipped.length > 0 && ` · ${preview.skipped.length} left as they are (waiver)`}
          </p>
          {(n > 0 || preview.skipped.length > 0) && (
            <Table
              dense
              rowKey="loanNo"
              rows={[...preview.changed.map((c) => ({ ...c, id: c.loanNo })), ...preview.skipped.map((s) => ({ ...s, id: s.loanNo, skipped: true }))]}
              columns={[
                { key: 'loanNo', label: 'Loan', render: (r) => <span className="font-mono text-xs">{r.loanNo}</span> },
                { key: 'n', label: 'Instalments', align: 'right', render: (r) => r.instalments ?? '—' },
                { key: 'before', label: 'Before', render: (r) => (r.skipped ? '—' : r.before) },
                { key: 'after', label: preview.applied ? 'Now' : 'After', primary: true, render: (r) => (r.skipped ? <span className="text-slate-500">Left as it is: {r.reason}</span> : <b>{r.after}</b>) },
              ]}
            />
          )}
        </div>
      )}
    </Card>
  );
}

export default function EodPage() {
  const { data } = useApi('eod', '/eod');
  const [asOf, setAsOf] = useState(todayIso());
  const run = useAction(() => api.post('/eod/run', { asOf }), {
    success: (r) => `End of day for ${date(r.runDate)}: ${r.loansProcessed} loans, penalties ${money(r.penaltiesAccrued)}`,
    invalidate: ['eod', 'dashboard', 'loans', 'loan'],
  });
  return (
    <>
      <PageHeader title="End of day" subtitle="Marks overdue instalments, accrues penalties, updates days past due and flags defaulters. Runs automatically every night; safe to re-run." />
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <Field label="Business date"><Input type="date" max={todayIso()} value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
          <Button icon={Play} loading={run.isPending} onClick={() => run.mutate()}>Run end of day</Button>
        </div>
      </Card>
      <RecalcFlatCard />
      <Card title="Recent runs" bodyClassName="p-0">
        <Table
          rows={data}
          columns={[
            { key: 'runDate', label: 'Business date', render: (r) => date(r.runDate) },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'loans', label: 'Loans processed', align: 'right', render: (r) => r.loansProcessed },
            { key: 'pen', label: 'Penalties accrued', align: 'right', render: (r) => money(r.penaltiesAccrued) },
            { key: 'def', label: 'New defaulters', align: 'right', render: (r) => r.newDefaulters },
            { key: 'start', label: 'Started', render: (r) => dateTime(r.startedAt) },
            { key: 'by', label: 'Triggered by', render: (r) => r.user?.name ?? 'Scheduler' },
            { key: 'err', label: '', render: (r) => (r.error ? <span className="text-xs text-rose-600" title={r.error}>{r.error.split('\n')[0].slice(0, 60)}</span> : null) },
          ]}
          empty={<p className="py-8 text-center text-sm text-slate-500">End of day has not run yet.</p>}
        />
      </Card>
    </>
  );
}
