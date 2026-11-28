import { useState } from 'react';
import { Play } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime, money, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, PageHeader, StatusBadge, Table } from '../../components/ui.jsx';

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
