import { FileSignature, FileText, ScrollText } from 'lucide-react';
import { INTEREST_METHOD_LABELS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/hooks.js';
import { date, money, rateText } from '../../lib/format.js';
import { Button, Card, DescList, Loading } from '../../components/ui.jsx';

const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(2)}%`);

/** APR / total cost of credit, and the documents the customer signs. */
export default function DisclosureTab({ loan: l }) {
  const { data: d, isLoading } = useApi(`disclosure-${l.status}`, `/loans/${l.id}/disclosure`);
  if (isLoading || !d) return <Loading />;
  const doc = (kind) => api.file(`/loans/${l.id}/documents/${kind}`);
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Cost of credit" className="lg:col-span-2">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-brand-50 p-4 ring-1 ring-brand-100">
            <p className="text-xs font-medium text-brand-800">Annual percentage rate (APR)</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-brand-900 tabular-nums">{pct(d.apr)}</p>
            <p className="text-xs text-brand-800/80">Interest and every fee, per year</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
            <p className="text-xs font-medium text-slate-600">Total cost of credit</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{money(d.totalCostOfCredit)}</p>
            <p className="text-xs text-slate-500">Paid beyond the {money(d.principal)} borrowed</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
            <p className="text-xs font-medium text-slate-600">Total to repay</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{money(d.totalRepayable)}</p>
            <p className="text-xs text-slate-500">{d.instalments} instalments</p>
          </div>
        </div>
        <DescList
          cols={3}
          items={[
            ['Interest', rateText(l.ratePct, l.rateBasis, l.interestMethod)],
            ['Method', INTEREST_METHOD_LABELS[l.interestMethod]],
            ['Effective annual rate', pct(d.effectiveAnnualRate)],
            ['Customer receives', money(d.amountReceived)],
            ['Fees before approval', money(d.processingFee)],
            ['Cash collateral', money(d.collateral)],
          ]}
        />
        <p className="mt-3 text-xs text-slate-500">
          {d.estimated ? `Estimated as if paid out today (${date(d.disbursementDate)}); the documents are recalculated on the payout date.` : `Based on the payout on ${date(d.disbursementDate)}.`}{' '}
          APR = the yearly rate at which what the customer receives equals what they repay on the actual dates.
        </p>
      </Card>
      <Card title="Documents for the customer">
        <p className="mb-3 text-sm text-slate-600">Give the key facts statement before the customer signs. Each document prints with signature lines.</p>
        <div className="flex flex-col gap-2">
          <Button variant="secondary" icon={FileText} onClick={() => doc('key-facts')}>Key facts statement</Button>
          <Button variant="secondary" icon={ScrollText} onClick={() => doc('offer')}>Offer letter</Button>
          <Button variant="secondary" icon={FileSignature} onClick={() => doc('agreement')}>Loan agreement</Button>
        </div>
      </Card>
    </div>
  );
}
