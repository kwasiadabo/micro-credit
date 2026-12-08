import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { companyWide, portfolioOnly } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, toOptions } from '../../lib/lookups.js';
import { fullName, money } from '../../lib/format.js';
import { Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Table } from '../../components/ui.jsx';

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-GH')} ${n === 1 ? one : many}`;

/**
 * Transfer customers from one loan officer to another (managers within their branch, administrators anywhere).
 * Pick the officer they are with, untick any who stay, pick who takes them over, then confirm.
 */
export default function TransferCustomersPage() {
  const { user } = useAuth();
  if (portfolioOnly(user)) {
    return (
      <>
        <PageHeader title="Transfer customers" />
        <Card><p className="text-sm text-slate-600">Only a branch manager or an administrator can move customers between loan officers.</p></Card>
      </>
    );
  }
  return <Transfer user={user} />;
}

function Transfer({ user }) {
  const wide = companyWide(user);
  const branches = useBranches();
  const [branchId, setBranchId] = useState(wide ? '' : String(user.branchId ?? ''));
  const counts = useApi('officer-counts', '/customers/officer-counts', { branchId: branchId || undefined }, { enabled: !!branchId });
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [moveLoans, setMoveLoans] = useState(true);
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const [customers, setCustomers] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [confirm, setConfirm] = useState(false);
  const [reload, setReload] = useState(0);

  const officers = counts.data?.officers ?? [];
  const from = fromId === 'none' ? { id: 'none', name: 'No loan officer' } : officers.find((o) => String(o.id) === fromId);
  const to = officers.find((o) => String(o.id) === toId);

  // Every customer of the chosen officer (all pages), with their open loans; all ticked to start with.
  useEffect(() => {
    setCustomers(null);
    setPicked(new Set());
    if (!fromId || !branchId) return undefined;
    let cancelled = false;
    (async () => {
      const all = [];
      for (let page = 1; ; page++) {
        const res = await api.list('/customers', { officerId: fromId, branchId, withLoans: 'true', page, pageSize: 500 });
        all.push(...res.data);
        if (page >= (res.meta?.totalPages ?? 1)) break;
      }
      if (cancelled) return;
      setCustomers(all);
      setPicked(new Set(all.map((c) => c.id)));
    })();
    return () => { cancelled = true; };
  }, [fromId, branchId, reload]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!customers) return [];
    if (!s) return customers;
    return customers.filter((c) => [fullName(c), c.customerNo, c.phone, c.businessName].some((v) => v && String(v).toLowerCase().includes(s)));
  }, [customers, q]);
  const chosen = (customers ?? []).filter((c) => picked.has(c.id));
  const withLoans = chosen.filter((c) => c.openLoans?.count > 0).length;
  const owed = chosen.reduce((t, c) => t + (c.openLoans?.owed ?? 0), 0);
  const allShown = shown.length > 0 && shown.every((c) => picked.has(c.id));
  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleShown = () => setPicked((p) => { const n = new Set(p); for (const c of shown) if (allShown) n.delete(c.id); else n.add(c.id); return n; });

  const act = useAction(() => api.post('/customers/assign-officer', { customerIds: chosen.map((c) => c.id), officerId: Number(toId), moveLoans, reason: reason || null }), {
    success: (r) => `${plural(r.assigned, 'customer')} transferred to ${r.officer.name}${r.loansMoved ? `; ${plural(r.loansMoved, 'open loan')} moved` : ''}`,
    invalidate: ['officer-counts', 'customers', 'customer', 'loans', 'loan', 'nav-customers', 'collections', 'followup'],
    onSuccess: () => { setConfirm(false); setReason(''); setToId(''); setReload((n) => n + 1); },
  });

  const officerLabel = (o) => `${o.name}${o.active ? '' : ' (inactive)'} — ${plural(o.customers, 'customer')}`;
  const fromOptions = [
    ...officers.filter((o) => o.customers > 0).map((o) => ({ value: String(o.id), label: officerLabel(o) })),
    ...(counts.data?.unassigned ? [{ value: 'none', label: `No loan officer — ${plural(counts.data.unassigned, 'customer')}` }] : []),
  ];
  const toOptionsList = officers.filter((o) => o.active && String(o.id) !== fromId).map((o) => ({ value: String(o.id), label: `${o.name} — has ${plural(o.customers, 'customer')}` }));

  return (
    <>
      <PageHeader
        title="Transfer customers"
        subtitle="Move customers from one loan officer to another, with their open loans. Every transfer is kept in the audit log."
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="1. From" className="lg:col-span-1">
          <div className="space-y-3">
            {wide ? (
              <Field label="Branch *">
                <Select value={branchId} onChange={(e) => { setBranchId(e.target.value); setFromId(''); setToId(''); }} placeholder="Choose a branch" options={toOptions(branches.data)} />
              </Field>
            ) : (
              <p className="text-sm text-slate-600">Officers and customers of your branch.</p>
            )}
            <Field label="Customers now with *">
              <Select value={fromId} onChange={(e) => { setFromId(e.target.value); setToId(''); setQ(''); }} placeholder={!branchId ? 'Choose a branch first' : counts.isLoading ? 'Loading…' : fromOptions.length ? 'Choose a loan officer' : 'No customers in this branch'} options={fromOptions} disabled={!branchId} />
            </Field>
            {from && from.id !== 'none' && <p className="text-xs text-slate-500">{plural(from.customers, 'customer')}, {from.withOpenLoans} with an open loan{from.active ? '' : ' · this officer is no longer active'}.</p>}
          </div>
        </Card>

        <Card title="2. To" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="New loan officer *">
              <Select value={toId} onChange={(e) => setToId(e.target.value)} placeholder={fromId ? 'Choose who takes them over' : 'Choose where they are now first'} options={toOptionsList} disabled={!fromId} />
            </Field>
            <Field label="Reason" hint="Optional; kept in the audit log">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Ama has left; Kofi takes over Makola market" />
            </Field>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={moveLoans} onChange={(e) => setMoveLoans(e.target.checked)} />
              <span><b>Move their open loans too</b> — applications, approved and running loans go to the new officer, so collections, arrears and follow-up are theirs. Closed loans keep the officer who handled them.</span>
            </label>
          </div>
        </Card>
      </div>

      {fromId && (
        <Card
          className="mt-4"
          bodyClassName="p-0"
          title={`3. Customers with ${from?.name ?? '…'}`}
          actions={
            <Button size="sm" disabled={!chosen.length || !toId} onClick={() => setConfirm(true)} icon={ArrowRight}>
              Transfer {plural(chosen.length, 'customer')}
            </Button>
          }
        >
          {!customers ? (
            <div className="flex justify-center p-8"><Spinner /></div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3 text-sm">
                <div className="relative min-w-56 flex-1">
                  <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
                  <Input className="pl-9" placeholder="Find a customer by name, number or phone" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <span className="text-slate-600">
                  <b>{chosen.length.toLocaleString('en-GH')}</b> of {customers.length.toLocaleString('en-GH')} ticked · {plural(withLoans, 'with an open loan', 'with open loans')} · {money(owed)} owed
                </span>
              </div>
              <Table
                rows={shown}
                empty="No customers"
                columns={[
                  {
                    key: 'pick',
                    label: <input type="checkbox" aria-label="Tick all shown" className="size-4 accent-brand-700" checked={allShown} onChange={toggleShown} />,
                    className: 'w-10',
                    render: (c) => <input type="checkbox" aria-label={`Transfer ${fullName(c)}`} className="size-4 accent-brand-700" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />,
                  },
                  {
                    key: 'name',
                    label: 'Customer',
                    render: (c) => (
                      <div>
                        <Link to={`/customers/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{fullName(c)}</Link>
                        <p className="text-xs text-slate-500">{c.customerNo} · {c.phone}</p>
                      </div>
                    ),
                  },
                  { key: 'status', label: 'Status', render: (c) => c.status?.charAt(0) + c.status?.slice(1).toLowerCase() },
                  { key: 'loans', label: 'Open loans', align: 'right', render: (c) => c.openLoans?.count || '—' },
                  { key: 'owed', label: 'Owed', align: 'right', render: (c) => (c.openLoans?.owed ? money(c.openLoans.owed) : '—') },
                ]}
              />
            </>
          )}
        </Card>
      )}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Confirm the transfer"
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Transfer</Button></>}
      >
        <p className="text-sm text-slate-700">
          Move <b>{plural(chosen.length, 'customer')}</b> from <b>{from?.name}</b> to <b>{to?.name}</b>?
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>{withLoans ? <>{plural(withLoans, 'customer has', 'customers have')} open loans ({money(owed)} owed). {moveLoans ? `Those loans move to ${to?.name} too.` : 'Those loans stay with the officer who has them now.'}</> : chosen.length === 1 ? 'They have no open loan.' : 'None of them has an open loan.'}</li>
          <li>{to?.name} sees them straight away{from?.id !== 'none' ? `; ${from?.name} no longer does` : ''}.</li>
          {reason && <li>Reason: {reason}</li>}
        </ul>
      </Modal>
    </>
  );
}
