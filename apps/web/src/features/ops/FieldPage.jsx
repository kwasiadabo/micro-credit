import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudOff, Download, MapPin, Phone, RefreshCw, Search, Wifi } from 'lucide-react';
import { api } from '../../lib/api.js';
import { askRecordAgain } from '../../lib/confirmDuplicate.js';
import { useAuth } from '../../lib/auth.jsx';
import { useFieldApp } from '../../lib/fieldApp.js';
import { dateTime, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Textarea } from '../../components/ui.jsx';

/*
 * Field app: works without signal. The day's collection list is downloaded to the phone; payments and visit
 * notes are queued on the phone (each with its own reference, so syncing twice never posts twice) and sent
 * when there is a connection — automatically when the phone comes back online.
 */
const BUNDLE = 'mc.field.bundle';
const QUEUE = 'mc.field.queue';
const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const toMinor = (v) => Math.round(Number(String(v).replace(/,/g, '')) * 100);
/** One send at a time (a save, the online event and the Send button can all start one); a call meanwhile runs after it. */
let sending = null;
let sendAgain = false;
/** Refused by the office in a way sending again won't change: they wait for the officer, never resent on their own. */
// Payments once refused as "before the first due date" are no longer held: they are sent again and taken.
const HELD = new Set(['POSSIBLE_DUPLICATE', 'LOAN_GONE']);

/** Best-effort position (a few seconds at most); null if refused or unavailable. */
const position = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ latitude: Number(p.coords.latitude.toFixed(6)), longitude: Number(p.coords.longitude.toFixed(6)) }), () => resolve(null), { timeout: 5000, maximumAge: 60_000 });
  });

