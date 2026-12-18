import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Receipt } from 'lucide-react';
import { UPFRONT_PAYMENT_METHODS } from '@mc/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useProducts, toOptions } from '../../lib/lookups.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, fullName, graceText, humanize, money, todayIso, rateText, upfrontFor } from '../../lib/format.js';
import CustomerAvatar from '../customers/CustomerAvatar.jsx';
import { useDebounced } from '../loans/NewLoanPage.jsx';
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Spinner } from '../../components/ui.jsx';
import { RoleBadge } from './GroupDetailPage.jsx';

const toMinor = (v) => Math.round(Number(String(v).replace(/,/g, '')) * 100);

/** One member's line: amount input plus their schedule preview (instalment, repayable, cash received). */
function MemberLine({ member, row, onChange, terms }) {
  const principal = useDebounced(row.principal, 350);
  const ready = row.include && terms.productId && Number(principal) > 0 && terms.instalments > 0 && terms.frequency;
  const preview = useQuery({
    queryKey: ['preview', { ...terms, principal }],
    queryFn: () => api.post('/loans/preview-schedule', { ...terms, principal, disbursementDate: todayIso() }),
    enabled: !!ready,
    retry: false,
  });
  const p = preview.data;
  return (
    <li className={`grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[auto_minmax(0,1.4fr)_8rem_minmax(0,1.6fr)] ${row.include ? '' : 'opacity-50'}`}>
      <input type="checkbox" className="size-4 accent-brand-700" checked={row.include} onChange={(e) => onChange({ include: e.target.checked })} aria-label={`Include ${fullName(member.customer)}`} />
      <span className="flex min-w-0 items-center gap-2.5">
        <CustomerAvatar customer={member.customer} size="size-8" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-slate-900">{fullName(member.customer)}</span>
          <RoleBadge role={member.role} />
        </span>
      </span>
      <Input className="col-start-2 sm:col-start-auto" inputMode="decimal" placeholder="0.00" value={row.principal} disabled={!row.include} onChange={(e) => onChange({ principal: e.target.value })} aria-label={`Amount for ${fullName(member.customer)}`} />
      <span className="col-start-2 text-xs text-slate-500 sm:col-start-auto" aria-live="polite">
        {!row.include ? 'Not borrowing this time' : preview.isError ? <span className="text-rose-600">{preview.error.message}</span> : p ? (
          <>
            <span className="font-medium text-slate-800 tabular-nums">{money(p.rows[0].totalDue)}</span> × {p.rows.length} · repays {money(p.totals.repayable)} · receives {money(p.netDisbursement)}
          </>
        ) : preview.isFetching ? <Spinner className="size-3.5" /> : 'Enter an amount'}
      </span>
    </li>
  );
}

