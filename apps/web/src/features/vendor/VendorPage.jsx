import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CreditCard, FileText, Receipt } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { ENTERPRISE_BAND, PLAN_BANDS, VENDOR_YEAR_MONTHS_CHARGED, bandFor } from '@mc/shared';
import { date, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Loading, Modal, PageHeader, StatusBadge, Table } from '../../components/ui.jsx';

const monthName = (p) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const nf = (n) => Number(n ?? 0).toLocaleString('en-GB');
const daysUntil = (iso) => Math.round((new Date(`${iso}T00:00:00Z`) - new Date(`${todayIso()}T00:00:00Z`)) / 86_400_000);
const nextMonthFirst = (period) => { const d = new Date(`${period}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); };

/** What the company pays through Paystack for `bill`: Paystack's charge is added so the vendor receives the whole bill. */
const withCharge = (bill, pct) => {
  if (!bill || !pct) return { amount: bill, charge: 0 };
  const amount = Math.ceil(bill / (1 - pct / 100));
  return { amount, charge: amount - bill };
};
const paystackRef = (r) => (r?.startsWith('VXP-') ? `Paystack ${r}` : `MoMo ${r}`);

/** What a bill is: a month's bill, or the yearly plan and the months it covers. */
const billName = (b) => (b.kind === 'YEAR' ? `Yearly plan${b.coversFrom ? ` (${monthName(b.coversFrom)} to ${monthName(b.coversTo)})` : ''}` : monthName(b.period));

/** The yearly offer in a sentence: 12 months for the price of 10, at today's plan. */
function YearOfferText({ q }) {
  return (
    <>
      <b>Pay for the whole year and pay for only {q.monthsCharged} months</b> ({q.freeMonths} months free)
      {q.monthlyFee > 0 && <>: at today's plan, {money(q.amount)} instead of {money(q.fullPrice)}, saving {money(q.saving)}</>}.
    </>
  );
}

/**
 * The yearly plan: the offer (and asking for the invoice), the yearly invoice waiting to be paid or confirmed, or the
 * months a paid one covers.
 */
function YearPlan({ data, onPay, onAsk, onWithdraw, busy }) {
  const y = data.year;
  const q = data.yearQuote;
  const pending = y && (y.status === 'DUE' || y.status === 'CONFIRMING');
  return (
    <Card title="Yearly plan" className="mb-5" actions={y && <span className="flex items-center gap-2"><span className="font-mono text-xs text-slate-500">{y.invoiceNo}</span><StatusBadge status={y.status} /></span>}>
      {y?.status === 'DUE' && (
        <>
          <p className="text-sm text-slate-700">Yearly invoice: <b>{money(y.amount)}</b>, 12 months of the {y.planBand?.label ?? y.band} plan at {money(y.yearMonthlyFee)} a month for the price of {VENDOR_YEAR_MONTHS_CHARGED}. Pay it by <b>{date(y.dueDate)}</b> or the offer lapses and the plan is billed monthly. The 12 months start from the month it is paid.</p>
          {y.rejectedReason && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800"><b>The vendor did not confirm the last payment recorded:</b> {y.rejectedReason}</p>}
        </>
      )}
      {y?.status === 'CONFIRMING' && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900"><b>Waiting for the vendor to confirm:</b> {money(y.paidAmount)} paid on {date(y.paidDate)} · receipt {y.receiptNo}. It covers <b>{monthName(y.coversFrom)} to {monthName(y.coversTo)}</b>: the monthly bills for those months charge only texts above the allowance.</p>}
      {y?.status === 'PAID' && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><b>Paid for {monthName(y.coversFrom)} to {monthName(y.coversTo)}</b> ({money(y.paidAmount)}, {paystackRef(y.momoReference)}). The monthly bills for those months charge only texts above the allowance.</p>}
      {!pending && <p className={`${y ? 'mt-3 ' : ''}rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900`}><YearOfferText q={q} /> {y?.status === 'PAID' ? `A new yearly plan starts after ${monthName(y.coversTo)}.` : 'The price stays the same for the 12 months, whatever the band.'} Extra texts are still billed monthly.</p>}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {y && y.status !== 'CANCELLED' && <Button size="sm" variant="ghost" icon={FileText} onClick={() => api.file(`/vendor/bills/${y.id}/invoice`, undefined, { title: `Invoice ${y.invoiceNo}` })}>Invoice</Button>}
        {y?.status === 'DUE' && onWithdraw && <Button size="sm" variant="secondary" loading={busy} onClick={() => onWithdraw(y)}>Withdraw</Button>}
        {y?.status === 'DUE' && onPay && <Button size="sm" icon={CreditCard} onClick={() => onPay(y)}>Pay</Button>}
        {!pending && onAsk && q.monthlyFee > 0 && <Button size="sm" loading={busy} onClick={onAsk}>Ask for a yearly invoice</Button>}
      </div>
    </Card>
  );
}

/** One line of a bill: what it is, how it's worked out, the amount. */
function Line({ label, how, amount, strong, tone }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1.5 ${strong ? 'border-t border-slate-200 pt-2.5 text-base font-semibold' : 'text-sm'}`}>
      <span className={strong ? 'text-slate-900' : 'text-slate-600'}>{label}{how && <span className="block text-xs font-normal text-slate-400">{how}</span>}</span>
      <span className={`tabular-nums ${tone ?? (strong ? 'text-slate-900' : 'text-slate-800')}`}>{money(amount)}</span>
    </div>
  );
}

