import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, FileText, Smartphone } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, StatusBadge, Table } from '../../components/ui.jsx';

const monthName = (p) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Banner for administrators while a software support bill is unpaid. */
export function VendorBillBanner() {
  const { can } = useAuth();
  const { data } = useApi('vendor', '/vendor', undefined, { enabled: can('vendor.billing'), staleTime: 5 * 60_000 });
  if (!data?.open?.length) return null;
  const b = data.open[0];
  return (
    <Link to="/admin/vendor" className={`mb-4 flex items-start gap-3 rounded-lg px-4 py-3 text-sm ring-1 ${data.overdue ? 'bg-rose-50 text-rose-900 ring-rose-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>
        <b>Software support invoice {b.invoiceNo} for {monthName(b.period)}: {money(data.owing)}</b> ({b.loans} loan{b.loans === 1 ? '' : 's'}{b.feeEach != null ? ` × ${money(b.feeEach)}` : ''}).{' '}
        {data.overdue ? `${b.daysLate} day(s) late: 5% of the bill is added every day until it is paid.` : `Pay ${data.vendor.name} by MoMo (${data.vendor.momoNumber}) by ${date(b.dueDate)}; from the next day 5% is added daily.`}
        <span className="ml-1 font-semibold underline">Record payment</span>
      </span>
    </Link>
  );
}

export default function VendorPage() {
  const { can } = useAuth();
  const { data, isLoading } = useApi('vendor', '/vendor');
  const [pay, setPay] = useState(null);
  const [f, setF] = useState({ momoReference: '', paidDate: todayIso() });
  const act = useAction(() => api.post(`/vendor/bills/${pay.id}/pay`, f), { success: (r) => `Payment of ${money(r.paidAmount)} recorded`, invalidate: ['vendor'], onSuccess: () => setPay(null) });
  if (isLoading) return <Loading />;
  const v = data.vendor;
  return (
    <>
      <PageHeader title="Software vendor" subtitle={`Every loan carries the software support fee (${money(v.feePerLoan)}, set in Company settings), paid with its registration fee. On the 1st of each month ${v.name} invoices the previous month: the number of loans × the fee. It is due by the ${v.paymentDays}th; after that 5% of the bill is added every day.`} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Card><p className="text-xs text-slate-500">Owing today</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${data.overdue ? 'text-rose-600' : ''}`}>{money(data.owing)}</p>{data.overdue && <Badge tone="red">Late</Badge>}</Card>
        <Card><p className="text-xs text-slate-500">This month so far ({monthName(data.thisMonth.period)})</p><p className="mt-1 text-2xl font-semibold tabular-nums">{money(data.thisMonth.amount)}</p><p className="text-xs text-slate-500">{data.thisMonth.loans} loans</p></Card>
        <Card><p className="flex items-center gap-1.5 text-xs text-slate-500"><Smartphone className="size-3.5" />Pay by mobile money to</p><p className="mt-1 text-2xl font-semibold tabular-nums">{v.momoNumber}</p><p className="text-xs text-slate-500">{v.name}</p></Card>
      </div>
      <Card title="Bills" bodyClassName="p-0">
        <Table
          rows={data.bills}
          columns={[
            { key: 'period', label: 'Month', primary: true, render: (b) => <span>{monthName(b.period)}<span className="block font-mono text-xs text-slate-500">{b.invoiceNo}</span></span> },
            { key: 'loans', label: 'Loans × fee', align: 'right', render: (b) => (b.feeEach != null && b.loans ? `${b.loans} × ${money(b.feeEach)}` : b.loans) },
            { key: 'amount', label: 'Bill', align: 'right', render: (b) => money(b.amount) },
            { key: 'due', label: 'Due by', render: (b) => date(b.dueDate) },
            { key: 'late', label: 'Late charge', align: 'right', render: (b) => (b.penalty ? <span className="text-rose-600">{money(b.penalty)}{b.status === 'DUE' ? ` (${b.daysLate} days)` : ''}</span> : '—') },
            { key: 'total', label: 'To pay / paid', align: 'right', emphasis: true, render: (b) => money(b.status === 'PAID' ? b.paidAmount : b.totalDue) },
            { key: 'status', label: 'Status', render: (b) => <span><StatusBadge status={b.status === 'DUE' && b.overdue ? 'OVERDUE' : b.status} />{b.momoReference && <span className="block text-xs text-slate-500">{date(b.paidDate)} · {b.momoReference}</span>}</span> },
            {
              key: 'a', label: '', align: 'right',
              render: (b) => (
                <span className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" icon={FileText} onClick={() => api.file(`/vendor/bills/${b.id}/invoice`)}>Invoice</Button>
                  {b.status === 'DUE' && can('vendor.pay') && <Button size="sm" onClick={() => { setPay(b); setF({ momoReference: '', paidDate: todayIso() }); }}>Record payment</Button>}
                </span>
              ),
            },
          ]}
          empty={<p className="py-10 text-center text-sm text-slate-500">No bills yet. The first is raised on the 1st of next month.</p>}
        />
      </Card>
      <Modal open={!!pay} onClose={() => setPay(null)} title={pay ? `Pay the ${monthName(pay.period)} bill` : ''} footer={<><Button variant="secondary" onClick={() => setPay(null)}>Cancel</Button><Button loading={act.isPending} disabled={f.momoReference.trim().length < 4} onClick={() => act.mutate()}>Record payment</Button></>}>
        {pay && (
          <>
            <p className="mb-3 text-sm text-slate-600">Send <b>{money(pay.totalDue)}</b>{pay.penalty ? ` (bill ${money(pay.amount)} + late charge ${money(pay.penalty)})` : ''} by mobile money to <b>{v.momoNumber}</b> ({v.name}), then enter the MoMo transaction ID. The amount is worked out for the payment date.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="MoMo transaction ID *"><Input value={f.momoReference} onChange={(e) => setF({ ...f, momoReference: e.target.value })} /></Field>
              <Field label="Paid on"><Input type="date" max={todayIso()} value={f.paidDate} onChange={(e) => setF({ ...f, paidDate: e.target.value })} /></Field>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