/** Every member's fee and collateral taken with the application (optional), as Record fees & collateral, dated today. */
function UpfrontNowCard({ value: p, onChange, upfront: u }) {
  const set = (k) => (e) => onChange({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Card title="Fees & collateral">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={p.now} onChange={set('now')} />
        <span><b>Take the payments now</b>: {money(u.fee + u.collateral)} for the group ({[u.fee > 0 && `fees ${money(u.fee)}`, u.collateral > 0 && `collateral ${money(u.collateral)}`].filter(Boolean).join(' + ')}). Leave unticked to record them later on the group loan page.</span>
      </label>
      {p.now && (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Method"><Select value={p.method} onChange={set('method')} options={UPFRONT_PAYMENT_METHODS.map((m) => ({ value: m, label: m === 'SAVINGS' ? "From each member's collateral" : humanize(m) }))} /></Field>
            {p.method !== 'CASH' && p.method !== 'SAVINGS' && <Field label="Reference"><Input value={p.reference} onChange={set('reference')} placeholder="MoMo / transfer / cheque ref." /></Field>}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Each member gets their own receipt, dated today. {p.method === 'SAVINGS' ? 'Each fee is taken from the member\'s free collateral and their collateral is locked where it is.' : 'Each member\'s collateral goes into their own collateral account and is locked until their loan is repaid.'}
            {' '}If any member's payment can't be taken, the application isn't saved either.
          </p>
        </>
      )}
    </Card>
  );
}

export default function NewGroupLoanPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const group = useApi('group', `/groups/${id}`);
  const products = useProducts();
  const [f, setF] = useState({ productId: '', instalments: '', frequency: '', firstRepaymentDate: '', purpose: '' });
  const [rows, setRows] = useState({}); // customerId → { include, principal }
  const [pay, setPay] = useState({ now: false, method: 'CASH', reference: '' });
  const { can } = useAuth();
  useEffect(() => {
    if (group.data) setRows((r) => Object.fromEntries(group.data.members.map((m) => [m.customerId, r[m.customerId] ?? { include: true, principal: '' }])));
  }, [group.data]);

  const product = useMemo(() => products.data?.find((p) => String(p.id) === String(f.productId)), [products.data, f.productId]);
  const freqs = product?.frequencies.split(',') ?? [];
  useEffect(() => {
    if (product) setF((x) => ({ ...x, frequency: freqs.includes(x.frequency) ? x.frequency : freqs[0], instalments: x.instalments || String(product.minInstalments) }));
  }, [product]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const terms = useDebounced({ productId: Number(f.productId), instalments: Number(f.instalments), frequency: f.frequency, firstRepaymentDate: f.firstRepaymentDate || undefined });

  const chosen = Object.entries(rows).filter(([, r]) => r.include);
  const total = chosen.reduce((a, [, r]) => a + (Number(r.principal) > 0 ? toMinor(r.principal) : 0), 0);
  const complete = chosen.length >= 2 && chosen.every(([, r]) => Number(r.principal) > 0);
  const settings = useApi('settings', '/calendar/settings');
  const upfront = settings.data
    ? chosen.reduce((a, [, r]) => {
        const d = Number(r.principal) > 0 ? upfrontFor(toMinor(r.principal), settings.data, product) : { fee: 0, collateral: 0 };
        return { fee: a.fee + d.fee, collateral: a.collateral + d.collateral };
      }, { fee: 0, collateral: 0 })
    : null;
  const canTakePayment = can('repayments.post') && upfront && upfront.fee + upfront.collateral > 0;
  const payNow = canTakePayment && pay.now;

  const apply = useAction(
    () =>
      api.post(`/groups/${id}/loans`, {
        productId: Number(f.productId),
        frequency: f.frequency,
        instalments: Number(f.instalments),
        firstRepaymentDate: f.firstRepaymentDate || null,
        purpose: f.purpose || null,
        members: chosen.map(([customerId, r]) => ({ customerId: Number(customerId), principal: r.principal })),
        upfrontPayment: payNow ? { method: pay.method, reference: pay.reference || null } : null,
      }),
    {
      success: (gl) => `Group loan ${gl.groupLoanNo} submitted for approval${payNow ? ', fees and collateral recorded' : ''}`,
      invalidate: ['group', 'groups', 'group-loans', 'loans', 'dashboard', 'accounts', 'receipts'],
      onSuccess: (gl) => nav(`/group-loans/${gl.id}`),
    },
  );

  if (group.isLoading) return <Loading />;
  if (group.error) return <ErrorBox error={group.error} />;
  const g = group.data;
  return (
    <>
      <PageHeader
        back={<Link to={`/groups/${g.id}`} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> {g.name}</Link>}
        title="Group loan application"
        subtitle="One application for the group. Each member gets their own loan on the same terms and repays on the same days."
        actions={<Button disabled={!product || !f.frequency || !complete} loading={apply.isPending} icon={payNow ? Receipt : undefined} onClick={() => apply.mutate()}>{payNow ? 'Submit and record payments' : 'Submit for approval'} · {money(total)}</Button>}
      />
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Loan terms">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Credit product *" className="sm:col-span-2">
                <Select value={f.productId} onChange={set('productId')} placeholder="Select product" options={toOptions(products.data, (p) => `${p.name} (${p.code})`)} />
              </Field>
              {product && (
                <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800 sm:col-span-2">
                  {rateText(product.ratePct, product.rateBasis, product.interestMethod)} · {money(product.minPrincipal)}–{money(product.maxPrincipal)} per member · {product.minInstalments}–{product.maxInstalments} instalments · grace: {graceText(product.graceDays, product.graceUnit).toLowerCase()}
                </p>
              )}
              <Field label="Repayment frequency *">
                <Select value={f.frequency} onChange={set('frequency')} options={freqs.map((v) => ({ value: v, label: humanize(v) }))} placeholder={product ? undefined : '—'} />
              </Field>
              <Field label="Number of instalments *"><Input type="number" min={product?.minInstalments} max={product?.maxInstalments} value={f.instalments} onChange={set('instalments')} /></Field>
              <Field label="First payment date (optional)" hint={g.meetingDay ? `The group meets on ${humanize(g.meetingDay)}s` : 'Leave blank to use the product\'s grace period'} className="sm:col-span-2">
                <Input type="date" value={f.firstRepaymentDate} min={todayIso()} onChange={set('firstRepaymentDate')} />
              </Field>
              <Field label="Purpose" className="sm:col-span-2"><Input value={f.purpose} onChange={set('purpose')} placeholder="e.g. Stock for the Christmas market" /></Field>
            </div>
            {f.firstRepaymentDate && <p className="mt-3 text-xs text-slate-500">First payment {date(f.firstRepaymentDate)}; the date is confirmed again when the loan is disbursed.</p>}
          </Card>
          {canTakePayment && <UpfrontNowCard value={pay} onChange={setPay} upfront={upfront} />}
        </div>

        <Card title={`Members borrowing (${chosen.length} of ${g.members.length})`} className="lg:col-span-3" bodyClassName="p-0">
          <ul className="divide-y divide-slate-100">
            {g.members.map((m) =>
              rows[m.customerId] ? (
                <MemberLine key={m.customerId} member={m} row={rows[m.customerId]} terms={terms} onChange={(patch) => setRows((r) => ({ ...r, [m.customerId]: { ...r[m.customerId], ...patch } }))} />
              ) : null,
            )}
          </ul>
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-sm">
            <span className="text-slate-600">{chosen.length < 2 ? 'At least 2 members must take part' : 'Total for the group'}</span>
            <span className="font-semibold text-slate-900 tabular-nums">{money(total)}</span>
          </div>
          {upfront && upfront.fee + upfront.collateral > 0 && (
            <p className="border-t border-amber-100 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              Before approval each member pays their registration fee and cash collateral: {money(upfront.fee)} in fees and {money(upfront.collateral)} in collateral for the group.
            </p>
          )}
        </Card>
      </div>
    </>
  );
}