/** Where a bill stands: paid, due (and how long is left), late, or nothing to pay. */
function BillStatus({ b }) {
  if (b.status === 'PAID') return <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><b>Paid</b> {money(b.paidAmount)}{b.paymentCharge > 0 && <> + Paystack charge {money(b.paymentCharge)}</>} on {date(b.paidDate)} · {paystackRef(b.momoReference)}{b.receiptNo && <> · receipt {b.receiptNo}</>}</p>;
  if (b.status === 'CONFIRMING') return <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900"><b>Waiting for the vendor to confirm:</b> {money(b.paidAmount)} paid on {date(b.paidDate)} · MoMo {b.momoReference} · receipt {b.receiptNo}. It counts as paid once the vendor checks the money arrived and confirms it.</p>;
  if (b.status === 'NIL') return <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600"><b>Nothing to pay</b> for this month.</p>;
  const left = daysUntil(b.dueDate);
  const refused = b.rejectedReason && <p className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800"><b>The vendor did not confirm the last payment recorded:</b> {b.rejectedReason}</p>;
  if (b.overdue) return <>{refused}<p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800"><b>Not paid: {b.daysLate} day{b.daysLate === 1 ? '' : 's'} late.</b> 5% of the bill is added every day until it is paid.</p></>;
  return <>{refused}<p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><b>Not paid yet:</b> due by {date(b.dueDate)} ({left === 0 ? 'today' : `${left} day${left === 1 ? '' : 's'} left`}). From the next day 5% is added daily.</p></>;
}

