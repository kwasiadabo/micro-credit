import { companyWide } from '@mc/shared';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Paperclip, Printer, RotateCcw, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, dateTime, humanize, money } from '../../lib/format.js';
import { Button, Card, DescList, ErrorBox, Field, Loading, Modal, PageHeader, StatusBadge, Table, Textarea } from '../../components/ui.jsx';
import { ENTERED, LOAN_SOURCES, SOURCE_LABEL } from './common.jsx';

const inv = ['journal', 'journals', 'accounting-dashboard', 'gl-accounts', 'report'];

export function ReasonModal({ title, label, action, onClose, onDone, danger, invalidate = inv }) {
  const [reason, setReason] = useState('');
  const act = useAction(() => action(reason), { success: title.replace(/\?$/, '') + ' — done', invalidate, onSuccess: (j) => { onClose(); onDone?.(j); } });
  return (
    <Modal open onClose={onClose} title={title} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} disabled={reason.trim().length < 3} loading={act.isPending} onClick={() => act.mutate()}>{title.replace(/\?$/, '')}</Button></>}>
      <Field label={label}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

export default function JournalDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can, user } = useAuth();
  const fileRef = useRef(null);
  const [modal, setModal] = useState(null);
  const { data: j, isLoading, error } = useApi('journal', `/accounting/journals/${id}`);
  const approve = useAction(() => api.post(`/accounting/journals/${id}/approve`), { success: 'Approved and posted', invalidate: inv });
  const attach = useAction(
    (file) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post(`/accounting/journals/${id}/attachment`, fd);
    },
    { success: 'Document attached', invalidate: ['journal'] },
  );

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const entered = ENTERED.includes(j.sourceType) || j.sourceType === 'CASH_COUNT';
  const canDecide = j.status === 'PENDING' && can('accounting.approve') && j.createdBy !== user.id && (j.sourceType !== 'JOURNAL' || companyWide(user));
  const canReverse = j.status === 'POSTED' && entered && !j.reversalOfId && !j.reversedBy && can('accounting.post');
  const dr = j.lines.reduce((a, l) => a + l.debit, 0);
  const cr = j.lines.reduce((a, l) => a + l.credit, 0);

  return (
    <>
      <PageHeader
        back={<Link to="/accounting/journals" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Vouchers &amp; journals</Link>}
        title={<span className="flex items-center gap-2">{j.journalNo} <StatusBadge status={j.status} /></span>}
        subtitle={`${SOURCE_LABEL[j.sourceType] ?? j.sourceType} · ${date(j.date)} · ${money(j.total)}`}
        actions={
          <>
            {canDecide && (
              <>
                <Button variant="secondary" icon={X} onClick={() => setModal('reject')}>Reject</Button>
                <Button variant="success" icon={Check} loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button>
              </>
            )}
            {j.status === 'PENDING' && j.createdBy === user.id && <span className="max-w-64 text-right text-xs text-slate-500">You prepared this entry, so someone else must approve it.</span>}
            {canReverse && <Button variant="secondary" icon={RotateCcw} onClick={() => setModal('reverse')}>Reverse</Button>}
            {entered && can('accounting.post') && (!j.attachmentFile || j.status === 'PENDING') && (
              <>
                <input ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) attach.mutate(f); }} />
                <Button variant="secondary" icon={Paperclip} loading={attach.isPending} onClick={() => fileRef.current?.click()}>{j.attachmentFile ? 'Replace document' : 'Attach document'}</Button>
              </>
            )}
            <Button variant="secondary" icon={Printer} onClick={() => api.file(`/accounting/journals/${id}/voucher`)}>Print</Button>
          </>
        }
      />
      {j.status === 'REJECTED' && <p className="mb-4 rounded-lg bg-rose-50 px-4 py-2.5 text-sm text-rose-800 ring-1 ring-rose-200">Rejected by {j.approver?.name}: {j.rejectedReason}</p>}
      {j.reversedBy && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">Reversed by <Link className="font-semibold underline" to={`/accounting/journals/${j.reversedBy.id}`}>{j.reversedBy.journalNo}</Link>.</p>}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Details">
          <DescList
            cols={1}
            items={[
              ['Date', date(j.date)],
              ['Branch', j.branch?.name ?? 'Company'],
              j.payee && [j.sourceType === 'RECEIPT' ? 'Received from' : 'Paid to', j.payee],
              j.paymentMethod && ['Method', humanize(j.paymentMethod)],
              j.reference && ['Reference', j.reference],
              ['Details', j.narration],
              ['Prepared by', j.creator ? `${j.creator.name} · ${dateTime(j.createdAt)}` : 'System (automatic)'],
              j.approver && j.status !== 'REJECTED' && ['Approved by', `${j.approver.name} · ${dateTime(j.approvedAt)}`],
              j.reversalOf && ['Reverses', <Link key="r" className="text-brand-700 underline" to={`/accounting/journals/${j.reversalOf.id}`}>{j.reversalOf.journalNo}</Link>],
              LOAN_SOURCES.includes(j.sourceType) && j.sourceId && ['Loan', <Link key="l" className="text-brand-700 underline" to={`/loans/${j.sourceId}`}>Open the loan</Link>],
              j.attachmentFile && ['Document', <button key="a" type="button" className="text-brand-700 underline" onClick={() => api.file(`/accounting/journals/${id}/attachment`)}>{j.attachmentName}</button>],
            ].filter(Boolean)}
          />
        </Card>
        <Card title="Ledger lines" className="lg:col-span-2" bodyClassName="p-0">
          <Table
            dense
            numbered={false}
            rows={j.lines}
            onRowClick={(l) => nav(`/reports/general-ledger?glAccountId=${l.accountId}`)}
            columns={[
              { key: 'account', label: 'Account', primary: true, render: (l) => <span><span className="font-mono text-xs text-slate-400">{l.account.code}</span> {l.account.name}{l.memo && <span className="block text-xs text-slate-500">{l.memo}</span>}</span> },
              { key: 'branch', label: 'Branch', hideOnMobile: true, render: (l) => <span className="text-xs">{l.branch?.name ?? 'Company'}</span> },
              { key: 'debit', label: 'Debit', align: 'right', render: (l) => (l.debit ? money(l.debit) : '') },
              { key: 'credit', label: 'Credit', align: 'right', render: (l) => (l.credit ? money(l.credit) : '') },
            ]}
            footer={<tr><td className="td" colSpan={2}>Total</td><td className="td num">{money(dr)}</td><td className="td num">{money(cr)}</td></tr>}
          />
        </Card>
      </div>
      {modal === 'reject' && <ReasonModal title="Reject this entry?" label="Reason *" danger action={(reason) => api.post(`/accounting/journals/${id}/reject`, { reason })} onClose={() => setModal(null)} />}
      {modal === 'reverse' && (
        <ReasonModal
          title="Reverse this entry?"
          label="Why is it being reversed? *"
          danger
          action={(reason) => api.post(`/accounting/journals/${id}/reverse`, { reason })}
          onClose={() => setModal(null)}
          onDone={(rev) => nav(`/accounting/journals/${rev.id}`)}
        />
      )}
    </>
  );
}
