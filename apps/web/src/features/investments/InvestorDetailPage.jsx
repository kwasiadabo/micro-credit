import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileDown, Pencil, Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi } from '../../lib/hooks.js';
import { date, fullName, money } from '../../lib/format.js';
import { Badge, Button, Card, DescList, Loading, PageHeader, Table } from '../../components/ui.jsx';
import { FREQ, ID_TYPES, InvestmentStatus, METHOD, payoutDetails } from './common.jsx';
import { InvestorModal } from './InvestorsPage.jsx';
import { NewInvestmentModal } from './InvestmentsPage.jsx';

export default function InvestorDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const { data: v, isLoading } = useApi('investor', `/investments/investors/${id}`);
  const [modal, setModal] = useState(null);
  if (isLoading || !v) return <Loading />;
  const company = v.type === 'COMPANY';
  return (
    <>
      <PageHeader
        back={<Link to="/investments/investors" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Investors</Link>}
        title={<span className="flex items-center gap-3">{v.name}{v.status !== 'ACTIVE' && <Badge>Inactive</Badge>}{v.whtExempt && <Badge tone="blue">Tax exempt</Badge>}</span>}
        subtitle={`${v.investorNo} · ${company ? 'Company' : 'Individual'} · ${v.branch?.name ?? ''}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can('investments.capture') && v.status === 'ACTIVE' && <Button icon={Plus} onClick={() => setModal('new')}>New investment</Button>}
            <Button variant="secondary" icon={FileDown} onClick={() => api.file('/reports/investor-statement', { investorId: v.id, format: 'pdf' })}>Statement</Button>
            {can('investments.capture') && <Button variant="secondary" icon={Pencil} onClick={() => setModal('edit')}>Edit</Button>}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-2">
          <DescList cols={3} items={[
            ['Phone', v.phone],
            ['Email', v.email],
            [ID_TYPES[v.idType] ?? 'ID', v.idNumber],
            ['TIN', v.tin],
            !company && ['Date of birth', date(v.dateOfBirth)],
            company && ['Contact person', v.contactPerson],
            !company && ['Occupation', v.occupation],
            ['Address', v.address],
            !company && ['Next of kin', v.nextOfKinName ? `${v.nextOfKinName}${v.nextOfKinRelation ? ` (${v.nextOfKinRelation})` : ''}${v.nextOfKinPhone ? ` · ${v.nextOfKinPhone}` : ''}` : null],
            ['Paid by', `${METHOD[v.payoutMethod]}${payoutDetails(v) && v.payoutMethod !== 'CASH' ? `: ${payoutDetails(v)}` : ''}`],
            v.whtExempt && ['Tax exemption', v.whtExemptReason],
            v.customer && ['Also a customer', <Link key="c" to={`/customers/${v.customer.id}`} className="text-brand-700">{fullName(v.customer)} ({v.customer.customerNo})</Link>],
          ]} />
          {v.notes && <p className="mt-3 text-sm text-slate-600">{v.notes}</p>}
        </Card>
        <Card title="Invested now">
          <p className="text-2xl font-semibold text-slate-900">{money(v.summary.invested)}</p>
          <p className="text-sm text-slate-500">{v.summary.running} running investment{v.summary.running === 1 ? '' : 's'}</p>
        </Card>
      </div>
      <Card className="mt-4" title="Investments" bodyClassName="p-0">
        <Table
          rows={v.investments}
          onRowClick={(i) => nav(`/investments/${i.id}`)}
          columns={[
            { key: 'no', label: 'Investment', render: (i) => <span className="font-mono text-xs">{i.investmentNo}</span> },
            { key: 'p', label: 'Product', primary: true, render: (i) => i.product?.name },
            { key: 'a', label: 'Amount', align: 'right', emphasis: true, render: (i) => money(i.amount) },
            { key: 'r', label: 'Rate', align: 'right', render: (i) => `${Number(i.ratePct)}%` },
            { key: 't', label: 'Term', render: (i) => `${i.termMonths} mo · ${FREQ[i.payoutFrequency].toLowerCase()}` },
            { key: 'd', label: 'Start – maturity', render: (i) => `${date(i.startDate)} – ${date(i.maturityDate)}` },
            { key: 'e', label: 'Earned to date', align: 'right', render: (i) => money(i.earnedToDate) },
            { key: 's', label: 'Status', render: (i) => <InvestmentStatus inv={i} /> },
          ]}
          empty={<p className="py-8 text-center text-sm text-slate-500">No investments yet.</p>}
        />
      </Card>
      {modal === 'edit' && <InvestorModal investor={v} onClose={() => setModal(null)} />}
      {modal === 'new' && <NewInvestmentModal investor={v} onClose={() => setModal(null)} onSaved={(i) => nav(`/investments/${i.id}`)} />}
    </>
  );
}
