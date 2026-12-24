import { LoanDatesLine } from '../../components/LoanDates.jsx';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Camera, ArrowDownToLine, ArrowLeft, ArrowUpFromLine, FileText, HandCoins, History, Pencil, Plus, Upload } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, dateTime, fullName, humanize, money } from '../../lib/format.js';
import { Badge, Button, Card, DescList, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, ErrorBox } from '../../components/ui.jsx';
import { FEATURES, SECTOR_LABELS } from '@mc/shared';
import PhotoCapture from '../../components/PhotoCapture.jsx';
import { CollateralCard, ConsentCard, CreditChecksCard, IdentityCard } from '../compliance/CustomerRisk.jsx';
import CustomerAvatar from './CustomerAvatar.jsx';
import GuarantorModal from './GuarantorModal.jsx';
import TextMessagesCard from './CustomerSms.jsx';
import { CustomerCasesCard } from '../cases/CasesPage.jsx';

/** "One day's contribution kept as commission every 31 days" */
const susuTerms = (p) => {
  const n = Number(p.susuCommissionDays);
  return n ? `${n === 1 ? "One day's" : `${n} days'`} contribution kept as commission every ${p.susuCycleDays} days` : `No commission; ${p.susuCycleDays}-day cycle`;
};

/** Open a savings account (with a product, for interest) or a susu account (always on a susu product the company has set up). */
function OpenAccountModal({ open, customer: c, hasSavings, hasSusu, onClose }) {
  const { can } = useAuth();
  const products = useApi('savings-products', '/savings/products');
  const [f, setF] = useState({ type: hasSavings ? 'SUSU' : 'SAVINGS', savingsProductId: '', susuDailyAmount: '' });
  const act = useAction(() => api.post('/accounts', { customerId: c.id, type: f.type, savingsProductId: f.savingsProductId || null, ...(f.type === 'SUSU' && { susuDailyAmount: f.susuDailyAmount }) }), { success: (a) => `Account ${a.accountNo} opened`, invalidate: ['customer'], onSuccess: onClose });
  const list = (products.data ?? []).filter((p) => p.active && p.kind === f.type);
  const susu = f.type === 'SUSU';
  const product = list.find((p) => String(p.id) === String(f.savingsProductId));
  const noSusuProduct = susu && products.data && !list.length;
  return (
    <Modal open={open} onClose={onClose} title="Open an account" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={susu && (!f.susuDailyAmount || !f.savingsProductId)} onClick={() => act.mutate()}>Open</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Account"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, savingsProductId: '' })} options={[!hasSavings && { value: 'SAVINGS', label: 'Collateral' }, !hasSusu && { value: 'SUSU', label: 'Susu (daily contributions)' }].filter(Boolean)} /></Field>
        <Field label={susu ? 'Susu product *' : 'Product'} hint={susu ? (product ? susuTerms(product) : 'Sets the cycle and the commission') : 'Pays interest monthly; none = no interest'}><Select value={f.savingsProductId} onChange={(e) => setF({ ...f, savingsProductId: e.target.value })} placeholder={susu ? 'Choose a susu product' : 'No interest'} options={list.map((p) => ({ value: p.id, label: `${p.name}${Number(p.ratePct) ? ` — ${Number(p.ratePct)}% a year` : ''}` }))} /></Field>
        {susu && <Field label="Agreed daily contribution (GH₵) *"><Input inputMode="decimal" value={f.susuDailyAmount} onChange={(e) => setF({ ...f, susuDailyAmount: e.target.value })} /></Field>}
        {noSusuProduct && (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 sm:col-span-2">
            No susu product is set up yet, so a susu account can't be opened.{' '}
            {can('savings.products') ? <Link to="/savings?tab=products" className="font-medium underline">Set one up under Cash collateral → Products</Link> : 'Ask an administrator to set one up under Cash collateral → Products.'}
          </p>
        )}
      </div>
    </Modal>
  );
}

