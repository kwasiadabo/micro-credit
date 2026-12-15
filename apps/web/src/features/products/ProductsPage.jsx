import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { isProcessingFee } from '@mc/shared';
import { useApi } from '../../lib/hooks.js';
import { graceText, humanize, money, rateText } from '../../lib/format.js';
import { Badge, Button, Card, PageHeader, Table } from '../../components/ui.jsx';

export default function ProductsPage() {
  const nav = useNavigate();
  const { data } = useApi('products', '/products', { active: '' });
  return (
    <>
      <PageHeader title="Credit products" subtitle="Changes apply to new loans only; existing loans keep the terms they were approved on." actions={<Button icon={Plus} onClick={() => nav('/products/new')}>New product</Button>} />
      <Card bodyClassName="p-0">
        <Table
          onRowClick={(p) => nav(`/products/${p.id}`)}
          rows={data}
          columns={[
            { key: 'code', label: 'Code', render: (p) => <span className="font-mono text-xs">{p.code}</span> },
            { key: 'name', label: 'Name', render: (p) => <span className="font-medium">{p.name}</span> },
            { key: 'rate', label: 'Interest', render: (p) => rateText(p.ratePct, p.rateBasis, p.interestMethod) },
            { key: 'range', label: 'Principal', render: (p) => `${money(p.minPrincipal)} – ${money(p.maxPrincipal)}` },
            { key: 'inst', label: 'Instalments', render: (p) => `${p.minInstalments}–${p.maxInstalments}` },
            { key: 'grace', label: 'Grace', render: (p) => graceText(p.graceDays, p.graceUnit) },
            { key: 'freq', label: 'Frequencies', render: (p) => p.frequencies.split(',').map(humanize).join(', ') },
            {
              key: 'proc',
              label: 'Processing fee',
              render: (p) => {
                const f = p.charges?.find(isProcessingFee);
                if (!f) return '—';
                return f.calcType === 'PERCENT' ? `${Number(f.ratePct)}% of principal` : money(f.amount);
              },
            },
            { key: 'charges', label: 'Other charges', render: (p) => p.charges?.filter((c) => !isProcessingFee(c)).map((c) => c.code).join(', ') || '—' },
            { key: 'penalty', label: 'Penalty', render: (p) => humanize(p.penaltyMode) },
            { key: 'active', label: 'Status', render: (p) => <Badge tone={p.active ? 'green' : 'slate'}>{p.active ? 'Active' : 'Inactive'}</Badge> },
          ]}
        />
      </Card>
    </>
  );
}
