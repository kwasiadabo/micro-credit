import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../../lib/api.js';
import { date, dateTime, money } from '../../lib/format.js';
import { Button, Field, Textarea } from '../../components/ui.jsx';

const monthName = (p) => (p ? new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

/**
 * The software vendor's link (no sign-in): the receipt number this company's SikaDesk gave a payment, with the
 * payment's details. The vendor matches them against its mobile money, then confirms or refuses the payment.
 */
export default function VendorCheckPage({ code }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    api.get(`/vendor-check/${code}`).then(setD, (e) => setError(e.status === 404 ? 'This link is not valid. Check you opened the whole link from the text.' : 'The page could not be loaded. Try again.'));
  }, [code]);

  const decide = async (action) => {
    setBusy(true);
    try {
      const r = await api.post(`/vendor-check/${code}`, action === 'CONFIRM' ? { action } : { action, reason: reason.trim() });
      setDone(r.status);
    } catch (e) {
      setError(e.message ?? 'Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const row = (label, value) => (
    <div className="flex justify-between gap-4 border-b border-slate-100 py-2 text-sm last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium text-slate-900">{value}</span>
    </div>
  );

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-lg">
        <p className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">SikaDesk · payment check for the software vendor</p>
        {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 ring-1 ring-rose-200">{error}</p>}
        {!d && !error && <p className="text-sm text-slate-500">Loading…</p>}
        {d && (
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h1 className="text-lg font-semibold text-slate-900">{d.company}</h1>
            <p className="mt-2 flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              <ShieldCheck className="mt-0.5 size-4 shrink-0" />
              <span>Receipt <b className="font-mono">{d.receiptNo}</b> was issued by {d.company}'s SikaDesk on {date(String(d.issuedAt).slice(0, 10))}, for {monthName(d.issuedFor)}, and given to this payment on {dateTime(d.assignedAt)}.</span>
            </p>
            <div className="mt-4">
              {row('Bill', `${d.invoiceNo ?? ''}${d.kind === 'YEAR' ? ` · yearly plan${d.coversFrom ? `, ${monthName(d.coversFrom)} to ${monthName(d.coversTo)}` : ''}` : ''}`)}
              {row('Amount', money(d.amount))}
              {row('MoMo transaction ID', <span className="font-mono">{d.momoReference}</span>)}
              {row('Paid on', date(d.paidDate))}
              {row('Paid to', `${d.vendor.name} (${d.vendor.momoNumber})`)}
            </div>
            {done || d.status !== 'WAITING' ? (
              <p className={`mt-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${(done ?? d.status) === 'CONFIRMED' ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-100 text-slate-700'}`}>
                {(done ?? d.status) === 'CONFIRMED' ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
                {{ CONFIRMED: 'Confirmed: the bill is now paid.', REFUSED: `Refused${d.refusedReason ? `: ${d.refusedReason}` : ''}. The bill is due again.`, EXPIRED: 'This link has lapsed (30 days). Use the vendor console.' }[done ?? d.status] ?? d.status}
              </p>
            ) : (
              <>
                <p className="mt-4 text-sm text-slate-600">Check your mobile money for <b>{money(d.amount)}</b> with transaction ID <b className="font-mono">{d.momoReference}</b>. Confirm only if it arrived.</p>
                {refusing ? (
                  <div className="mt-3">
                    <Field label="Why is it refused? The company sees this."><Textarea value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
                    <div className="mt-3 flex justify-end gap-2">
                      <Button variant="secondary" onClick={() => setRefusing(false)}>Back</Button>
                      <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={() => decide('REJECT')}>Refuse payment</Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex justify-end gap-2">
                    <Button variant="secondary" onClick={() => setRefusing(true)}>Refuse</Button>
                    <Button loading={busy} onClick={() => decide('CONFIRM')}>Confirm payment received</Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
