/**
 * Sikaba chat history (administrators): every conversation staff have had with Sikaba, newest first, with filters;
 * click one to read it question by question, with the times. Opening a conversation is recorded in the audit log.
 */
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useApi, useList } from '../../lib/hooks.js';
import { dateTime } from '../../lib/format.js';
import { Card, Field, Input, Loading, PageHeader, Pagination, Select, Table, pageStart } from '../../components/ui.jsx';
import { Markdown } from '../help/markdown.jsx';
import { SikabaMark } from '../sikaba/Sikaba.jsx';

const STATUS = { ok: null, refused: 'Declined', error: 'Error', stopped: 'Stopped by the user', limit: 'Limit reached' };

function Conversation({ conversationKey, onBack }) {
  const { data, isLoading } = useApi(['sikaba-history', conversationKey], `/sikaba/history/${conversationKey}`);
  if (isLoading) return <Loading />;
  if (!data) return null;
  return (
    <>
      <PageHeader
        back={<button type="button" onClick={onBack} className="mb-1 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700"><ArrowLeft className="size-4" />All conversations</button>}
        title={`Conversation with ${data.user?.name ?? 'a user'}`}
        subtitle={`${data.user?.email ?? ''} · ${data.messages.length} question${data.messages.length === 1 ? '' : 's'} · started ${dateTime(data.messages[0].askedAt)}`}
      />
      <Card>
        <ol className="mx-auto max-w-3xl space-y-5">
          {data.messages.map((m) => (
            <li key={m.id} className="space-y-3">
              <div className="ml-10 text-right">
                <div className="inline-block rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2 text-left text-sm whitespace-pre-wrap text-white">{m.question}</div>
                <p className="mt-1 text-[11px] text-slate-400"><time dateTime={m.askedAt}>{dateTime(m.askedAt)}</time>{m.screen && <> · on <span className="font-mono">{m.screen}</span></>}</p>
              </div>
              <div className="flex gap-2.5">
                <SikabaMark className="mt-0.5 size-7 text-xs" />
                <div className="min-w-0 flex-1">
                  <div className="sikaba-answer rounded-2xl rounded-tl-md bg-slate-100 px-3.5 py-2.5 text-sm text-slate-800">
                    {m.answer ? <Markdown source={m.answer} /> : <span className="text-slate-500 italic">No answer</span>}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {m.answeredAt && <time dateTime={m.answeredAt}>{dateTime(m.answeredAt)}</time>}
                    {STATUS[m.status] && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">{STATUS[m.status]}</span>}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </>
  );
}

export default function SikabaHistoryPage() {
  const [p, setP] = useState({ page: 1, q: '', userId: '', from: '', to: '' });
  const [open, setOpen] = useState(null);
  const { data } = useList('sikaba-history', '/sikaba/history', p);
  const users = useApi('users', '/users');
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  if (open) return <Conversation conversationKey={open} onBack={() => setOpen(null)} />;
  return (
    <>
      <PageHeader title="Sikaba chat history" subtitle="Every conversation staff have had with Sikaba, newest first. Only administrators can see this page; opening a conversation is recorded in the audit log." />
      <Card bodyClassName="p-0">
        <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
          <Field label="Words in a question or answer"><Input value={p.q} onChange={set('q')} placeholder="e.g. top up" /></Field>
          <Field label="Staff member"><Select className="w-52" value={p.userId} onChange={set('userId')} placeholder="Everyone" options={(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))} /></Field>
          <Field label="From"><Input type="date" value={p.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={p.to} onChange={set('to')} /></Field>
        </div>
        <Table
          rows={data?.data}
          rowKey="key"
          startIndex={pageStart(data?.meta)}
          onRowClick={(c) => setOpen(c.key)}
          empty={<p className="py-8 text-center text-sm text-slate-500">No conversations{p.q || p.userId || p.from || p.to ? ' match these filters' : ' yet'}.</p>}
          columns={[
            { key: 'user', label: 'Staff member', render: (c) => <><p className="font-medium text-slate-900">{c.user?.name ?? '—'}</p><p className="text-xs text-slate-500">{c.user?.email}</p></> },
            { key: 'first', label: 'First question', className: 'max-w-md', render: (c) => <span className="line-clamp-2 text-sm">{c.firstQuestion}</span> },
            { key: 'questions', label: 'Questions', align: 'right', render: (c) => c.questions },
            { key: 'startedAt', label: 'Started', render: (c) => dateTime(c.startedAt) },
            { key: 'lastAt', label: 'Last question', render: (c) => dateTime(c.lastAt) },
            { key: 'screen', label: 'Started on', render: (c) => (c.screen ? <span className="font-mono text-xs text-slate-500">{c.screen}</span> : '—') },
          ]}
        />
        <Pagination meta={data?.meta} onPage={(page) => setP((x) => ({ ...x, page }))} />
      </Card>
    </>
  );
}
