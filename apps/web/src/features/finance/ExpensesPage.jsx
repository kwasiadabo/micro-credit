import { companyWide } from '@mc/shared';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BarChart3, Check, Pencil, Paperclip, Plus, ReceiptText, Tags, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi, useList } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { date, dateTime, humanize, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, DescList, ErrorBox, Field, Input, Loading, Modal, PageHeader, Pagination, Select, StatusBadge, Table, pageStart } from '../../components/ui.jsx';
import { toMinor } from '../accounting/common.jsx';
import { ReasonModal } from '../accounting/JournalDetailPage.jsx';

const inv = ['expenses', 'expense', 'expense-options', 'expense-categories', 'journal', 'journals', 'accounting-dashboard', 'gl-accounts', 'report'];
const METHODS = ['CASH', 'MOBILE_MONEY', 'CHEQUE', 'BANK_TRANSFER'];
const monthStart = () => `${todayIso().slice(0, 8)}01`;
const useOptions = () => useApi('expense-options', '/expenses/options', undefined, { staleTime: 30_000 });

const ExpenseStatus = ({ status }) => (status === 'PENDING' ? <Badge tone="amber">Awaiting approval</Badge> : status === 'POSTED' ? <Badge tone="green">Recorded</Badge> : <StatusBadge status={status} />);

/**
 * What the entry does to the books, line by line and in plain words: the expense side (income statement) and the
 * money that went out (balance sheet). Lines: [{ account: { name, type, isCash }, debit, credit, memo }].
 */