function RecordModal({ row, kind, onSave, onClose }) {
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({ amount: row.remaining ? (row.remaining / 100).toFixed(2) : '', method: 'CASH', type: 'VISIT', outcome: 'REACHED', note: '', promiseDate: '', promiseAmount: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const promise = f.outcome === 'PROMISED';
  const ok = kind === 'PAYMENT' ? toMinor(f.amount) > 0 : !promise || (f.promiseDate && f.promiseAmount);
  return (
    <Modal open onClose={onClose} title={`${kind === 'PAYMENT' ? 'Payment' : 'Visit'} — ${row.customer}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!ok || saving} onClick={() => { if (saving) return; setSaving(true); onSave(f); }}>Save on this phone</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{row.loanNo} · to collect {money(row.toCollect)}{row.arrears ? ` (arrears ${money(row.arrears)})` : ''}</p>
      {kind === 'PAYMENT' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (GH₵)"><Input inputMode="decimal" value={f.amount} onChange={set('amount')} autoFocus /></Field>
          <Field label="Method"><Select value={f.method} onChange={set('method')} options={[{ value: 'CASH', label: 'Cash' }, { value: 'MOBILE_MONEY', label: 'Mobile money' }]} /></Field>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Contact"><Select value={f.type} onChange={set('type')} options={[{ value: 'VISIT', label: 'Visit' }, { value: 'CALL', label: 'Call' }]} /></Field>
          <Field label="Outcome"><Select value={f.outcome} onChange={set('outcome')} options={['REACHED', 'PROMISED', 'NOT_FOUND', 'NO_ANSWER', 'REFUSED', 'TRAVELLED'].map((o) => ({ value: o, label: o.replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) }))} /></Field>
          {promise && <Field label="Promised date"><Input type="date" min={todayIso()} value={f.promiseDate} onChange={set('promiseDate')} /></Field>}
          {promise && <Field label="Promised amount (GH₵)"><Input inputMode="decimal" value={f.promiseAmount} onChange={set('promiseAmount')} /></Field>}
          <Field label="Notes" className="col-span-2"><Textarea value={f.note} onChange={set('note')} /></Field>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Saved on the phone first and sent when there is signal. The location is recorded if you allow it.</p>
    </Modal>
  );
}

export default function FieldPage() {
  const { user } = useAuth();
  const [online, setOnline] = useState(navigator.onLine);
  // A list downloaded by someone else on this phone is not this officer's list.
  const [bundle, setBundle] = useState(() => { const b = read(BUNDLE, null); return b && b.userId === user.id ? b : null; });
  const [queue, setQueue] = useState(() => read(QUEUE, []));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);

  const saveQueue = (next) => { setQueue(next); write(QUEUE, next); };
  // Switched off in Operations settings: no list on the phone and nothing new recorded, but what is already
  // recorded here can still be sent, so money collected reaches the office.
  const [enabled, confirmed] = useFieldApp();
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  useEffect(() => {
    if (enabled) { if (navigator.onLine) download(); return; }
    if (!confirmed) return; // not yet heard from the office: keep the list in case it is still on
    setBundle(null);
    try { localStorage.removeItem(BUNDLE); } catch { /* storage blocked */ }
  }, [enabled, confirmed]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = useCallback(async () => {
    setBusy(true);
    try {
      const b = { ...(await api.get('/ops/field/bundle')), userId: user.id };
      setBundle(b);
      write(BUNDLE, b);
      setMessage({ ok: true, text: `Downloaded ${b.rows.length} customers to collect from.` });
    } catch (err) {
      setMessage({ ok: false, text: err.status ? err.message : 'No connection — using the list already on this phone.' });
    } finally {
      setBusy(false);
    }
  }, [user.id]);

  const sendOnce = useCallback(async () => {
    const pending = read(QUEUE, []).filter((i) => !i.done && !HELD.has(i.code));
    if (!pending.length) return;
    setBusy(true);
    try {
      const { results } = await api.post('/ops/field/sync', { items: pending.map(({ done, error, code, label, receiptNo, ...item }) => item) });
      const byRef = new Map(results.map((r) => [r.clientRef, r]));
      const next = read(QUEUE, []).map((i) => {
        const r = byRef.get(i.clientRef);
        return r ? { ...i, done: r.ok, error: r.ok ? null : r.error, code: r.ok ? null : r.code ?? null, receiptNo: r.receiptNo ?? i.receiptNo } : i;
      });
      saveQueue(next);
      const failed = results.filter((r) => !r.ok).length;
      setMessage({ ok: !failed, text: failed ? `${results.length - failed} sent, ${failed} need attention (see below).` : `${results.length} sent to the office.` });
    } catch (err) {
      setMessage({ ok: false, text: err.status ? err.message : 'Still no connection — everything stays on this phone until there is signal.' });
    } finally {
      setBusy(false);
    }
  }, []);

  const sync = useCallback(async () => {
    if (sending) { sendAgain = true; return sending; }
    sending = (async () => {
      do { sendAgain = false; await sendOnce(); } while (sendAgain);
    })().finally(() => { sending = null; });
    return sending;
  }, [sendOnce]);

  useEffect(() => {
    const on = () => { setOnline(true); sync().finally(() => enabledRef.current && download()); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    // With signal the list is always fetched afresh, so loans paid off, moved or deleted at the office drop off;
    // the copy on the phone is only for working without signal.
    if (navigator.onLine) sync(); // the list itself is fetched by the effect above, while the app is switched on
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const record = async (row, kind, f) => {
    setModal(null);
    let confirmDuplicate = false;
    if (kind === 'PAYMENT') {
      // The same amount on the same loan already recorded on this phone today: ask before recording it again.
      const day = todayIso();
      const same = read(QUEUE, []).find((i) => i.type === 'PAYMENT' && i.loanId === row.loanId && toMinor(i.amount) === toMinor(f.amount) && i.capturedAt.slice(0, 10) === day);
      if (same) {
        const yes = await askRecordAgain(`${money(toMinor(f.amount))} was already recorded for ${row.customer} (${row.loanNo}) on this phone at ${dateTime(same.capturedAt)}${same.receiptNo ? `, receipt ${same.receiptNo}` : ''}. Record it as well only if this is a separate payment.`);
        if (!yes) return;
        confirmDuplicate = true;
      }
    }
    const loc = await position();
    const base = { clientRef: uuid(), loanId: row.loanId, capturedAt: new Date().toISOString(), label: `${row.customer} · ${row.loanNo}` };
    const item = kind === 'PAYMENT'
      ? { ...base, type: 'PAYMENT', amount: f.amount, method: f.method, ...(confirmDuplicate ? { confirmDuplicate: true } : {}) }
      : { ...base, type: 'ACTION', action: { type: f.type, outcome: f.outcome, note: f.note || null, promiseDate: f.outcome === 'PROMISED' ? f.promiseDate : null, promiseAmount: f.outcome === 'PROMISED' ? f.promiseAmount : null, latitude: loc?.latitude ?? null, longitude: loc?.longitude ?? null } };
    saveQueue([...read(QUEUE, []), item]);
    if (navigator.onLine) sync();
  };

  /** An item the office held (likely duplicate, or the loan is gone): record it as well, or take it off the phone. */
  const resolveHeld = (clientRef, yes) => {
    const next = read(QUEUE, []).flatMap((i) => (i.clientRef !== clientRef ? [i] : yes ? [{ ...i, confirmDuplicate: true, code: null, error: null }] : []));
    saveQueue(next);
    if (yes && navigator.onLine) sync();
  };

  const collectedHere = useMemo(() => {
    const m = new Map();
    for (const i of queue) if (i.type === 'PAYMENT') m.set(i.loanId, (m.get(i.loanId) ?? 0) + toMinor(i.amount));
    return m;
  }, [queue]);
  const rows = (bundle?.rows ?? []).filter((r) => !q || `${r.customer} ${r.loanNo} ${r.phone} ${r.location}`.toLowerCase().includes(q.toLowerCase()));
  const pending = queue.filter((i) => !i.done && !HELD.has(i.code));
  const total = queue.filter((i) => i.type === 'PAYMENT' && (bundle ? i.capturedAt.slice(0, 10) === bundle.date : true)).reduce((a, i) => a + toMinor(i.amount), 0);

  return (
    <>
      <PageHeader
        title="Field collections"
        subtitle={`${user.name}${bundle ? ` · list of ${bundle.rows.length} from ${dateTime(bundle.downloadedAt)}` : ''}`}
        actions={
          <>
            <Badge tone={online ? 'green' : 'amber'}>{online ? <span className="inline-flex items-center gap-1"><Wifi className="size-3" />Online</span> : <span className="inline-flex items-center gap-1"><CloudOff className="size-3" />Offline</span>}</Badge>
            {enabled && <Button variant="secondary" icon={Download} loading={busy} disabled={!online} onClick={download}>Refresh list</Button>}
            <Button icon={RefreshCw} loading={busy} disabled={!online || !pending.length} onClick={sync}>Send {pending.length || ''}</Button>
          </>
        }
      />
      {!enabled && (
        <Card className="mb-3">
          <p className="text-sm font-medium text-slate-900">The Field app is switched off.</p>
          <p className="mt-1 text-sm text-slate-600">Take payments at the branch or through Collections. An administrator can switch the Field app on under Operations settings.{pending.length ? ` ${pending.length} item${pending.length === 1 ? ' is' : 's are'} still on this phone: press Send when there is signal so they reach the office.` : ''}</p>
        </Card>
      )}
      {message && <p className={`mb-3 rounded-lg px-3 py-2 text-sm ring-1 ${message.ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>{message.text}</p>}
      {enabled && <>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200"><p className="text-xs text-slate-500">To visit</p><p className="font-semibold">{bundle?.rows.length ?? 0}</p></div>
        <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200"><p className="text-xs text-slate-500">Collected today</p><p className="font-semibold tabular-nums">{money(total)}</p></div>
        <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200"><p className="text-xs text-slate-500">Waiting to send</p><p className={`font-semibold ${pending.length ? 'text-amber-700' : ''}`}>{pending.length}</p></div>
      </div>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
        <Input className="pl-9" placeholder="Search name, loan, phone or place" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!bundle && <Card><p className="text-sm text-slate-500">{online ? 'Downloading the collection list…' : 'Connect once to download today\'s list; after that it works without signal.'}</p></Card>}
      <ul className="space-y-2">
        {rows.map((r) => {
          const here = collectedHere.get(r.loanId) ?? 0;
          const left = Math.max(0, r.remaining - here);
          return (
            <li key={r.loanId} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{r.customer}</p>
                  <p className="text-xs text-slate-500">{r.loanNo}{r.daysPastDue ? <span className="text-rose-600"> · {r.daysPastDue} days late</span> : ''}</p>
                  {r.location && <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><MapPin className="size-3" />{r.location}</p>}
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">To collect</p>
                  <p className={`font-semibold tabular-nums ${left ? 'text-slate-900' : 'text-emerald-700'}`}>{left ? money(left) : 'Done'}</p>
                  {here > 0 && <p className="text-[11px] text-emerald-700">{money(here)} recorded</p>}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {r.phone && <a href={`tel:${r.phone.split(' / ')[0]}`} className="inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-700 ring-1 ring-slate-200 pointer-coarse:min-h-10 pointer-coarse:px-3"><Phone className="size-3.5" />Call</a>}
                <Button size="sm" variant="secondary" onClick={() => setModal({ row: { ...r, remaining: left }, kind: 'ACTION' })}>Visit note</Button>
                <Button size="sm" onClick={() => setModal({ row: { ...r, remaining: left }, kind: 'PAYMENT' })}>Payment</Button>
              </div>
            </li>
          );
        })}
      </ul>
      </>}
      {queue.length > 0 && (
        <Card title="Recorded on this phone" className="mt-4">
          <ul className="divide-y divide-slate-100 text-sm">
            {[...queue].reverse().slice(0, 50).map((i) => (
              <li key={i.clientRef} className="flex items-start justify-between gap-2 py-2">
                <span>{i.type === 'PAYMENT' ? `${money(toMinor(i.amount))} ${i.method === 'CASH' ? 'cash' : 'MoMo'}` : `${i.action.type === 'VISIT' ? 'Visit' : 'Call'}: ${i.action.outcome.toLowerCase().replace('_', ' ')}`}<span className="block text-xs text-slate-500">{i.label} · {dateTime(i.capturedAt)}</span>{i.error && <span className="block text-xs text-rose-600">{i.error}</span>}
                  {i.code === 'POSSIBLE_DUPLICATE' && !i.done && (
                    <span className="mt-1 flex gap-2">
                      <Button size="sm" onClick={() => resolveHeld(i.clientRef, false)}>Don't record it</Button>
                      <Button size="sm" variant="secondary" onClick={() => resolveHeld(i.clientRef, true)}>Record it as well</Button>
                    </span>
                  )}
                  {i.code === 'LOAN_GONE' && !i.done && (
                    <span className="mt-1 flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => resolveHeld(i.clientRef, false)}>Remove</Button>
                    </span>
                  )}
                  {i.error && !i.done && !HELD.has(i.code) && (
                    <span className="mt-1 flex gap-2">
                      <Button size="sm" variant="ghost" onClick={() => { if (window.confirm(`Remove this from the phone? ${i.type === 'PAYMENT' ? 'The payment will not reach the office: hand the cash in and have it recorded there.' : 'The visit note will be lost.'}`)) resolveHeld(i.clientRef, false); }}>Remove</Button>
                    </span>
                  )}
                </span>
                {i.done ? <Badge tone="green">{i.receiptNo ?? 'Sent'}</Badge> : <Badge tone={i.error ? 'red' : 'amber'}>{i.error ? 'Not saved' : 'Waiting'}</Badge>}
              </li>
            ))}
          </ul>
          {queue.some((i) => i.done) && <Button className="mt-2" size="sm" variant="ghost" onClick={() => saveQueue(queue.filter((i) => !i.done))}>Clear sent items</Button>}
        </Card>
      )}
      {modal && <RecordModal row={modal.row} kind={modal.kind} onClose={() => setModal(null)} onSave={(f) => record(modal.row, modal.kind, f)} />}
    </>
  );
}