/** The latest month's bill: worked out line by line, what is due today and whether it is paid. */
function LatestBill({ data, onPay }) {
  const b = data.bills[0];
  const v = data.vendor;
  const earlier = data.open.filter((o) => o.id !== b?.id && o.kind !== 'YEAR');
  if (!b) {
    return (
      <Card title="Monthly bill">
        <p className="text-sm text-slate-600">No bill yet. The first is raised on {date(nextMonthFirst(data.thisMonth.period))} for {monthName(data.thisMonth.period)}.</p>
      </Card>
    );
  }
  return (
    <Card title={`Bill for ${monthName(b.period)}`} actions={<span className="flex items-center gap-2"><span className="font-mono text-xs text-slate-500">{b.invoiceNo}</span><StatusBadge status={b.status === 'DUE' && b.overdue ? 'OVERDUE' : b.status} /></span>}>
      {b.band ? (
        <>
          <Line label="SikaDesk plan" how={`${b.planBand?.label ?? b.band} · ${nf(b.activeLoans)} active loans at the month's end`} amount={b.planListFee} />
          {b.planDiscount > 0 && <Line label="Discount agreed" amount={-b.planDiscount} tone="text-emerald-700" />}
        </>
      ) : (
        <Line label="Software support fees" how={b.loans ? `${nf(b.loans)} loan${b.loans === 1 ? '' : 's'}${b.feeEach != null ? ` × ${money(b.feeEach)}` : ''} (before the monthly plan)` : 'No loans this month'} amount={b.fees} />
      )}
      <Line label="Extra texts" how={b.extraTexts ? `${nf(b.extraTexts)} above the ${nf(b.textsIncluded)} included × ${money(b.textRate)}` : b.textsIncluded != null ? `${nf(b.textsSent)} sent, within the ${nf(b.textsIncluded)} included` : 'No text limit'} amount={b.textsAmount ?? 0} />
      <Line label="Bill" amount={b.amount} strong />
      {b.status === 'DUE' && b.penalty > 0 && <Line label="Late charge to date" how={`5% a day × ${b.daysLate} day${b.daysLate === 1 ? '' : 's'}`} amount={b.penalty} tone="text-rose-600" />}
      {b.status === 'DUE' && <Line label="To pay today" amount={b.totalDue} strong tone={b.overdue ? 'text-rose-600' : undefined} />}
      {b.status === 'PAID' && b.penaltyPaid > 0 && <Line label="Late charge paid" amount={b.penaltyPaid} />}
      <div className="mt-3"><BillStatus b={b} /></div>
      {earlier.length > 0 && (
        <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <b>Also unpaid:</b> {earlier.map((o) => `${monthName(o.period)} (${money(o.totalDue)})`).join(', ')}. Owing today in all: <b>{money(data.owing)}</b>.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span><CreditCard className="mr-1 inline size-3.5 align-[-2px]" />Paid to {v.name} through Paystack (mobile money or card){v.chargePct ? `; Paystack's ${v.chargePct}% charge is added` : ''}</span>
        <span className="flex gap-2">
          <Button size="sm" variant="ghost" icon={FileText} onClick={() => api.file(`/vendor/bills/${b.id}/invoice`, undefined, { title: `Invoice ${b.invoiceNo}` })}>Invoice</Button>
          {b.status === 'DUE' && onPay && <Button size="sm" icon={CreditCard} onClick={() => onPay(b)}>Pay</Button>}
        </span>
      </div>
    </Card>
  );
}

/** This month so far: what next month's bill will be if the month ended today. */
function NextBill({ data }) {
  const t = data.thisMonth;
  const texts = t.texts;
  const byCount = bandFor(t.activeLoans);
  const held = byCount.code !== t.band.code; // above the band charged, but not yet for 3 months in a row
  return (
    <Card title={`${monthName(t.period)} so far`} actions={<Badge>Not billed yet</Badge>}>
      <Line label="SikaDesk plan" how={`${t.band.label} · ${nf(t.activeLoans)} active loans today`} amount={t.listFee} />
      {t.discount > 0 && <Line label={`Discount agreed (${t.discountPct}%)`} amount={-t.discount} tone="text-emerald-700" />}
      {t.coveredBy && <Line label="Paid in the yearly plan" how={`${t.coveredBy.invoiceNo} · ${monthName(t.coveredBy.coversFrom)} to ${monthName(t.coveredBy.coversTo)}`} amount={-(t.listFee - t.discount)} tone="text-emerald-700" />}
      <Line label="Extra texts" how={texts.extra ? `${nf(texts.extra)} above the ${nf(texts.allowance)} included × ${money(texts.rate)}` : `${nf(texts.used)} of ${nf(texts.allowance)} included texts used`} amount={texts.extraCost} />
      <Line label="Bill so far" amount={t.amount} strong />
      {held && (
        <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
          {nf(t.activeLoans)} active loans is above this band, in <b>{byCount.label}</b>. You move up only after 3 months in a row there, so this month is still charged at the lower band.
        </p>
      )}
      <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">Billed on {date(nextMonthFirst(t.period))} for the active loans at the month's end, due by {date(`${nextMonthFirst(t.period).slice(0, 8)}${String(data.vendor.paymentDays).padStart(2, '0')}`)}.</p>
    </Card>
  );
}

/** The price bands, with the band charged this month. */
function Bands({ current }) {
  return (
    <Card title="SikaDesk price bands" className="mb-5" bodyClassName="p-0">
      <table className="w-full text-sm">
        <thead><tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-2 font-semibold">Band</th><th className="px-4 py-2 text-right font-semibold">Monthly</th><th className="px-4 py-2 text-right font-semibold">Texts included</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {[...PLAN_BANDS, ENTERPRISE_BAND].map((b) => (
            <tr key={b.code} className={b.code === current ? 'bg-brand-50 font-semibold text-brand-900' : ''}>
              <td className="px-4 py-2">{b.label}{b.code === current && <Badge className="ml-2" tone="blue">This month</Badge>}</td>
              <td className="px-4 py-2 text-right tabular-nums">{b.code === ENTERPRISE_BAND.code ? `From ${money(b.fee)}` : money(b.fee)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{b.code === ENTERPRISE_BAND.code ? 'Agreed' : nf(b.texts)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Counted on the last day of the month. You move up a band only after 3 months in a row above its limit; down at once. Texts above the allowance are added to the bill.</p>
    </Card>
  );
}

/**
 * Dashboard, for branch managers and administrators: the SikaDesk bill, in light red, from the 25th of the month
 * (this month so far) and, once billed, until the vendor confirms it paid (due by the 12th; it stays while late).
 * Off the dashboard from confirmation until the next 25th. Earlier bills are on the Software vendor page.
 */
export function VendorDueCard() {
  const { can } = useAuth();
  const { data } = useApi('vendor-due', '/vendor/due', undefined, { enabled: can('vendor.due'), staleTime: 5 * 60_000 });
  if (!data?.show) return null;
  const t = data.thisMonth;
  const bill = data.open[0] ?? data.awaiting[0];
  const body = bill ? (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-70">{bill.kind === 'YEAR' ? 'Yearly plan' : `Bill for ${monthName(bill.period)}`} · {bill.invoiceNo}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{money(bill.status === 'CONFIRMING' ? bill.paidAmount : bill.totalDue)}</p>
      {bill.status === 'DUE' && data.vendor.chargePct > 0 && (() => {
        const { amount, charge } = withCharge(bill.totalDue, data.vendor.chargePct);
        return <p className="text-sm">+ Paystack charge {money(charge)} ({data.vendor.chargePct}%, so {data.vendor.name} receives the whole bill) = <b className="tabular-nums">{money(amount)}</b> to pay</p>;
      })()}
      {bill.status === 'CONFIRMING' ? (
        <p className="mt-0.5 text-sm opacity-80">Paid on {date(bill.paidDate)}, receipt {bill.receiptNo}: waiting for {data.vendor.name} to confirm it.</p>
      ) : bill.overdue ? (
        <p className="mt-0.5 text-sm font-medium">{bill.daysLate} day{bill.daysLate === 1 ? '' : 's'} late: 5% of the bill is added every day until it is paid.</p>
      ) : (
        <p className="mt-0.5 text-sm opacity-80">{bill.kind === 'YEAR' ? `12 months for the price of ${VENDOR_YEAR_MONTHS_CHARGED}. Pay by ${date(bill.dueDate)} or the offer lapses` : `Due by ${date(bill.dueDate)}`}. Pay it through Paystack (mobile money or card) on the Software vendor page.</p>
      )}
      {bill.status === 'DUE' && bill.rejectedReason && <p className="mt-1 text-sm">The vendor did not confirm the last payment recorded: {bill.rejectedReason}</p>}
      {data.open.length + data.awaiting.length > 1 && <p className="mt-1 text-sm opacity-80">Owing in all today: {money(data.owing)}.</p>}
    </div>
  ) : (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-70">{monthName(t.period)} so far</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{money(t.amount)}</p>
      <p className="mt-0.5 text-sm opacity-80">
        {t.coveredBy ? `${t.band.label}: paid in the yearly plan` : <>{t.band.label} ({nf(t.activeLoans)} today) {money(t.fee)}</>}
        {t.texts.extra ? ` + ${nf(t.texts.extra)} extra texts ${money(t.texts.extraCost)}` : ` · ${nf(t.texts.used)} of ${nf(t.texts.allowance)} texts used`}.
      </p>
      <p className="mt-1 text-sm opacity-80">Billed on {date(nextMonthFirst(t.period))}, due by the {data.vendor.paymentDays}th.</p>
    </div>
  );
  const offer = t.coveredBy
    ? <p className="mt-2 text-sm">Yearly plan paid for {monthName(t.coveredBy.coversFrom)} to {monthName(t.coveredBy.coversTo)}.</p>
    : data.year?.status !== 'DUE' && data.year?.status !== 'CONFIRMING' && data.yearQuote && <p className="mt-2 text-sm"><YearOfferText q={data.yearQuote} /></p>;
  const frame = `mb-4 block rounded-xl bg-rose-50 px-4 py-3 text-rose-950 ring-1 ${bill?.overdue ? 'ring-rose-300' : 'ring-rose-200'}`;
  const head = (
    <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
      <Receipt className="size-4 text-rose-500" />
      SikaDesk bill from {data.vendor.name}
      {can('vendor.billing') && <span className="ml-auto text-xs font-semibold underline">Open</span>}
    </p>
  );
  return can('vendor.billing')
    ? <Link to="/admin/vendor" className={frame}>{head}{body}{offer}</Link>
    : <section className={frame}>{head}{body}{offer}</section>;
}

/**
 * On every screen (except the Software vendor page): a bill to Variable-X is waiting to be
 * paid. Amber while it is not yet late, and it can be hidden for the day; red and always shown once late.
 */
export function VendorDueAlert() {
  const { can } = useAuth();
  const { pathname } = useLocation();
  const { data } = useApi('vendor-due', '/vendor/due', undefined, { enabled: can('vendor.due'), staleTime: 5 * 60_000 });
  const b = data?.open?.[0];
  const key = b ? `vendor-due-hidden:${b.invoiceNo}:${todayIso()}` : null;
  const [hidden, setHidden] = useState(() => (key ? localStorage.getItem(key) === '1' : false));
  if (!b || pathname === '/admin/vendor') return null;
  if (!data.overdue && (hidden || localStorage.getItem(key) === '1')) return null;
  const days = Math.round((new Date(`${b.dueDate}T00:00:00Z`) - new Date(`${todayIso()}T00:00:00Z`)) / 86_400_000);
  return (
    <div role="alert" className={`mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-2.5 text-sm ring-1 ${data.overdue ? 'bg-rose-50 text-rose-900 ring-rose-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
      <AlertTriangle className="size-4 shrink-0" />
      <span className="flex-1">
        <b>SikaDesk bill: {money(data.owing)} to pay {data.vendor.name}.</b>{' '}
        {data.overdue
          ? `${b.daysLate} day${b.daysLate === 1 ? '' : 's'} late: 5% of the bill is added every day until it is paid.`
          : `Due ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `by ${date(b.dueDate)} (${days} days)`}, through Paystack.`}
      </span>
      {can('vendor.billing') && <Link to="/admin/vendor" className="font-medium underline">{can('vendor.pay') ? 'Pay' : 'Open'}</Link>}
      {!data.overdue && <button type="button" className="font-medium opacity-70 hover:opacity-100" onClick={() => { localStorage.setItem(key, '1'); setHidden(true); }}>Hide for today</button>}
    </div>
  );
}

/** What paying a bill through Paystack costs today: the bill, any late charge, Paystack's charge, the total. */
function PayDetails({ bill, vendor }) {
  const { amount, charge } = withCharge(bill.totalDue, vendor.chargePct);
  if (!vendor.paystack) return <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Paying through Paystack is not set up on this server yet. Contact {vendor.name}.</p>;
  return (
    <>
      <Line label={bill.kind === 'YEAR' ? 'Yearly plan' : 'Bill'} amount={bill.amount} />
      {bill.penalty > 0 && <Line label="Late charge to date" how={`5% a day × ${bill.daysLate} day${bill.daysLate === 1 ? '' : 's'}`} amount={bill.penalty} tone="text-rose-600" />}
      <Line label="Paystack charge" how={`${vendor.chargePct}%, added so that ${vendor.name} receives the whole bill`} amount={charge} />
      <Line label="You pay" amount={amount} strong />
      <p className="mt-3 text-sm text-slate-600">You go to Paystack's secure page to pay by mobile money or card, then come back here. The bill is marked paid as soon as Paystack confirms the payment, and Paystack emails a receipt.</p>
    </>
  );
}

/** The payment just made, as Paystack reports it. */
function PaymentResult({ r, onClose }) {
  const tone = r.status === 'SUCCESS' && !r.duplicate ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : r.status === 'STARTED' ? 'bg-sky-50 text-sky-900 ring-sky-200' : 'bg-amber-50 text-amber-900 ring-amber-200';
  const text = r.status === 'SUCCESS'
    ? r.duplicate
      ? `Paystack took ${money(r.amount)}, but this bill was already paid. The vendor has been told and will refund it.`
      : `Paid: ${money(r.amount)} through Paystack${r.channel ? ` (${r.channel.replace('_', ' ')})` : ''}. ${r.bill?.invoiceNo ?? 'The bill'} is marked paid.`
    : r.status === 'STARTED'
      ? 'Paystack has not confirmed the payment yet (a mobile money approval can take a minute). This page checks again every few seconds; if you approved it, there is nothing more to do. If it is not shown here, the bill is updated within the day.'
      : `The payment did not go through${r.gatewayResponse ? `: ${r.gatewayResponse}` : ''}. The bill is still due; you can try again.`;
  return (
    <div role="status" className={`mb-4 flex items-start gap-3 rounded-lg px-4 py-2.5 text-sm ring-1 ${tone}`}>
      <span className="flex-1">{text}</span>
      <button type="button" className="font-medium opacity-70 hover:opacity-100" onClick={onClose}>Close</button>
    </div>
  );
}

export default function VendorPage() {
  const { can } = useAuth();
  const { data, isLoading } = useApi('vendor', '/vendor');
  const [pay, setPay] = useState(null);
  const [withdrawing, setWithdrawing] = useState(null); // the yearly invoice being withdrawn, waiting for confirmation
  const [search, setSearch] = useSearchParams();
  const [result, setResult] = useState(null); // the payment just made, back from Paystack's checkout
  const ask = useAction(() => api.post('/vendor/year'), { success: (r) => `Yearly invoice ${r.invoiceNo} raised: ${money(r.amount)}, due by ${date(r.dueDate)}`, invalidate: ['vendor', 'vendor-due'] });
  const withdraw = useAction((y) => api.post(`/vendor/bills/${y.id}/cancel`), { success: (r) => `Yearly invoice ${r.invoiceNo} withdrawn: the monthly bills carry on as before`, invalidate: ['vendor', 'vendor-due'], onSuccess: () => setWithdrawing(null) });
  // To Paystack's checkout; it sends the company back here with ?reference=…
  const start = useAction(() => api.post(`/vendor/bills/${pay.id}/paystack`), { onSuccess: (r) => window.location.assign(r.checkoutUrl) });
  const check = useAction((reference) => api.post('/vendor/payments/check', { reference }), { invalidate: ['vendor', 'vendor-due'], onSuccess: setResult });
  const returned = search.get('reference') ?? search.get('trxref');
  const asked = useRef(null);
  useEffect(() => {
    if (!returned || asked.current === returned) return;
    asked.current = returned;
    check.mutate(returned);
    setSearch({}, { replace: true });
  }, [returned]); // eslint-disable-line react-hooks/exhaustive-deps
  // Not confirmed yet (a mobile money approval can take a minute): ask again every 10 seconds, for up to 2 minutes.
  const tries = useRef(0);
  useEffect(() => {
    if (result?.status !== 'STARTED' || tries.current >= 12) return undefined;
    const t = setTimeout(() => { tries.current += 1; check.mutate(result.reference); }, 10_000);
    return () => clearTimeout(t);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading) return <Loading />;
  const v = data.vendor;
  return (
    <>
      <PageHeader title="Software vendor" subtitle={`SikaDesk is paid as one monthly fee set by the number of active loans (loans with money still owed) on the last day of the month, with texts included. On the 1st of each month ${v.name} invoices the previous month: the plan fee plus any texts sent above the allowance. It is due by the ${v.paymentDays}th; after that 5% of the bill is added every day. Bills are paid through Paystack (mobile money or card), with Paystack's charge added, and are marked paid as soon as Paystack confirms the payment. Paying for a whole year at once costs only ${VENDOR_YEAR_MONTHS_CHARGED} months: see Yearly plan.`} />
      {check.isPending && !result && <p className="mb-4 rounded-lg bg-sky-50 px-4 py-2.5 text-sm text-sky-900">Checking your payment with Paystack…</p>}
      {result && <PaymentResult r={result} onClose={() => setResult(null)} />}
      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <LatestBill data={data} onPay={can('vendor.pay') ? setPay : null} />
        <NextBill data={data} />
      </div>
      <YearPlan
        data={data}
        busy={ask.isPending || withdraw.isPending}
        onPay={can('vendor.pay') ? setPay : null}
        onAsk={can('vendor.pay') ? () => ask.mutate() : null}
        onWithdraw={can('vendor.pay') ? setWithdrawing : null}
      />
      <Bands current={data.thisMonth.band.code} />
      <Card title="Bills" bodyClassName="p-0" actions={can('reports.view') && <Link to="/reports/software-vendor" className="text-sm font-medium text-brand-700 hover:underline">Report: paid, owing and prepaid</Link>}>
        <Table
          rows={[...data.years.filter((y) => y.status !== 'CANCELLED'), ...data.bills].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))}
          columns={[
            { key: 'period', label: 'Month', primary: true, render: (b) => <span>{billName(b)}<span className="block font-mono text-xs text-slate-500">{b.invoiceNo}</span></span> },
            { key: 'plan', label: 'Plan', align: 'right', render: (b) => (b.kind === 'YEAR' ? <span>{money(b.planFee)}<span className="block text-xs text-slate-500">12 months for {VENDOR_YEAR_MONTHS_CHARGED}</span></span> : b.band ? <span>{money(b.planFee)}<span className="block text-xs text-slate-500">{b.coveredById ? 'in the yearly plan' : `${nf(b.activeLoans)} active loans`}</span></span> : <span>{b.feeEach != null && b.loans ? `${b.loans} × ${money(b.feeEach)}` : b.loans}<span className="block text-xs text-slate-500">per-loan fee</span></span>) },
            { key: 'texts', label: 'Extra texts', align: 'right', render: (b) => (b.extraTexts ? <span>{money(b.textsAmount)}<span className="block text-xs text-slate-500">{b.extraTexts.toLocaleString('en-GB')} × {money(b.textRate)}</span></span> : '—') },
            { key: 'amount', label: 'Bill', align: 'right', render: (b) => money(b.amount) },
            { key: 'due', label: 'Due by', render: (b) => date(b.dueDate) },
            { key: 'late', label: 'Late charge', align: 'right', render: (b) => (b.penalty ? <span className="text-rose-600">{money(b.penalty)}{b.status === 'DUE' ? ` (${b.daysLate} days)` : ''}</span> : '—') },
            { key: 'total', label: 'To pay / paid', align: 'right', emphasis: true, render: (b) => (b.status === 'PAID' || b.status === 'CONFIRMING' ? <span>{money(b.paidAmount + (b.paymentCharge ?? 0))}{b.paymentCharge > 0 && <span className="block text-xs font-normal text-slate-500">with {money(b.paymentCharge)} Paystack charge</span>}</span> : money(b.totalDue)) },
            { key: 'status', label: 'Status', render: (b) => <span><StatusBadge status={b.status === 'DUE' && b.overdue ? 'OVERDUE' : b.status} />{b.momoReference && <span className="block text-xs text-slate-500">{date(b.paidDate)} · {paystackRef(b.momoReference)}</span>}</span> },
            {
              key: 'a', label: '', align: 'right',
              render: (b) => (
                <span className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" icon={FileText} onClick={() => api.file(`/vendor/bills/${b.id}/invoice`, undefined, { title: `Invoice ${b.invoiceNo}` })}>Invoice</Button>
                  {b.kind === 'YEAR' && b.status === 'DUE' && can('vendor.pay') && <Button size="sm" variant="secondary" onClick={() => setWithdrawing(b)}>Withdraw</Button>}
                  {b.status === 'DUE' && can('vendor.pay') && <Button size="sm" icon={CreditCard} onClick={() => setPay(b)}>Pay</Button>}
                </span>
              ),
            },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No bills yet. The first is raised on the 1st of next month.</p>}
        />
      </Card>
      <Modal
        open={!!withdrawing}
        onClose={() => setWithdrawing(null)}
        title={withdrawing ? `Withdraw the yearly invoice ${withdrawing.invoiceNo}?` : ''}
        footer={<><Button variant="secondary" onClick={() => setWithdrawing(null)}>Keep it</Button><Button variant="danger" loading={withdraw.isPending} onClick={() => withdraw.mutate(withdrawing)}>Withdraw the invoice</Button></>}
      >
        {withdrawing && (
          <div className="space-y-2 text-sm text-slate-700">
            <p>The yearly plan of {money(withdrawing.amount)} (12 months for the price of {VENDOR_YEAR_MONTHS_CHARGED}) is not bought: the invoice is cancelled, and nothing is paid or owed for it.</p>
            <p>SikaDesk carries on with the monthly bills as before. You can ask for a new yearly invoice at any time, at the price of the plan then.</p>
            <p className="text-slate-500">Only an invoice not yet paid can be withdrawn. Already paid it through Paystack? Don't withdraw it: wait for the payment to be confirmed.</p>
          </div>
        )}
      </Modal>
      <Modal open={!!pay} onClose={() => setPay(null)} title={pay ? (pay.kind === 'YEAR' ? `Pay the yearly plan ${pay.invoiceNo}` : `Pay the ${monthName(pay.period)} bill`) : ''} footer={<><Button variant="secondary" onClick={() => setPay(null)}>Cancel</Button><Button icon={CreditCard} loading={start.isPending} disabled={!v.paystack} onClick={() => start.mutate()}>Continue to Paystack</Button></>}>
        {pay && <PayDetails bill={pay} vendor={v} />}
      </Modal>
    </>
  );
}