export function AccountingEffect({ lines, pending }) {
  const dr = lines.reduce((a, l) => a + (l.debit || 0), 0);
  const cr = lines.reduce((a, l) => a + (l.credit || 0), 0);
  const expense = lines.filter((l) => l.account?.type === 'EXPENSE' && l.debit);
  const paidFrom = lines.filter((l) => l.credit && l.account);
  return (
    <div className="space-y-4">
      {pending && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">Waiting for approval: none of this is in the books until someone else approves it.</p>}
      <div className="overflow-hidden rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr><th className="px-3 py-2 text-left font-medium">Account</th><th className="px-3 py-2 text-right font-medium">Debit</th><th className="px-3 py-2 text-right font-medium">Credit</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="px-3 py-2">
                  {l.account ? <span><span className="font-mono text-xs text-slate-400">{l.account.code}</span> {l.account.name}</span> : <span className="text-slate-400">Choose…</span>}
                  {l.memo && <span className="block text-xs text-slate-500">{l.memo}</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{l.debit ? money(l.debit) : ''}</td>
                <td className="px-3 py-2 text-right tabular-nums">{l.credit ? money(l.credit) : ''}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-50 text-sm font-semibold">
            <tr><td className="px-3 py-2">Total</td><td className="px-3 py-2 text-right tabular-nums">{money(dr)}</td><td className="px-3 py-2 text-right tabular-nums">{money(cr)}</td></tr>
          </tfoot>
        </table>
      </div>
      <ul className="space-y-2 text-sm text-slate-700">
        {expense.map((l, i) => (
          <li key={`e${i}`} className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-rose-500" /><span><b>{l.account.name}</b> goes up by {money(l.debit)}. <span className="text-slate-500">Income statement: expenses up, profit for the period down by {money(l.debit)}.</span></span></li>
        ))}
        {paidFrom.map((l, i) => (
          <li key={`c${i}`} className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-sky-500" /><span><b>{l.account.name}</b> goes down by {money(l.credit)}. <span className="text-slate-500">Balance sheet: cash and bank down by {money(l.credit)}.</span></span></li>
        ))}
      </ul>
      {dr > 0 && dr === cr && (
        <p className="text-xs text-slate-500">Both sides are {money(dr)}: assets fall and, through the lower profit, equity falls by the same amount, so the books stay balanced.</p>
      )}
    </div>
  );
}

// --- List ------------------------------------------------------------------------------------------------------------
export default function ExpensesPage() {
  const nav = useNavigate();
  const { user, can } = useAuth();
  const company = companyWide(user);
  const options = useOptions();
  const branches = useBranches();
  const [f, setF] = useState({ from: monthStart(), to: todayIso(), branchId: '', categoryId: '', status: '', q: '' });
  const [page, setPage] = useState(1);
  const params = { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), page, pageSize: 25 };
  const list = useList('expenses', '/expenses', params);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(1); };
  const data = list.data?.data;
  const summary = data?.summary;
  const top = summary?.byCategory?.[0]?.amount || 1;

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle="What the company spends on running itself: rent, fuel, airtime, stationery, repairs. Each one is booked to its category and to the cash it came from."
        actions={
          <div className="flex flex-wrap gap-2">
            {can('reports.view') && <Button variant="secondary" icon={BarChart3} onClick={() => nav('/reports?group=Expenses')}>Reports</Button>}
            {can('accounting.manage') && <Button variant="secondary" icon={Tags} onClick={() => nav('/expenses/categories')}>Categories</Button>}
            {can('expenses.record') && <Button icon={Plus} onClick={() => nav('/expenses/new')}>Record expense</Button>}
          </div>
        }
      />
      <Card className="mb-5">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="From"><Input type="date" value={f.from} max={f.to || todayIso()} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={f.to} min={f.from} max={todayIso()} onChange={set('to')} /></Field>
          {company && <Field label="Branch"><Select value={f.branchId} onChange={set('branchId')} placeholder="All branches" options={toOptions(branches.data)} /></Field>}
          <Field label="Category"><Select value={f.categoryId} onChange={set('categoryId')} placeholder="All categories" options={(options.data?.categories ?? []).map((c) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Status"><Select value={f.status} onChange={set('status')} placeholder="Any" options={[{ value: 'POSTED', label: 'Recorded' }, { value: 'PENDING', label: 'Awaiting approval' }, { value: 'REJECTED', label: 'Rejected' }]} /></Field>
          <Field label="Search"><Input value={f.q} onChange={set('q')} placeholder="Paid to, details, ref." /></Field>
        </div>
      </Card>

      {summary && (
        <div className="mb-5 grid gap-5 lg:grid-cols-3">
          <Card title="Spent in this period">
            <p className="text-2xl font-semibold tabular-nums text-slate-900">{money(summary.total)}</p>
            <p className="mt-1 text-xs text-slate-500">{date(f.from)} to {date(f.to)} · recorded expenses only</p>
            {summary.pending.count > 0 && <p className="mt-3 text-sm text-amber-700">{summary.pending.count} awaiting approval: {money(summary.pending.amount)}</p>}
          </Card>
          <Card title="By category" className="lg:col-span-2">
            {summary.byCategory.length ? (
              <ul className="space-y-2">
                {summary.byCategory.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="w-full text-left" onClick={() => { setF({ ...f, categoryId: String(c.id) }); setPage(1); }}>
                      <div className="flex justify-between text-sm"><span>{c.name}</span><span className="tabular-nums">{money(c.amount)} <span className="text-xs text-slate-400">{summary.total ? Math.round((c.amount / summary.total) * 100) : 0}%</span></span></div>
                      <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${Math.max(2, (c.amount / top) * 100)}%` }} /></div>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">Nothing recorded in this period.</p>}
          </Card>
        </div>
      )}

      <Card bodyClassName="p-0">
        {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : (
          <>
            <Table
              rows={data?.rows ?? []}
              startIndex={pageStart(list.data?.meta)}
              onRowClick={(e) => nav(`/expenses/${e.id}`)}
              empty="No expenses match these filters."
              columns={[
                { key: 'date', label: 'Date', render: (e) => date(e.date) },
                { key: 'narration', label: 'Details', primary: true, render: (e) => <span>{e.narration}{e.payee && <span className="block text-xs text-slate-500">Paid to {e.payee}</span>}</span> },
                { key: 'categories', label: 'Category', render: (e) => e.categories.join(', ') },
                ...(company ? [{ key: 'branch', label: 'Branch', hideOnMobile: true, render: (e) => e.branch?.name ?? 'Company' }] : []),
                { key: 'receipt', label: 'Receipt', hideOnMobile: true, render: (e) => (e.hasReceipt ? <Paperclip className="size-4 text-slate-500" aria-label="Receipt attached" /> : <span className="text-xs text-slate-400">None</span>) },
                { key: 'status', label: 'Status', render: (e) => <ExpenseStatus status={e.status} /> },
                { key: 'total', label: 'Amount', align: 'right', render: (e) => money(e.total) },
              ]}
            />
            <Pagination meta={list.data?.meta} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}

// --- Record ----------------------------------------------------------------------------------------------------------
const blank = { categoryId: '', amount: '', memo: '' };

export function NewExpensePage() {
  const nav = useNavigate();
  const { user } = useAuth();
  const options = useOptions();
  const branches = useBranches();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [f, setF] = useState({ date: todayIso(), payFromId: '', branchId: '', payee: '', paymentMethod: 'CASH', reference: '', narration: '' });
  const [lines, setLines] = useState([{ ...blank }]);
  const save = useAction(
    async () => {
      const e = await api.post('/expenses', {
        date: f.date, payFromId: Number(payFromId), branchId: f.branchId ? Number(f.branchId) : null, payee: f.payee || null, paymentMethod: f.paymentMethod || null,
        reference: f.reference || null, narration: f.narration, lines: lines.filter((l) => l.categoryId).map((l) => ({ categoryId: Number(l.categoryId), amount: l.amount, memo: l.memo || null })),
      });
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        await api.post(`/expenses/${e.id}/receipt`, fd);
      }
      return e;
    },
    { success: (e) => (e.status === 'PENDING' ? 'Expense saved: waiting for approval' : 'Expense recorded'), invalidate: inv, onSuccess: (e) => nav(`/expenses/${e.id}`) },
  );

  if (options.isLoading) return <Loading />;
  if (options.error) return <ErrorBox error={options.error} />;
  const o = options.data;
  const payFromId = f.payFromId || (o.payFrom.length === 1 ? String(o.payFrom[0].id) : '');
  const from = o.payFrom.find((a) => a.id === Number(payFromId));
  const category = (cid) => o.categories.find((c) => c.id === Number(cid));
  const setLine = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const total = lines.reduce((a, l) => a + toMinor(l.amount), 0);
  const needsApproval = total > o.approvalLimit;
  const typed = (v) => String(v ?? '').trim() !== '';
  const missing = [];
  lines.forEach((l, i) => {
    const n = lines.length > 1 ? `line ${i + 1}: ` : '';
    if (typed(l.amount) && toMinor(l.amount) <= 0) missing.push(`${n}"${l.amount}" is not an amount`);
    else if (l.categoryId && !typed(l.amount)) missing.push(`${n}enter the amount`);
    else if (typed(l.amount) && !l.categoryId) missing.push(`${n}choose the category`);
  });
  if (!lines.some((l) => l.categoryId || typed(l.amount))) missing.push('choose a category and enter the amount');
  if (!payFromId) missing.push('choose where it was paid from');
  if (f.narration.trim().length < 3) missing.push('fill in Details (at least 3 characters)');
  const ready = o.booksOpen && missing.length === 0 && total > 0;
  const preview = [
    ...lines.filter((l) => l.categoryId || toMinor(l.amount)).map((l) => {
      const c = category(l.categoryId);
      return { account: c && { ...c, type: 'EXPENSE' }, debit: toMinor(l.amount), memo: l.memo };
    }),
    { account: from && { ...from, isCash: true }, credit: total },
  ];

  return (
    <>
      <PageHeader
        back={<Link to="/expenses" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Expenses</Link>}
        title="Record an expense"
        subtitle="Money spent on running the company. Choose what it was for and where the money came from; the books are updated for you."
        actions={
          <div className="flex flex-col items-end gap-1">
            <Button disabled={!ready} loading={save.isPending} onClick={() => save.mutate()}>{needsApproval ? 'Save for approval' : 'Record'} · {money(total)}</Button>
            {o.booksOpen && missing.length > 0 && <p className="max-w-80 text-right text-xs text-slate-500" data-testid="missing">Still needed: {missing.join('; ')}.</p>}
          </div>
        }
      />
      {!o.booksOpen && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">The books are not open yet. The accountant enters the opening balances first (Accounting → Opening balances); then expenses can be recorded.</p>}
      {!o.payFrom.length && o.booksOpen && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">There is no cash account you can pay from. Ask the accountant.</p>}
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="What was it for?" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setLines((ls) => [...ls, { ...blank }])}>Split</Button>}>
            <div className="space-y-2">
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,2fr)_8rem_minmax(0,1.4fr)_auto]">
                  <Select className="col-span-2 sm:col-span-1" value={l.categoryId} onChange={(e) => setLine(i, { categoryId: e.target.value })} placeholder="Category" options={o.categories.map((c) => ({ value: c.id, label: c.name }))} aria-label={`Category, line ${i + 1}`} />
                  <Input inputMode="decimal" placeholder="Amount (GH₵)" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} aria-label={`Amount, line ${i + 1}`} />
                  <Input placeholder="Note (optional)" value={l.memo} onChange={(e) => setLine(i, { memo: e.target.value })} aria-label={`Note, line ${i + 1}`} />
                  <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove line" disabled={lines.length <= 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} />
                </div>
              ))}
            </div>
            {lines.map((l) => category(l.categoryId)?.description).filter(Boolean).map((d, i) => <p key={i} className="mt-2 text-xs text-slate-500">{d}</p>)}
          </Card>
          <Card title="Details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Details *" className="sm:col-span-2"><Input value={f.narration} onChange={set('narration')} placeholder="e.g. Fuel for field visits, week 2" /></Field>
              <Field label="Paid from *">
                <Select value={payFromId} onChange={set('payFromId')} placeholder="Cash, bank or mobile money" options={o.payFrom.map((a) => ({ value: a.id, label: a.name }))} />
              </Field>
              <Field label="Date"><Input type="date" min={o.booksClosedThrough ?? o.booksOpenedDate ?? undefined} max={todayIso()} value={f.date} onChange={set('date')} /></Field>
              {companyWide(user) && from && !from.branchId && <Field label="For branch" className="sm:col-span-2" hint="Which branch's books carry this"><Select value={f.branchId} onChange={set('branchId')} placeholder="Company level" options={toOptions(branches.data)} /></Field>}
              <Field label="Paid to"><Input value={f.payee} onChange={set('payee')} placeholder="Shop, supplier or person" /></Field>
              <Field label="How it was paid"><Select value={f.paymentMethod} onChange={set('paymentMethod')} options={METHODS.map((m) => ({ value: m, label: humanize(m) }))} /></Field>
              <Field label="Receipt or invoice no."><Input value={f.reference} onChange={set('reference')} /></Field>
              <Field label="Receipt" hint="Photo or PDF, up to 5 MB">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Receipt file" />
                <Button variant="secondary" icon={Paperclip} onClick={() => fileRef.current?.click()}>{file ? file.name.slice(0, 28) : 'Attach receipt'}</Button>
              </Field>
            </div>
            <p className="mt-3 text-xs text-slate-500">Up to {money(o.approvalLimit)} is recorded at once; more waits for approval by someone other than you.</p>
          </Card>
        </div>
        <Card title="Accounting effect" className="lg:col-span-2" hint="The entry this makes in the books, before you save it.">
          <AccountingEffect lines={preview} pending={needsApproval && total > 0} />
        </Card>
      </div>
    </>
  );
}

// --- One expense -----------------------------------------------------------------------------------------------------
export function ExpenseDetailPage() {
  const { id } = useParams();
  const { can, user } = useAuth();
  const fileRef = useRef(null);
  const [rejecting, setRejecting] = useState(false);
  const { data: e, isLoading, error } = useApi('expense', `/expenses/${id}`);
  const approve = useAction(() => api.post(`/accounting/journals/${id}/approve`), { success: 'Approved: now in the books', invalidate: inv });
  const attach = useAction(
    (file) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post(`/expenses/${id}/receipt`, fd);
    },
    { success: 'Receipt attached', invalidate: inv },
  );
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const canDecide = e.status === 'PENDING' && can('accounting.approve') && can('accounting.view') && e.createdBy !== user.id;
  const canAttach = can('expenses.record') && (!e.hasReceipt || can('accounting.post'));

  return (
    <>
      <PageHeader
        back={<Link to="/expenses" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Expenses</Link>}
        title={<span className="flex items-center gap-3">{e.narration} <ExpenseStatus status={e.status} /></span>}
        subtitle={`${e.journalNo} · ${money(e.total)} · ${e.categories.join(', ')}`}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canDecide && (
              <>
                <Button variant="secondary" icon={X} onClick={() => setRejecting(true)}>Reject</Button>
                <Button variant="success" icon={Check} loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button>
              </>
            )}
            {e.status === 'PENDING' && e.createdBy === user.id && <span className="max-w-64 text-right text-xs text-slate-500">You recorded this, so someone else must approve it.</span>}
            {e.hasReceipt && <Button variant="secondary" icon={ReceiptText} onClick={() => api.file(`/expenses/${id}/receipt`)}>View receipt</Button>}
            {canAttach && (
              <>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden" onChange={(ev) => { const file = ev.target.files?.[0]; ev.target.value = ''; if (file) attach.mutate(file); }} aria-label="Receipt file" />
                <Button variant="secondary" icon={Paperclip} loading={attach.isPending} onClick={() => fileRef.current?.click()}>{e.hasReceipt ? 'Replace receipt' : 'Attach receipt'}</Button>
              </>
            )}
          </div>
        }
      />
      {e.status === 'REJECTED' && <p className="mb-4 rounded-lg bg-rose-50 px-4 py-2.5 text-sm text-rose-800 ring-1 ring-rose-200">Rejected by {e.approver?.name}: {e.rejectedReason}. Nothing was put in the books.</p>}
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Details" className="lg:col-span-2">
          <DescList
            cols={1}
            items={[
              ['Date', date(e.date)],
              ['Paid to', e.payee ?? '—'],
              ['How it was paid', humanize(e.paymentMethod) || '—'],
              ['Receipt or invoice no.', e.reference ?? '—'],
              ['Branch', e.branch?.name ?? 'Company'],
              ['Recorded by', `${e.creator?.name ?? '—'} · ${dateTime(e.createdAt)}`],
              e.approver && e.status === 'POSTED' && ['Approved by', `${e.approver.name} · ${dateTime(e.approvedAt)}`],
              ['Receipt', e.hasReceipt ? e.attachmentName : 'None attached'],
            ].filter(Boolean)}
          />
          {can('accounting.view') && <Link to={`/accounting/journals/${e.id}`} className="mt-4 inline-block text-sm text-brand-700 underline">Open in vouchers &amp; journals</Link>}
        </Card>
        <Card title="Accounting effect" className="lg:col-span-3">
          <AccountingEffect lines={e.lines} pending={e.status === 'PENDING'} />
        </Card>
      </div>
      {rejecting && <ReasonModal title="Reject this expense?" label="Reason *" danger invalidate={inv} action={(reason) => api.post(`/accounting/journals/${id}/reject`, { reason })} onClose={() => setRejecting(false)} />}
    </>
  );
}

// --- Categories (setup) ----------------------------------------------------------------------------------------------
function CategoryModal({ category, onClose }) {
  const [f, setF] = useState({ name: category?.name ?? '', description: category?.description ?? '' });
  const save = useAction(
    () => (category ? api.put(`/expenses/categories/${category.id}`, { name: f.name, description: f.description || null }) : api.post('/expenses/categories', { name: f.name, description: f.description || null })),
    { success: category ? 'Category saved' : 'Category added', invalidate: inv, onSuccess: onClose },
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={category ? `Edit ${category.name}` : 'New expense category'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={f.name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}
    >
      <div className="grid gap-3">
        <Field label="Name *"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Security services" autoFocus /></Field>
        <Field label="What goes here" hint="Shown under the category when staff record an expense"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Night watchmen and guards" /></Field>
        {!category && <p className="text-xs text-slate-500">It is added to the chart of accounts as an expense account with the next free code, and appears on the income statement.</p>}
        {category && <p className="text-xs text-slate-500">Renaming changes the name everywhere, including past expenses and the financial reports.</p>}
      </div>
    </Modal>
  );
}

export function ExpenseCategoriesPage() {
  const [modal, setModal] = useState(null);
  const list = useApi('expense-categories', '/expenses/categories');
  const toggle = useAction((c) => api.put(`/expenses/categories/${c.id}`, { offered: !c.offered }), { success: (c) => (c.expenseCategory ? `${c.name} is offered again` : `${c.name} is no longer offered`), invalidate: inv });
  return (
    <>
      <PageHeader
        back={<Link to="/expenses" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Expenses</Link>}
        title="Expense categories"
        subtitle="What staff can choose when they record an expense. Each category is an expense account in the books, so spending on it shows on the income statement."
        actions={<Button icon={Plus} onClick={() => setModal({})}>New category</Button>}
      />
      <Card bodyClassName="p-0">
        {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : (
          <Table
            rows={list.data}
            empty="No expense categories yet."
            columns={[
              { key: 'name', label: 'Category', primary: true, render: (c) => <span>{c.name}{c.description && <span className="block text-xs text-slate-500">{c.description}</span>}</span> },
              { key: 'code', label: 'Account', hideOnMobile: true, render: (c) => <span className="font-mono text-xs text-slate-500">{c.code}</span> },
              { key: 'spent', label: 'Spent this year', align: 'right', render: (c) => money(c.spent) },
              { key: 'offered', label: 'Offered', render: (c) => (!c.active ? <Badge tone="slate">Account inactive</Badge> : c.offered ? <Badge tone="green">Yes</Badge> : <Badge tone="slate">Hidden</Badge>) },
              {
                key: 'actions',
                label: '',
                align: 'right',
                render: (c) => (
                  <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button size="sm" variant="ghost" icon={Pencil} aria-label={`Edit ${c.name}`} onClick={() => setModal(c)} />
                    {c.active && <Button size="sm" variant="secondary" loading={toggle.isPending && toggle.variables?.id === c.id} onClick={() => toggle.mutate(c)}>{c.offered ? 'Hide' : 'Offer'}</Button>}
                  </span>
                ),
              },
            ]}
          />
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Hiding a category stops new expenses being recorded against it; what was spent on it stays in the books and reports. Salaries, depreciation, provisions, interest and cash shortages are booked by the app itself and are not listed.</p>
      {modal && <CategoryModal category={modal.id ? modal : null} onClose={() => setModal(null)} />}
    </>
  );
}
