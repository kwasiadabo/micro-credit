import { companyWide } from '@mc/shared';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { toOptions, useBranches } from '../../lib/lookups.js';
import { money, todayIso } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, PageHeader, Select } from '../../components/ui.jsx';
import { AccountSelect, CONTROL_KEYS, toMinor, useBookStatus, useGlAccounts } from './common.jsx';

const KINDS = {
  payment: { title: 'Payment voucher', subtitle: 'Money paid out: expenses, supplier bills, salaries, loan repayments to lenders.', cashLabel: 'Paid from *', linesLabel: 'Paid for', payee: 'Paid to' },
  receipt: { title: 'Receipt voucher', subtitle: 'Money received other than from loans and collateral: capital, borrowings, other income.', cashLabel: 'Received into *', linesLabel: 'Received for', payee: 'Received from' },
  transfer: { title: 'Transfer', subtitle: 'Move money between cash, bank and mobile money accounts — banking the day\'s cash, withdrawing from the bank, or sending float to a branch.' },
  journal: { title: 'Manual journal', subtitle: 'Corrections, accruals, depreciation and reclassifications. Always approved by a second person.' },
};
const inv = ['journals', 'accounting-dashboard', 'gl-accounts', 'report'];
const blankLine = { accountId: '', amount: '', debit: '', credit: '', memo: '' };

/** Fresh form per kind (switching from payment to receipt must not keep the old lines). */
export default function EntryFormRoute() {
  const { kind } = useParams();
  return <EntryFormPage key={kind} kind={kind} />;
}

