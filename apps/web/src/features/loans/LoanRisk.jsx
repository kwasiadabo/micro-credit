import { useState } from 'react';
import { Link } from 'react-router-dom';
import { RECOMMENDATION_LABELS, RECOMMENDATIONS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime, money } from '../../lib/format.js';
import { Badge, Button, Card, DescList, Field, Loading, Modal, Select, Table, Textarea } from '../../components/ui.jsx';
import { CollateralCard } from '../compliance/CustomerRisk.jsx';

const GRADE_TONE = { A: 'green', B: 'blue', C: 'amber', D: 'red' };

/** Credit score (with the reason for every point) and affordability. */
const REC_TONE = { RECOMMEND: 'green', RECOMMEND_REDUCED: 'amber', NOT_RECOMMENDED: 'red' };

/** The loan officer's recommendation and why; given or changed while the loan is pending. */
export function RecommendationCard({ loan: l }) {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ recommendation: l.recommendation ?? 'RECOMMEND', recommendationNotes: l.recommendationNotes ?? '' });
  const save = useAction(() => api.put(`/loans/${l.id}/recommendation`, f), { success: 'Recommendation saved', invalidate: ['loan', 'loans'], onSuccess: () => setOpen(false) });
  const editable = l.status === 'PENDING' && can('loans.apply');
  return (
    <Card title="Loan officer's recommendation" actions={editable && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{l.recommendation ? 'Change' : 'Give recommendation'}</Button>}>
      {l.recommendation ? (
        <>
          <Badge tone={REC_TONE[l.recommendation]}>{RECOMMENDATION_LABELS[l.recommendation]}</Badge>
          {l.recommendationNotes && <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{l.recommendationNotes}</p>}
          <p className="mt-2 text-xs text-slate-500">{l.recommender?.name}{l.recommendedAt ? `, ${dateTime(l.recommendedAt)}` : ''}</p>
        </>
      ) : (
        <p className="text-sm text-slate-500">None given{l.status === 'PENDING' ? ' yet' : ''}.</p>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Loan officer's recommendation" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={save.isPending} disabled={f.recommendationNotes.trim().length < 10} onClick={() => save.mutate()}>Save</Button></>}>
        <div className="grid gap-3">
          <Field label="Recommendation"><Select value={f.recommendation} onChange={(e) => setF({ ...f, recommendation: e.target.value })} options={RECOMMENDATIONS.map((v) => ({ value: v, label: RECOMMENDATION_LABELS[v] }))} /></Field>
          <Field label="Why" hint="10 characters or more. A loan not recommended is approved only with a written reason."><Textarea rows={4} value={f.recommendationNotes} onChange={(e) => setF({ ...f, recommendationNotes: e.target.value })} /></Field>
        </div>
      </Modal>
    </Card>
  );
}

export function AssessmentTab({ loan: l }) {
  const { data, isLoading } = useApi(`assessment-${l.status}`, `/loans/${l.id}/assessment`);
  if (isLoading) return <Loading />;
  const s = data?.score;
  const a = data?.affordability;
  if (!s) return <div className="grid gap-5"><RecommendationCard loan={l} /><Card><p className="text-sm text-slate-500">This loan was applied for before credit scoring was added.</p></Card></div>;
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="lg:col-span-3"><RecommendationCard loan={l} /></div>
      <Card title="Credit score" className="lg:col-span-2">
        <div className="mb-4 flex items-center gap-4">
          <div className="grid size-20 shrink-0 place-items-center rounded-full ring-8 ring-slate-100" style={{ background: `conic-gradient(var(--color-brand-700) ${s.score * 3.6}deg, transparent 0)` }}>
            <div className="grid size-16 place-items-center rounded-full bg-white"><span className="text-2xl font-semibold tabular-nums">{s.score}</span></div>
          </div>
          <div>
            <p className="flex items-center gap-2 font-semibold">Grade <Badge tone={GRADE_TONE[s.grade]}>{s.grade}</Badge></p>
            <p className="text-sm text-slate-600">{s.advice}</p>
            {s.at && <p className="text-xs text-slate-500">Worked out {date(s.at)}{l.status === 'PENDING' ? ' (updated while the application is pending)' : ''}</p>}
          </div>
        </div>
        <ul className="space-y-2.5">
          {s.factors.map((f) => (
            <li key={f.key}>
              <div className="flex justify-between text-sm"><span className="font-medium">{f.label}</span><span className="tabular-nums text-slate-600">{f.points} / {f.max}</span></div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-600" style={{ width: `${(f.points / f.max) * 100}%` }} /></div>
              <p className="mt-0.5 text-xs text-slate-500">{f.note}</p>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Affordability">
        {a?.known ? (
          <>
            <p className={`mb-3 rounded-lg px-3 py-2 text-sm ring-1 ${a.withinLimit ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-rose-50 text-rose-900 ring-rose-200'}`}>
              Repayments take <b>{a.dtiPct}%</b> of income (limit {a.maxDtiPct}%).{!a.withinLimit && ' Approval needs a reason in the notes.'}
            </p>
            <DescList cols={1} items={[
              ['Income a month', money(a.income)],
              ['Expenses a month', money(a.expenses)],
              ['This loan a month', money(a.instalmentMonthly)],
              ['Other loans with us a month', money(a.ourOtherLoans)],
              ['Other lenders a month', money(a.otherLenders)],
              ['Left after everything', money(a.disposable)],
            ]} />
          </>
        ) : <p className="text-sm text-slate-500">The customer&apos;s income was not recorded, so affordability was not checked.</p>}
        {s.creditCheck ? <p className="mt-3 text-xs text-slate-500">Credit bureau: {s.creditCheck.result.replace('_', ' ').toLowerCase()} on {date(s.creditCheck.checkedDate)}.</p> : <p className="mt-3 text-xs text-slate-500">No credit bureau check in the last 90 days (record one on the customer page).</p>}
      </Card>
    </div>
  );
}

/** What secures the loan: collateral held, coverage, and the guarantor's other commitments. */
export function SecurityTab({ loan: l }) {
  const { data, isLoading } = useApi('security', `/compliance/loans/${l.id}/security`);
  if (isLoading) return <Loading />;
  const e = data.guarantor?.exposure;
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        <Card title="Coverage">
          <DescList cols={3} items={[
            ['Exposure', money(data.exposure)],
            ['Cash collateral held', money(data.cashCollateral)],
            ['Coverage', data.coveragePct == null ? '—' : `${data.coveragePct}%`],
            ['Items (forced sale)', money(data.forcedSaleValue)],
            ['Items (market value)', money(data.marketValue)],
          ]} />
        </Card>
        <CollateralCard customerId={l.customerId} loanId={l.id} loan={l} title="Collateral for this loan" />
      </div>
      <Card title="Guarantor">
        {!data.guarantor ? <p className="text-sm text-slate-500">{l.groupLoan ? 'Group members guarantee each other.' : 'No guarantor.'}</p> : (
          <>
            <p className="font-medium">{data.guarantor.name}</p>
            <p className="text-xs text-slate-500">{data.guarantor.phone}{data.guarantor.idNumber ? ` · ${data.guarantor.idNumber}` : ''}</p>
            <p className="mt-3 text-sm">Stands behind <b>{e.guaranteed.length + (e.guaranteedElsewhere ?? 0)}</b> loan(s) worth <b>{money(e.guaranteedTotal)}</b>{e.inArrears ? <>, <span className="text-rose-600">{e.inArrears} in arrears</span></> : ''}{e.guaranteedElsewhere ? ` (${e.guaranteedElsewhere} outside your branch or portfolio)` : ''}.</p>
            {(e.isCustomer.length > 0 || e.customerElsewhere > 0) && <p className="mt-1 text-sm">Also a customer{e.ownTotal ? <> owing <b>{money(e.ownTotal)}</b> on their own loans</> : ''}{e.isCustomer.length ? ': ' : ''}{e.isCustomer.map((c) => <Link key={c.id} to={`/customers/${c.id}`} className="text-brand-700 underline">{c.customerNo}</Link>)}{e.customerElsewhere ? ` (${e.customerElsewhere} record(s) outside your branch or portfolio)` : ''}</p>}
            {e.guaranteed.length > 1 && (
              <div className="mt-3 -mx-4">
                <Table dense numbered={false} rows={e.guaranteed} columns={[
                  { key: 'loanNo', label: 'Loan', render: (g) => <Link to={`/loans/${g.id}`} className="font-mono text-xs text-brand-700">{g.loanNo}</Link> },
                  { key: 'borrower', label: 'Borrower', primary: true, render: (g) => g.borrower },
                  { key: 'amount', label: 'Amount', align: 'right', render: (g) => money(g.amount) },
                ]} />
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
