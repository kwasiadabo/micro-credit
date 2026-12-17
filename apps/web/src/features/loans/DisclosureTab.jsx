import { useState } from 'react';
import { BadgeCheck, FileSignature, FileText, ScrollText, Send } from 'lucide-react';
import { ACCEPTANCE_METHODS, INTEREST_METHOD_LABELS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, dateTime, humanize, money, rateText, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, DescList, Field, Input, Loading, Modal, Select } from '../../components/ui.jsx';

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
        <p className="mt-2 text-xs text-slate-500">These are previews. Use <b>Issue</b> below for the copy the customer receives: it is kept exactly as given.</p>
      </Card>
      <IssuedCard loan={l} />
    </div>
  );
}

const DOC_LABEL = { KEY_FACTS: 'Key facts statement', OFFER: 'Offer letter', AGREEMENT: 'Loan agreement' };
const KIND = { KEY_FACTS: 'key-facts', OFFER: 'offer', AGREEMENT: 'agreement' };

/** Documents issued to the customer (kept as issued) and the customer's acceptance of the terms. */
function IssuedCard({ loan: l }) {
  const { can } = useAuth();
  const { data } = useApi('issued-documents', `/loans/${l.id}/issued-documents`);
  const [accepting, setAccepting] = useState(false);
  const inv = ['issued-documents', 'loan'];
  const issue = useAction((kind) => api.post(`/loans/${l.id}/documents/${kind}/issue`), { success: (d) => `${DOC_LABEL[d.docType]} issued and kept`, invalidate: inv, onSuccess: (d) => api.file(`/loans/${l.id}/issued-documents/${d.id}`) });
  const open = ['PENDING', 'APPROVED'].includes(l.status);
  const a = l.termsAcceptance;
  const current = (t) => data?.find((d) => d.docType === t && d.current);
  return (
    <Card title="Issued to the customer & acceptance" className="lg:col-span-3">
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          {open && can('loans.apply') && (
            <div className="mb-3 flex flex-wrap gap-2">
              {['KEY_FACTS', 'OFFER', 'AGREEMENT'].map((t) => <Button key={t} size="sm" variant={current(t) ? 'secondary' : 'primary'} icon={Send} loading={issue.isPending && issue.variables === KIND[t]} onClick={() => issue.mutate(KIND[t])}>Issue {DOC_LABEL[t].toLowerCase()}</Button>)}
            </div>
          )}
          {!data?.length ? <p className="text-sm text-slate-500">Nothing issued yet. Issue the key facts statement and the loan agreement, give them to the customer, then record their acceptance.</p> : (
            <ul className="space-y-1.5 text-sm">
              {data.map((d) => (
                <li key={d.id} className="flex items-start justify-between gap-2">
                  <button type="button" className="text-left text-brand-700 hover:underline" onClick={() => api.file(`/loans/${l.id}/issued-documents/${d.id}`)}>
                    {DOC_LABEL[d.docType]}<span className="block text-xs text-slate-500">{dateTime(d.createdAt)} · {d.issuer?.name} · APR {d.terms?.apr ?? '—'}% · <span className="font-mono">{d.sha256.slice(0, 12)}</span></span>
                  </button>
                  {d.current ? <Badge tone="green">Current terms</Badge> : <Badge tone="slate">Old terms</Badge>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          {a && l.termsAcceptedAt ? (
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
              <p className="flex items-center gap-1.5 font-semibold"><BadgeCheck className="size-4" />Terms accepted on {date(a.acceptedDate)}</p>
              <p className="mt-1 text-xs">{humanize(a.method)}{a.witnessName ? `, witnessed by ${a.witnessName}` : ''} · recorded by {a.by} {dateTime(l.termsAcceptedAt)}{a.notes ? ` · ${a.notes}` : ''}</p>
              {!(current('KEY_FACTS')?.id === a.keyFactsDocId && current('AGREEMENT')?.id === a.agreementDocId) && data && <p className="mt-1 text-xs font-medium text-amber-800">The terms have changed since: issue the documents again and record a new acceptance.</p>}
            </div>
          ) : (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">The customer has not accepted the terms yet. The loan is paid out only once they accept the key facts and agreement issued to them (Compliance settings).</p>
          )}
          {open && can('loans.apply') && <Button className="mt-3" size="sm" icon={FileSignature} disabled={!current('KEY_FACTS') || !current('AGREEMENT')} onClick={() => setAccepting(true)}>Record acceptance</Button>}
          {open && (!current('KEY_FACTS') || !current('AGREEMENT')) && <p className="mt-1 text-xs text-slate-500">Issue the key facts statement and the loan agreement first.</p>}
        </div>
      </div>
      {accepting && <AcceptModal loan={l} onClose={() => setAccepting(false)} />}
    </Card>
  );
}

function AcceptModal({ loan: l, onClose }) {
  const { user } = useAuth();
  const customer = useApi('customer', `/customers/${l.customerId}`);
  const [f, setF] = useState({ method: 'SIGNED', acceptedDate: todayIso(), witnessName: user.name, signedDocumentId: '', notes: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const act = useAction(() => api.post(`/loans/${l.id}/acceptance`, { ...f, witnessName: f.witnessName || null, signedDocumentId: f.signedDocumentId ? Number(f.signedDocumentId) : null, notes: f.notes || null }), { success: 'Acceptance recorded', invalidate: ['loan', 'issued-documents'], onSuccess: onClose });
  const docs = (customer.data?.documents ?? []).filter((d) => d.docType !== 'PHOTO');
  return (
    <Modal open onClose={onClose} title="Record the customer's acceptance" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate()}>Record</Button></>}>
      <p className="mb-3 text-sm text-slate-600">The customer has read (or had read to them) the key facts statement and the loan agreement issued, and agrees. Upload the signed agreement under the customer&apos;s Documents to link it.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="How"><Select value={f.method} onChange={set('method')} options={ACCEPTANCE_METHODS.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
        <Field label="On"><Input type="date" max={todayIso()} min={l.applicationDate} value={f.acceptedDate} onChange={set('acceptedDate')} /></Field>
        {f.method !== 'ELECTRONIC' && <Field label="Witnessed by *"><Input value={f.witnessName} onChange={set('witnessName')} /></Field>}
        <Field label="Signed copy"><Select value={f.signedDocumentId} onChange={set('signedDocumentId')} placeholder="None" options={docs.map((d) => ({ value: d.id, label: `${humanize(d.docType)}: ${d.fileName}` }))} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={set('notes')} placeholder="e.g. Read to the customer in Twi" /></Field>
      </div>
    </Modal>
  );
}
