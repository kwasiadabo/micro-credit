import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { graceText, humanize, money } from '../../lib/format.js';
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
            { key: 'rate', label: 'Interest (flat)', render: (p) => `${Number(p.ratePct)}% ${humanize(p.rateBasis).toLowerCase()}` },
            { key: 'range', label: 'Principal', render: (p) => `${money(p.minPrincipal)} – ${money(p.maxPrincipal)}` },
            { key: 'inst', label: 'Instalments', render: (p) => `${p.minInstalments}–${p.maxInstalments}` },
            { key: 'grace', label: 'Grace', render: (p) => graceText(p.graceDays, p.graceUnit) },
            { key: 'freq', label: 'Frequencies', render: (p) => p.frequencies.split(',').map(humanize).join(', ') },
            { key: 'charges', label: 'Charges', render: (p) => p.charges?.map((c) => c.code).join(', ') || '—' },
            { key: 'penalty', label: 'Penalty', render: (p) => humanize(p.penaltyMode) },
            { key: 'active', label: 'Status', render: (p) => <Badge tone={p.active ? 'green' : 'slate'}>{p.active ? 'Active' : 'Inactive'}</Badge> },
          ]}
        />
      </Card>
    </>
  );
}