function EntryFormPage({ kind }) {
  const nav = useNavigate();
  const { user } = useAuth();
  const k = KINDS[kind];
  const accounts = useGlAccounts();
  const status = useBookStatus();
  const branches = useBranches();
  const [f, setF] = useState({ date: todayIso(), cashAccountId: '', fromAccountId: '', toAccountId: '', amount: '', branchId: '', payee: '', paymentMethod: '', reference: '', narration: '' });
  const [lines, setLines] = useState([{ ...blankLine }, ...(kind === 'journal' ? [{ ...blankLine }] : [])]);
  const save = useAction(
    () => {
      const common = { date: f.date, reference: f.reference || null, narration: f.narration };
      if (kind === 'transfer') return api.post('/accounting/transfers', { ...common, fromAccountId: f.fromAccountId, toAccountId: f.toAccountId, amount: f.amount });
      if (kind === 'journal') return api.post('/accounting/journals', { ...common, branchId: f.branchId || null, lines: lines.filter((l) => l.accountId).map((l) => ({ accountId: l.accountId, debit: l.debit || undefined, credit: l.credit || undefined, memo: l.memo || null })) });
      return api.post('/accounting/vouchers', { ...common, type: kind.toUpperCase(), cashAccountId: f.cashAccountId, branchId: f.branchId || null, payee: f.payee || null, paymentMethod: f.paymentMethod || null, lines: lines.filter((l) => l.accountId).map((l) => ({ accountId: l.accountId, amount: l.amount, memo: l.memo || null })) });
    },
    { success: (j) => (j.status === 'PENDING' ? `${j.journalNo} saved — waiting for approval` : `${j.journalNo} posted`), invalidate: inv, onSuccess: (j) => nav(`/accounting/journals/${j.id}`) },
  );

  if (!k) return <Navigate to="/accounting" replace />;
  if (accounts.isLoading || status.isLoading) return <Loading />;
  const all = accounts.data ?? [];
  const cash = (a) => a.isCash;
  const postable = (a) => !CONTROL_KEYS.includes(a.systemKey);
  const set = (key) => (e) => setF({ ...f, [key]: e?.target ? e.target.value : e });
  const setLine = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const company = companyWide(user);
  const cashAccount = all.find((a) => a.id === f.cashAccountId);

  const total = kind === 'transfer' ? toMinor(f.amount) : lines.reduce((a, l) => a + toMinor(l.amount), 0);
  const dr = lines.reduce((a, l) => a + toMinor(l.debit), 0);
  const cr = lines.reduce((a, l) => a + toMinor(l.credit), 0);
  const limit = status.data?.voucherApprovalLimit ?? 0;
  // What still stops the entry being posted, in words (shown beside the button, which stays grey until it's empty).
  const typed = (v) => String(v ?? '').trim() !== '';
  const notAmount = (v) => typed(v) && toMinor(v) <= 0;
  const missing = [];
  if (kind === 'transfer') {
    if (!f.fromAccountId) missing.push('choose where the money comes from');
    if (!f.toAccountId) missing.push('choose where it goes');
    if (f.fromAccountId && f.fromAccountId === f.toAccountId) missing.push('choose two different accounts');
    if (notAmount(f.amount)) missing.push(`"${f.amount}" is not an amount`);
    else if (total <= 0) missing.push('enter the amount');
  } else if (kind === 'journal') {
    lines.forEach((l, i) => {
      if (notAmount(l.debit) || notAmount(l.credit)) missing.push(`line ${i + 1}: "${l.debit || l.credit}" is not an amount`);
      else if ((typed(l.debit) || typed(l.credit)) && !l.accountId) missing.push(`line ${i + 1}: choose the account`);
    });
    if (lines.filter((l) => l.accountId).length < 2) missing.push('at least two lines');
    if (dr === 0) missing.push('enter the amounts');
    else if (dr !== cr) missing.push('debits and credits must be equal');
  } else {
    if (!f.cashAccountId) missing.push(`choose the account it was ${kind === 'payment' ? 'paid from' : 'received into'}`);
    lines.forEach((l, i) => {
      if (notAmount(l.amount)) missing.push(`line ${i + 1}: "${l.amount}" is not an amount`);
      else if (typed(l.amount) && !l.accountId) missing.push(`line ${i + 1}: choose the account`);
    });
    if (total <= 0 && !lines.some((l) => notAmount(l.amount))) missing.push('enter an amount');
  }
  if (f.narration.trim().length < 3) missing.push('fill in Details (at least 3 characters)');
  const ready = missing.length === 0;
  const needsApproval = kind === 'journal' || total > limit;

  return (
    <>
      <PageHeader
        back={<Link to="/accounting/journals" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Vouchers &amp; journals</Link>}
        title={k.title}
        subtitle={k.subtitle}
        actions={
          <div className="flex flex-col items-end gap-1">
            <Button disabled={!ready} loading={save.isPending} onClick={() => save.mutate()}>{needsApproval ? 'Save for approval' : 'Post'}{kind === 'journal' ? '' : ` · ${money(total)}`}</Button>
            {!ready && <p className="max-w-80 text-right text-xs text-slate-500" data-testid="missing">Still needed: {missing.join('; ')}.</p>}
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Details" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date"><Input type="date" max={todayIso()} value={f.date} onChange={set('date')} /></Field>
            <Field label="Reference"><Input value={f.reference} onChange={set('reference')} placeholder="Invoice, cheque or slip no." /></Field>
            {kind === 'transfer' ? (
              <>
                <Field label="From *" className="sm:col-span-2"><AccountSelect accounts={all} filter={cash} value={f.fromAccountId} onChange={set('fromAccountId')} /></Field>
                <Field label="To *" className="sm:col-span-2"><AccountSelect accounts={all} filter={(a) => cash(a) && a.id !== f.fromAccountId} value={f.toAccountId} onChange={set('toAccountId')} /></Field>
                <Field label="Amount (GH₵) *"><Input inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
              </>
            ) : kind === 'journal' ? (
              company && <Field label="Branch" className="sm:col-span-2" hint="Lines take this branch unless you change them"><Select value={f.branchId} onChange={set('branchId')} placeholder="Company level" options={toOptions(branches.data)} /></Field>
            ) : (
              <>
                <Field label={k.cashLabel} className="sm:col-span-2"><AccountSelect accounts={all} filter={cash} value={f.cashAccountId} onChange={set('cashAccountId')} placeholder="Cash, bank or mobile money" /></Field>
                {company && cashAccount && !cashAccount.branchId && <Field label="For branch" className="sm:col-span-2" hint="Which branch's books carry this"><Select value={f.branchId} onChange={set('branchId')} placeholder="Company level" options={toOptions(branches.data)} /></Field>}
                <Field label={k.payee}><Input value={f.payee} onChange={set('payee')} /></Field>
                <Field label="Method"><Select value={f.paymentMethod} onChange={set('paymentMethod')} placeholder="—" options={['CASH', 'CHEQUE', 'BANK_TRANSFER', 'MOBILE_MONEY'].map((m) => ({ value: m, label: m.replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) }))} /></Field>
              </>
            )}
            <Field label="Details *" className="sm:col-span-2"><Input value={f.narration} onChange={set('narration')} placeholder={kind === 'payment' ? 'e.g. Office rent for December' : kind === 'receipt' ? 'e.g. Additional share capital' : kind === 'transfer' ? 'e.g. Day\'s cash banked' : 'e.g. Depreciation for November'} /></Field>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {kind === 'journal' ? 'Manual journals always wait for approval by the accountant or an administrator other than you.' : `Up to ${money(limit)} posts immediately; larger amounts wait for approval by someone other than you.`}
          </p>
        </Card>

        {kind !== 'transfer' && (
          <Card title={kind === 'journal' ? 'Lines' : k.linesLabel} className="lg:col-span-3" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setLines((ls) => [...ls, { ...blankLine }])}>Add line</Button>}>
            <div className="space-y-2">
              {lines.map((l, i) => (
                <div key={i} className={`grid grid-cols-2 gap-2 ${kind === 'journal' ? 'sm:grid-cols-[minmax(0,2.2fr)_7rem_7rem_minmax(0,1.2fr)_auto]' : 'sm:grid-cols-[minmax(0,2.2fr)_8rem_minmax(0,1.4fr)_auto]'}`}>
                  <AccountSelect className="col-span-2 sm:col-span-1" accounts={all} filter={kind === 'journal' ? postable : (a) => postable(a) && !cash(a)} value={l.accountId} onChange={(v) => setLine(i, { accountId: v })} aria-label={`Account, line ${i + 1}`} />
                  {kind === 'journal' ? (
                    <>
                      <Input inputMode="decimal" placeholder="Debit" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value, credit: '' })} aria-label={`Debit, line ${i + 1}`} />
                      <Input inputMode="decimal" placeholder="Credit" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value, debit: '' })} aria-label={`Credit, line ${i + 1}`} />
                    </>
                  ) : (
                    <Input inputMode="decimal" placeholder="Amount" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} aria-label={`Amount, line ${i + 1}`} />
                  )}
                  <Input placeholder="Memo" value={l.memo} onChange={(e) => setLine(i, { memo: e.target.value })} aria-label={`Memo, line ${i + 1}`} />
                  <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove line" disabled={lines.length <= (kind === 'journal' ? 2 : 1)} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} />
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-between border-t border-slate-100 pt-3 text-sm font-semibold">
              {kind === 'journal' ? (
                <>
                  <span className={dr === cr ? 'text-emerald-700' : 'text-rose-600'}>{dr === cr ? (dr ? 'Balanced' : 'Enter the amounts') : `Out of balance by ${money(Math.abs(dr - cr))}`}</span>
                  <span className="tabular-nums">Dr {money(dr)} · Cr {money(cr)}</span>
                </>
              ) : (
                <>
                  <span>Total</span>
                  <span className="tabular-nums">{money(total)}</span>
                </>
              )}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
