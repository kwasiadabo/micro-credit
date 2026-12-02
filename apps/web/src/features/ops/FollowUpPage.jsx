import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, Phone, PhoneCall } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { date, dateTime, fullName, humanize, money, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Loading, PageHeader, Select, Table, Tabs } from '../../components/ui.jsx';
import { ActionModal } from '../loans/LoanOps.jsx';

export default function FollowUpPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [tab, setTab] = useState('today');
  const [minDpd, setMinDpd] = useState('1');
  const { data, isLoading } = useApi('followup', '/ops/followup', { due: tab === 'mine' ? 'all' : tab, mine: tab === 'mine' ? 'true' : undefined, minDpd });
  const [modal, setModal] = useState(null);
  const notice = useAction((l) => api.post('/ops/sms', { customerId: l.customer.id, loanId: l.id, message: `Dear ${l.customer.firstName}, your loan ${l.loanNo} is ${l.daysPastDue} days overdue with GHS ${(l.arrearsAmount / 100).toFixed(2)} unpaid. Please pay today or call your loan officer.` }), { success: 'Arrears notice sent', invalidate: ['loan-sms'] });
  const t = todayIso();
  return (
    <>
      <PageHeader title="Arrears follow-up" subtitle="Loans in arrears with the last contact, promises to pay and the next step. Log every call and visit so nothing falls through." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'today', label: 'Due today' }, { value: 'none', label: 'Never contacted' }, { value: 'mine', label: 'Assigned to me' }, { value: 'all', label: 'All in arrears' }]} />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <Select className="w-52" value={minDpd} onChange={(e) => setMinDpd(e.target.value)} options={[{ value: '1', label: 'Any days late' }, { value: '8', label: 'Over a week late' }, { value: '31', label: 'Over 30 days (PAR30)' }, { value: '91', label: 'Over 90 days' }]} />
          <span className="text-sm text-slate-500">{data?.length ?? 0} loans</span>
        </div>
        {isLoading ? <Loading /> : (
          <Table
            rows={data}
            onRowClick={(l) => nav(`/loans/${l.id}`)}
            columns={[
              { key: 'customer', label: 'Customer', primary: true, render: (l) => <span>{fullName(l.customer)}<span className="block text-xs text-slate-500">{l.loanNo} · {l.customer.businessAddress || l.customer.address || l.customer.city || ''}</span></span> },
              { key: 'phone', label: 'Phone', render: (l) => <a className="inline-flex items-center gap-1 text-brand-700 hover:underline" href={`tel:${l.customer.phone}`} onClick={(e) => e.stopPropagation()}><Phone className="size-3.5" />{l.customer.phone}</a> },
              { key: 'arrears', label: 'Arrears', align: 'right', emphasis: true, render: (l) => <span className="font-semibold text-rose-600">{money(l.arrearsAmount)}</span> },
              { key: 'dpd', label: 'Days late', align: 'right', render: (l) => <span className={l.daysPastDue > 30 ? 'font-semibold text-rose-600' : 'text-amber-700'}>{l.daysPastDue}</span> },
              { key: 'last', label: 'Last contact', render: (l) => (l.lastAction ? <span className="text-xs">{humanize(l.lastAction.type)}{l.lastAction.outcome ? ` · ${humanize(l.lastAction.outcome)}` : ''}<span className="block text-slate-500">{dateTime(l.lastAction.at)}</span></span> : <Badge tone="red">Never</Badge>) },
              { key: 'promise', label: 'Promise', render: (l) => (l.promise ? <span className="text-xs">{money(l.promise.promiseAmount)} by {date(l.promise.promiseDate)}</span> : '—') },
              { key: 'next', label: 'Next step', render: (l) => (l.nextActionDate ? <span className={l.nextActionDate <= t ? 'font-semibold text-rose-600' : ''}>{date(l.nextActionDate)}</span> : '—') },
              { key: 'who', label: 'Officer', hideOnMobile: true, render: (l) => <span className="text-xs">{l.recoveryOfficer ? `${l.recoveryOfficer.name} (recovery)` : l.officer?.name ?? '—'}</span> },
              {
                key: 'a',
                label: '',
                align: 'right',
                render: (l) => (
                  <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
                    {can('sms.manage') && <Button size="sm" variant="ghost" icon={MessageSquare} title="Send arrears notice by SMS" onClick={() => notice.mutate(l)} />}
                    <Button size="sm" variant="secondary" icon={PhoneCall} onClick={() => setModal(l)}>Log</Button>
                  </span>
                ),
              },
            ]}
            empty={<p className="py-12 text-center text-sm text-slate-500">{tab === 'today' ? 'Nothing due for follow-up today.' : 'No loans here.'}</p>}
          />
        )}
      </Card>
      {modal && <ActionModal loan={modal} onClose={() => setModal(null)} />}
    </>
  );
}