export default function CustomerDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const { data: c, isLoading, error } = useApi('customer', `/customers/${id}`);
  const groups = useApi('groups', '/groups', { customerId: id });
  const [txn, setTxn] = useState(null); // { account, kind }
  const [statement, setStatement] = useState(null);
  const [pickStatement, setPickStatement] = useState(false);
  const [addGuarantor, setAddGuarantor] = useState(false);
  const fileRef = useRef(null);

  const [openAcct, setOpenAcct] = useState(false);
  const upload = useAction(
    ({ file, docType }) => {
      const fd = new FormData();
      fd.append('docType', docType);
      fd.append('file', file);
      return api.post(`/customers/${id}/documents`, fd);
    },
    { success: 'Document uploaded', invalidate: ['customer'] },
  );
  const [photoOpen, setPhotoOpen] = useState(false);
  const savePhoto = useAction(
    (file) => {
      const fd = new FormData();
      fd.append('docType', 'PHOTO');
      fd.append('file', file);
      return api.post(`/customers/${id}/documents`, fd);
    },
    { success: 'Photo saved', invalidate: ['customer', 'customers', 'loan'], onSuccess: () => setPhotoOpen(false) },
  );

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const hasSavings = c.accounts.some((a) => a.type === 'SAVINGS' && a.status === 'ACTIVE');
  // While susu is switched off it is never offered: as if the customer already had one.
  const hasSusu = !FEATURES.susu || c.accounts.some((a) => a.type === 'SUSU' && a.status === 'ACTIVE');
  const repaying = c.loans.filter((l) => l.status === 'ACTIVE').map((l) => l.loanNo); // savings stay put while a loan runs
  // Loans with a statement (paid out), running ones first, then newest.
  const paidOut = c.loans.filter((l) => l.disbursementDate).sort((a, b) => (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1) || String(b.disbursementDate).localeCompare(String(a.disbursementDate)));
  const openStatement = (l) => api.file(`/loans/${l.id}/statement`, undefined, { title: `Loan statement ${l.loanNo}` });

  return (
    <>
      <PageHeader
        back={<Link to="/customers" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Customers</Link>}
        title={
          <span className="flex items-center gap-3">
            <span className="relative">
              <CustomerAvatar customer={c} size="size-16 sm:size-20" enlarge />
              {can('customers.manage') && (
                <button
                  type="button"
                  onClick={() => setPhotoOpen(true)}
                  className="absolute -right-1 -bottom-1 grid size-7 place-items-center rounded-full bg-brand-700 text-white shadow ring-2 ring-white hover:bg-brand-800"
                  aria-label={c.documents.some((d) => d.docType === 'PHOTO') ? 'Change photo' : 'Take photo'}
                  title={c.documents.some((d) => d.docType === 'PHOTO') ? 'Change photo' : 'Take photo'}
                >
                  <Camera className="size-3.5" />
                </button>
              )}
            </span>
            <span className="min-w-0 truncate">{fullName(c)}</span>
          </span>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{c.customerNo}</span> · {c.branch?.name} · <StatusBadge status={c.status} /> <span>KYC</span> <StatusBadge status={c.kycStatus} />
          </span>
        }
        actions={
          <>
            {can('reports.view') && <Button variant="secondary" icon={FileText} onClick={() => nav(`/reports/customer-statement?customerId=${id}`)} title="All of this customer's accounts for a period, to print or download">Account statement</Button>}
            {can('reports.view') && <Button variant="secondary" icon={FileText} onClick={() => nav(`/reports/customer-loan-payments?customerId=${id}`)} title="Each loan with every payment and the balance left, to print or download">Loans &amp; payments</Button>}
            {paidOut.length > 0 && (
              <Button
                variant="secondary"
                icon={FileText}
                title={paidOut.length === 1 ? `Statement for loan ${paidOut[0].loanNo}: customer, loan, every payment and the balance` : 'Choose a loan for its statement: customer, loan, every payment and the balance'}
                onClick={() => (paidOut.length === 1 ? openStatement(paidOut[0]) : setPickStatement(true))}
              >
                Loan statement
              </Button>
            )}
            {can('audit.view') && <Button variant="secondary" icon={History} onClick={() => nav(`/admin/audit?customerId=${id}`)} title="Everything staff have done to this customer, their loans and accounts, and every text sent to them">Audit trail</Button>}
            {can('customers.manage') && <Button variant="secondary" icon={Pencil} onClick={() => nav(`/customers/${id}/edit`)}>Edit</Button>}
            {can('loans.apply') && c.status === 'ACTIVE' && <Button icon={HandCoins} onClick={() => nav(`/loans/new?customerId=${id}`)}>New loan</Button>}
          </>
        }
      />
      {c.anonymisedAt && <p className="mb-4 rounded-lg bg-slate-100 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-slate-200">Anonymised on {date(c.anonymisedAt)} after the retention period: personal data and documents were removed for good. Loans, payments and accounts are kept under {c.customerNo}.</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Profile">
            <DescList
              cols={3}
              items={[
                ['Phone', c.phone],
                ['Alt. phone', c.altPhone],
                ['Email', c.email],
                ['Gender', humanize(c.gender)],
                ['Date of birth', date(c.dateOfBirth)],
                [humanize(c.idType), c.idNumber],
                ['Address', [c.address, c.city].filter(Boolean).join(', ')],
                ['Occupation', c.occupation],
                ['Sector', SECTOR_LABELS[c.sector]],
                ['Employment', [humanize(c.employmentType), c.employer].filter(Boolean).join(' · ')],
                ['Source of funds', c.sourceOfFunds],
                c.sourceOfWealth && ['Source of wealth', c.sourceOfWealth],
                ['Business', [c.businessName, c.businessAddress].filter(Boolean).join(' — ')],
                ['Monthly income', c.monthlyIncome == null ? '—' : money(c.monthlyIncome)],
                ['Monthly expenses', c.monthlyExpenses == null ? '—' : money(c.monthlyExpenses)],
                ['Loan officer', c.officer?.name ?? 'Unassigned'],
                ['Registered', date(c.createdAt)],
              ]}
            />
            {c.notes && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{c.notes}</p>}
          </Card>

          <Card title="Loans" bodyClassName="p-0">
            <Table
              onRowClick={(l) => nav(`/loans/${l.id}`)}
              rows={c.loans}
              columns={[
                { key: 'loanNo', label: 'Loan', render: (l) => <span className="font-mono text-xs">{l.loanNo}</span> },
                { key: 'product', label: 'Product · dates', primary: true, render: (l) => <span className="block"><span className="font-medium">{l.product?.name}</span><LoanDatesLine loan={l} /></span> },
                { key: 'principal', label: 'Principal', align: 'right', render: (l) => money(l.principal) },
                { key: 'out', label: 'Outstanding', align: 'right', emphasis: true, render: (l) => money(l.totalOutstanding) },
                { key: 'arr', label: 'Arrears', align: 'right', render: (l) => (l.arrearsAmount ? <span className="text-rose-600">{money(l.arrearsAmount)}</span> : '—') },
                { key: 'dpd', label: 'Days late', align: 'right', render: (l) => l.daysPastDue || '—' },
                { key: 'status', label: 'Status', render: (l) => <span className="flex gap-1"><StatusBadge status={l.status} />{l.isDefaulted && l.status === 'ACTIVE' && <Badge tone="red">Defaulter</Badge>}</span> },
                { key: 'statement', label: '', align: 'right', render: (l) => (l.disbursementDate ? <Button size="sm" variant="ghost" icon={FileText} onClick={(e) => { e.stopPropagation(); openStatement(l); }} title={`Loan statement ${l.loanNo}`} aria-label={`Loan statement ${l.loanNo}`} /> : null) },
              ]}
              empty={<p className="py-8 text-center text-sm text-slate-500">No loans yet.</p>}
            />
          </Card>

          <Card title="Accounts" bodyClassName="p-0" actions={(!hasSavings || !hasSusu) && can('accounts.manage') && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setOpenAcct(true)}>Open account</Button>}>
            <Table
              rows={c.accounts}
              columns={[
                { key: 'accountNo', label: 'Account', render: (a) => <span className="font-mono text-xs">{a.accountNo}</span> },
                { key: 'type', label: 'Type', render: (a) => <span><Badge tone={a.type === 'LOAN' ? 'blue' : 'violet'}>{humanize(a.type)}</Badge>{a.type === 'SUSU' && a.susuDailyAmount ? <span className="block text-xs text-slate-500">{money(a.susuDailyAmount)} a day</span> : null}</span> },
                {
                  key: 'balance',
                  label: 'Balance',
                  align: 'right',
                  emphasis: true,
                  render: (a) => (
                    <span>
                      {money(a.balance)}
                      {a.collateralHeld > 0 && <span className="block text-xs font-normal text-amber-700">{money(a.collateralHeld)} held as collateral · {money(a.available)} available</span>}
                    </span>
                  ),
                },
                { key: 'opened', label: 'Opened', render: (a) => date(a.openedDate) },
                { key: 'status', label: 'Status', render: (a) => <StatusBadge status={a.status} /> },
                {
                  key: 'a',
                  label: '',
                  align: 'right',
                  render: (a) => (
                    <span className="inline-flex gap-1">
                      {a.type !== 'LOAN' && a.status === 'ACTIVE' && can('savings.transact') && (
                        <>
                          <Button size="sm" variant="secondary" icon={ArrowDownToLine} onClick={() => setTxn({ account: a, kind: 'deposit' })}>Pay in</Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={ArrowUpFromLine}
                            disabled={a.type === 'SAVINGS' && repaying.length > 0}
                            title={a.type === 'SAVINGS' && repaying.length ? `No refunds while ${repaying.join(', ')} is being repaid — the collateral can pay the loan instead` : undefined}
                            onClick={() => setTxn({ account: a, kind: 'withdraw' })}
                          >
                            Refund
                          </Button>
                        </>
                      )}
                      <Button size="sm" variant="ghost" icon={FileText} onClick={() => setStatement(a)} title="Statement" aria-label="Statement" />
                    </span>
                  ),
                },
              ]}
              empty={<p className="py-8 text-center text-sm text-slate-500">No accounts. A loan account is opened automatically when the registration fee is paid or the loan is disbursed.</p>}
            />
          </Card>
        </div>

        <div className="space-y-4">
          <IdentityCard customer={c} />
          <ConsentCard customer={c} />
          <CustomerCasesCard customer={c} />
          <TextMessagesCard customer={c} />
          <CreditChecksCard customer={c} />
          <CollateralCard customerId={c.id} loans={c.loans} />
          {groups.data?.length > 0 && (
            <Card title="Group">
              {groups.data.map((g) => (
                <Link key={g.id} to={`/groups/${g.id}`} className="flex items-center justify-between rounded-lg px-1 py-1 hover:bg-slate-50">
                  <span>
                    <span className="block text-sm font-medium text-brand-700">{g.name}</span>
                    <span className="block text-xs text-slate-500">{g.groupNo} · {g.memberCount} members{g.meetingDay ? ` · meets ${humanize(g.meetingDay)}s` : ''}</span>
                  </span>
                  {g.currentLoan && <StatusBadge status={g.currentLoan.status} />}
                </Link>
              ))}
            </Card>
          )}
          <Card title="Guarantors" actions={can('customers.manage') && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setAddGuarantor(true)}>Add</Button>}>
            {c.guarantors.length === 0 ? (
              <p className="text-sm text-slate-500">No guarantors on file.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {c.guarantors.map((g) => (
                  <li key={g.id} className="py-2 first:pt-0 last:pb-0">
                    <p className="text-sm font-medium">{g.name}</p>
                    <p className="text-xs text-slate-500">{[g.phone, g.relationship, g.idNumber].filter(Boolean).join(' · ')}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card
            title="Documents"
            actions={
              can('customers.manage') && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) upload.mutate({ file, docType: fileRef.current.dataset.type || 'OTHER' });
                      e.target.value = '';
                    }}
                  />
                  <Select
                    className="w-32 py-1 text-xs"
                    defaultValue="ID_CARD"
                    onChange={(e) => (fileRef.current.dataset.type = e.target.value)}
                    options={['PHOTO', 'ID_CARD', 'PROOF_OF_ADDRESS', 'BUSINESS', 'CONSENT_FORM', 'SIGNED_AGREEMENT', 'OTHER'].map((v) => ({ value: v, label: humanize(v) }))}
                  />
                  <Button size="sm" variant="secondary" icon={Upload} loading={upload.isPending} onClick={() => { fileRef.current.dataset.type ||= 'ID_CARD'; fileRef.current.click(); }}>Upload</Button>
                </>
              )
            }
          >
            {c.documents.length === 0 ? (
              <p className="text-sm text-slate-500">No documents uploaded. PDF or image, up to 5 MB.</p>
            ) : (
              <ul className="space-y-1.5">
                {c.documents.map((d) => (
                  <li key={d.id}>
                    <button className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-slate-50" onClick={() => api.file(`/customers/${id}/documents/${d.id}`)}>
                      <FileText className="size-4 text-slate-400" />
                      <span className="min-w-0 flex-1 truncate">{d.fileName}</span>
                      <Badge>{humanize(d.docType)}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <PhotoCapture open={photoOpen} onClose={() => setPhotoOpen(false)} saving={savePhoto.isPending} onCapture={(file) => savePhoto.mutate(file)} title={`Photo of ${fullName(c)}`} />
      <SavingsTxnModal txn={txn} onClose={() => setTxn(null)} />
      <StatementModal account={statement} onClose={() => setStatement(null)} />
      {pickStatement && (
        <Modal open onClose={() => setPickStatement(false)} title="Loan statement — choose a loan">
          <ul className="divide-y divide-slate-100">
            {paidOut.map((l) => (
              <li key={l.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-1 py-2.5 text-left hover:bg-slate-50" onClick={() => { setPickStatement(false); openStatement(l); }}>
                  <span>
                    <span className="font-mono text-sm">{l.loanNo}</span> <span className="text-sm text-slate-600">{l.product?.name}</span>
                    <span className="block text-xs text-slate-500">Paid out {date(l.disbursementDate)} · {money(l.principal)} · balance {money(l.totalOutstanding)}</span>
                  </span>
                  <StatusBadge status={l.status} />
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      <GuarantorModal open={addGuarantor} customerId={id} onClose={() => setAddGuarantor(false)} />
      {openAcct && <OpenAccountModal open customer={c} hasSavings={hasSavings} hasSusu={hasSusu} onClose={() => setOpenAcct(false)} />}
    </>
  );
}

function SavingsTxnModal({ txn, onClose }) {
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const act = useAction((b) => api.post(`/accounts/${txn.account.id}/${txn.kind}`, b), {
    success: txn?.kind === 'deposit' ? 'Payment posted' : 'Refund posted',
    invalidate: ['customer'],
    onSuccess: () => {
      setAmount('');
      setReference('');
      onClose();
    },
  });
  return (
    <Modal
      open={!!txn}
      onClose={onClose}
      title={txn ? `${txn.kind === 'deposit' ? 'Pay into' : 'Refund from'} ${txn.account.accountNo}` : ''}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate({ amount, reference })}>Post</Button></>}
    >
      {txn && (
        <div className="space-y-3">
          <p className="text-sm text-slate-500">
            Current balance {money(txn.account.balance)}
            {txn.account.collateralHeld > 0 && <> · <span className="text-amber-700">{money(txn.account.collateralHeld)} held as loan collateral; {money(txn.account.available)} can be refunded</span></>}
          </p>
          <Field label="Amount (GH₵)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
          <Field label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        </div>
      )}
    </Modal>
  );
}

function StatementModal({ account, onClose }) {
  const { data, isLoading } = useApi('statement', `/accounts/${account?.id}/statement`, undefined, { enabled: !!account });
  return (
    <Modal open={!!account} onClose={onClose} wide title={account ? `Statement — ${account.accountNo}` : ''}>
      {isLoading || !data ? (
        <Loading />
      ) : (
        <Table
          dense
          rows={data.transactions}
          columns={[
            { key: 'entered', label: 'Entered', render: (t) => dateTime(t.createdAt) },
            { key: 'txnDate', label: 'Value date', render: (t) => <span className={t.txnDate !== t.createdAt?.slice(0, 10) ? 'font-medium text-amber-700' : 'text-slate-500'} title={t.txnDate !== t.createdAt?.slice(0, 10) ? 'Dated differently from the day it was entered (backdated)' : undefined}>{date(t.txnDate)}</span> },
            { key: 'type', label: 'Type', render: (t) => humanize(t.type) },
            { key: 'narration', label: 'Details', className: 'max-w-64 truncate' },
            { key: 'dr', label: 'Debit', align: 'right', render: (t) => (t.direction === 'DEBIT' ? money(t.amount) : '') },
            { key: 'cr', label: 'Credit', align: 'right', render: (t) => (t.direction === 'CREDIT' ? money(t.amount) : '') },
            { key: 'bal', label: 'Balance', align: 'right', emphasis: true, render: (t) => money(t.balanceAfter) },
            { key: 'by', label: 'By', render: (t) => <span className="text-xs text-slate-500">{t.poster?.name ?? 'System'}</span> },
          ]}
          empty={<p className="py-8 text-center text-sm text-slate-500">No transactions yet.</p>}
        />
      )}
    </Modal>
  );
}

