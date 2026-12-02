import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, money } from '../../lib/format.js';
import { Button, Card, Field, Input, PageHeader, Pagination, Select, StatusBadge, Table, Textarea, pageStart } from '../../components/ui.jsx';
import { toMinor } from './common.jsx';

const inv = ['cash-counts', 'cash-expected', 'accounting-dashboard', 'gl-accounts', 'journals'];

export default function CashCountPage() {
  const { can, user } = useAuth();
  const accounts = useApi('cash-count-accounts', '/accounting/cash-counts/accounts');
  const [accountId, setAccountId] = useState('');
  useEffect(() => {
    if (!accountId && accounts.data?.length) setAccountId(String(accounts.data[0].id));
  }, [accounts.data, accountId]);
  const expected = useApi('cash-expected', '/accounting/cash-counts/expected', { accountId }, { enabled: !!accountId });
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [page, setPage] = useState(1);
  const list = useList('cash-counts', '/accounting/cash-counts', { page });
  const submit = useAction(() => api.post('/accounting/cash-counts', { accountId: Number(accountId), counted, notes: notes || null }), {
    success: (c) => (c.variance ? `Count recorded — ${c.variance < 0 ? 'shortage' : 'overage'} of ${money(Math.abs(c.variance))} goes for approval` : 'Count recorded — the cash agrees'),
    invalidate: inv,
    onSuccess: () => { setCounted(''); setNotes(''); },
  });
  const decide = useAction(({ id, ok }) => api.post(`/accounting/cash-counts/${id}/${ok ? 'approve' : 'reject'}`), { success: 'Cash count updated', invalidate: inv });

  const exp = expected.data?.expected;
  const variance = counted === '' || exp == null ? null : toMinor(counted) - exp;
  return (
    <>
      <PageHeader title="Cash count" subtitle="Count the cash in the branch at close of day. Any shortage or overage is posted once a manager or the accountant approves the count." />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Today's count" className="lg:col-span-2">
          <div className="space-y-3">
            <Field label="Cash account"><Select value={accountId} onChange={(e) => setAccountId(e.target.value)} options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name }))} placeholder={accounts.data?.length ? undefined : 'No cash accounts'} /></Field>
            <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
              <span className="text-slate-600">The ledger says there should be</span>
              <span className="block text-xl font-semibold tabular-nums text-slate-900">{exp == null ? '—' : money(exp)}</span>
            </div>
            <Field label="Cash counted (GH₵) *"><Input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
            {variance != null && (
              <p className={`text-sm font-semibold ${variance === 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                {variance === 0 ? 'The cash agrees with the ledger' : `${variance < 0 ? 'Shortage' : 'Overage'} of ${money(Math.abs(variance))}`}
              </p>
            )}
            <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Explain any difference" /></Field>
            <Button className="w-full" disabled={!accountId || counted === ''} loading={submit.isPending} onClick={() => submit.mutate()}>Record count</Button>
          </div>
        </Card>
        <Card title="Counts" className="lg:col-span-3" bodyClassName="p-0">
          <Table
            rows={list.data?.data}
            startIndex={pageStart(list.data?.meta)}
            columns={[
              { key: 'date', label: 'Date', render: (c) => date(c.date) },
              { key: 'account', label: 'Account', primary: true, render: (c) => c.account?.name },
              { key: 'expected', label: 'Expected', align: 'right', render: (c) => money(c.expected) },
              { key: 'counted', label: 'Counted', align: 'right', render: (c) => money(c.counted) },
              { key: 'variance', label: 'Difference', align: 'right', emphasis: true, render: (c) => <span className={c.variance ? 'font-semibold text-rose-600' : 'text-emerald-700'}>{c.variance ? money(c.variance) : 'Nil'}</span> },
              { key: 'by', label: 'Counted by', hideOnMobile: true, render: (c) => <span className="text-xs">{c.counter?.name}{c.notes && <span className="block text-slate-500">{c.notes}</span>}</span> },
              { key: 'status', label: 'Status', render: (c) => <StatusBadge status={c.status} /> },
              {
                key: 'a',
                label: '',
                align: 'right',
                render: (c) =>
                  c.status === 'PENDING' && can('accounting.approve') && c.countedBy !== user.id && (
                    <span className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" icon={X} onClick={() => decide.mutate({ id: c.id, ok: false })}>Reject</Button>
                      <Button size="sm" variant="success" icon={Check} onClick={() => decide.mutate({ id: c.id, ok: true })}>Approve</Button>
                    </span>
                  ),
              },
            ]}
            empty={<p className="py-10 text-center text-sm text-slate-500">No counts yet.</p>}
          />
          <Pagination meta={list.data?.meta} onPage={setPage} />
        </Card>
      </div>
    </>
  );
}
