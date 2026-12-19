import { Fragment, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowUp, Download, History, Loader2, MessageSquarePlus, Sparkles, Square, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { displayDate } from '@mc/shared';
import { api } from '../../lib/api.js';
import { saveBlob } from '../../lib/files.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSwitch } from '../../lib/fieldApp.js';
import { dateTime } from '../../lib/format.js';
import { cx, ErrorBox, Loading } from '../../components/ui.jsx';

const SUGGESTIONS = [
  'How are we doing this month compared with last month?',
  'Which branch has the highest portfolio at risk, and what is driving it?',
  'Who are the top 5 loan officers by collection rate this month?',
  'Show disbursements and collections by month this year.',
  'How many loans are more than 30 days late, and how much money is at risk?',
  'Which credit product brings in the most interest this quarter?',
];

// Validated categorical palette (fixed order, never cycled; at most 4 series per chart).
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600'];

// --- Formatting --------------------------------------------------------------------------------------
const ghsFmt = new Intl.NumberFormat('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const intFmt = new Intl.NumberFormat('en-GH');
function fmt(value, format) {
  if (value == null || value === '') return '—';
  if (format === 'GHS') return typeof value === 'number' ? `GHS ${ghsFmt.format(value)}` : String(value);
  if (format === 'int') return typeof value === 'number' ? intFmt.format(value) : String(value);
  if (format === 'percent') return typeof value === 'number' ? `${value.toFixed(1)}%` : String(value);
  if (format === 'date') return /^\d{4}-\d{2}-\d{2}/.test(String(value)) ? displayDate(String(value).slice(0, 10)) : String(value);
  return String(value);
}
const compact = (v, unit) => {
  if (unit === 'percent') return `${v}%`;
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : a >= 1e3 ? `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k` : String(Math.round(v * 100) / 100);
  return s;
};
const unitFormat = { GHS: 'GHS', count: 'int', percent: 'percent' };
/** Axis label for a category: months and dates become readable, anything else is left as is. */
const categoryLabel = (c) => {
  if (/^\d{4}-\d{2}$/.test(c)) return new Date(`${c}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  if (/^\d{4}-\d{2}-\d{2}$/.test(c)) return displayDate(c);
  return c;
};

// --- Minimal, safe Markdown (bold, headings, bullet and numbered lists, paragraphs) -------------------
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={i} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong> : <Fragment key={i}>{part.replace(/(^|\s)\*([^*\s][^*]*)\*/g, '$1$2')}</Fragment>));
}
function Markdown({ text }) {
  const blocks = [];
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol';
      if (!list || list.kind !== kind) blocks.push((list = { kind, items: [] }));
      list.items.push((bullet ?? numbered)[1]);
      continue;
    }
    list = null;
    if (!line.trim()) continue;
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    blocks.push(heading ? { kind: 'h', text: heading[1] } : { kind: 'p', text: line });
  }
  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed text-slate-700">
      {blocks.map((b, i) =>
        b.kind === 'h' ? (
          <h3 key={i} className="pt-1 text-sm font-semibold text-slate-900">{inline(b.text)}</h3>
        ) : b.kind === 'p' ? (
          <p key={i}>{inline(b.text)}</p>
        ) : (
          <b.kind key={i} className={cx('space-y-1 pl-5', b.kind === 'ul' ? 'list-disc' : 'list-decimal', 'marker:text-slate-400')}>
            {b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}
          </b.kind>
        ),
      )}
    </div>
  );
}

// --- Visuals Claude attaches to an answer ------------------------------------------------------------
function Metrics({ items }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
      {items.map((m, i) => (
        <div key={i} className="rounded-xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200/70">
          <p className="truncate text-xs font-medium text-slate-500">{m.label}</p>
          <p className="mt-1 text-base font-semibold tracking-tight text-slate-900 tabular-nums sm:text-lg">{fmt(m.value, m.format)}</p>
          {(m.change != null || m.note) && (
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {m.change != null && <span className={cx('font-medium', m.change >= 0 ? 'text-emerald-700' : 'text-rose-700')}>{m.change >= 0 ? '▲' : '▼'} {Math.abs(m.change).toFixed(1)}%</span>}
              {m.change != null && m.note && ' · '}
              {m.note}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function ChartTooltip({ active, payload, label, unit }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200">
      <p className="mb-1 font-medium text-slate-900">{categoryLabel(label)}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-slate-600">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          {p.name}: <span className="font-medium text-slate-900 tabular-nums">{fmt(p.value, unitFormat[unit])}</span>
        </p>
      ))}
    </div>
  );
}

function Chart({ chart }) {
  const data = chart.categories.map((c, i) => Object.fromEntries([['category', c], ...chart.series.map((s, k) => [`s${k}`, s.values[i]])]));
  const many = chart.series.length > 1;
  const Wrapper = chart.kind === 'line' ? LineChart : BarChart;
  const axis = { tick: { fontSize: 11, fill: '#64748b' }, axisLine: false, tickLine: false };
  return (
    <figure className="rounded-xl ring-1 ring-slate-200/70">
      <figcaption className="px-4 pt-3 text-sm font-medium text-slate-900">{chart.title}</figcaption>
      <div className="h-64 px-1 pt-2 pb-1">
        <ResponsiveContainer width="100%" height="100%">
          <Wrapper data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="category" tickFormatter={categoryLabel} {...axis} interval="preserveStartEnd" minTickGap={8} />
            <YAxis tickFormatter={(v) => compact(v, chart.unit)} {...axis} width={44} />
            <Tooltip content={<ChartTooltip unit={chart.unit} />} cursor={chart.kind === 'line' ? { stroke: '#94a3b8', strokeWidth: 1 } : { fill: '#f1f5f9' }} />
            {many && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
            {chart.series.map((s, k) =>
              chart.kind === 'line' ? (
                <Line key={k} dataKey={`s${k}`} name={s.name} stroke={SERIES[k]} strokeWidth={2} type="monotone" dot={data.length <= 12 ? { r: 4, strokeWidth: 2, fill: '#fff' } : false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} connectNulls />
              ) : (
                <Bar key={k} dataKey={`s${k}`} name={s.name} fill={SERIES[k]} radius={[4, 4, 0, 0]} maxBarSize={many ? 18 : 28} stroke="#fff" strokeWidth={1} />
              ),
            )}
          </Wrapper>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function csvOf(table) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // spreadsheet formula neutralisation
    return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return [table.columns.map((c) => cell(c.label)), ...table.rows.map((r) => r.map(cell))].map((r) => r.join(',')).join('\r\n');
}
function downloadCsv(table) {
  const blob = new Blob([`﻿${csvOf(table)}`], { type: 'text/csv;charset=utf-8' });
  saveBlob(blob, `${table.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'table'}.csv`);
}

function DataTable({ table }) {
  const numeric = (f) => ['GHS', 'int', 'percent'].includes(f);
  return (
    <figure className="overflow-hidden rounded-xl ring-1 ring-slate-200/70">
      <figcaption className="flex items-center justify-between gap-3 px-4 py-2.5">
        <span className="text-sm font-medium text-slate-900">{table.title}</span>
        <button type="button" onClick={() => downloadCsv(table)} className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50">
          <Download className="size-3.5" /> Excel (CSV)
        </button>
      </figcaption>
      <div className="max-h-96 overflow-auto border-t border-slate-100">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="w-8 px-3 py-2 text-right font-medium">#</th>
              {table.columns.map((c, i) => (
                <th key={i} className={cx('px-3 py-2 font-medium whitespace-nowrap', numeric(c.format) ? 'text-right' : 'text-left')}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {table.rows.map((r, i) => (
              <tr key={i} className="hover:bg-slate-50/70">
                <td className="px-3 py-2 text-right text-xs text-slate-400 tabular-nums">{i + 1}</td>
                {table.columns.map((c, j) => (
                  <td key={j} className={cx('px-3 py-2', numeric(c.format) ? 'text-right whitespace-nowrap tabular-nums' : 'text-left whitespace-nowrap', j === 0 && 'font-medium text-slate-900')}>{fmt(r[j], c.format)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function Visuals({ visuals }) {
  const order = { metrics: 0, chart: 1, table: 2 };
  const sorted = [...visuals].sort((a, b) => order[a.type] - order[b.type]);
  return sorted.map((v, i) => (
    <div key={i}>{v.type === 'metrics' ? <Metrics items={v.items} /> : v.type === 'chart' ? <Chart chart={v} /> : <DataTable table={v} />}</div>
  ));
}

// --- Conversation ------------------------------------------------------------------------------------
function Question({ text }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-700 px-4 py-2.5 text-[15px] whitespace-pre-wrap text-white">{text}</p>
    </div>
  );
}

function Answer({ turn, pending }) {
  const metrics = turn.visuals.filter((v) => v.type === 'metrics');
  const others = turn.visuals.filter((v) => v.type !== 'metrics');
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-3.5">
        {metrics.length > 0 && <Visuals visuals={metrics} />}
        {turn.answer && <Markdown text={turn.answer} />}
        {pending && (
          <p className="flex items-center gap-2 text-sm text-slate-500" aria-live="polite">
            <Loader2 className="size-4 animate-spin" />
            {turn.status ?? 'Thinking…'}
          </p>
        )}
        {others.length > 0 && <Visuals visuals={others} />}
        {turn.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-100">{turn.error}</p>}
      </div>
    </div>
  );
}

function HistoryList({ conversations, activeId, onOpen, onNew, onDelete }) {
  return (
    <div className="space-y-1">
      <button type="button" onClick={onNew} className="mb-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-brand-700 ring-1 ring-brand-100 hover:bg-brand-50">
        <MessageSquarePlus className="size-4" /> New conversation
      </button>
      {conversations?.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">Your conversations will appear here.</p>}
      {conversations?.map((c) => (
        <div key={c.id} className={cx('group flex items-center rounded-lg', c.id === activeId ? 'bg-slate-100' : 'hover:bg-slate-50')}>
          <button type="button" onClick={() => onOpen(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
            <span className="block truncate text-sm text-slate-800">{c.title}</span>
            <span className="block text-[11px] text-slate-500">{dateTime(c.updatedAt)}</span>
          </button>
          <button type="button" onClick={() => onDelete(c.id)} className="mr-1 rounded p-2 text-slate-400 opacity-100 hover:text-rose-600 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100" aria-label="Delete conversation">
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export default function AskPage() {
  const { user, can } = useAuth();
  const [switchedOn, switchKnown] = useSwitch('askSikaDesk');
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['insights', 'status'], queryFn: () => api.get('/insights/status') });
  const conversations = useQuery({ queryKey: ['insights', 'conversations'], queryFn: () => api.get('/insights/conversations') });
  const [conversationId, setConversationId] = useState(null);
  const [turns, setTurns] = useState([]);
  const [pending, setPending] = useState(null); // the turn being answered
  const [question, setQuestion] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const abortRef = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, pending?.answer, pending?.visuals.length, pending?.status]);
  useEffect(() => () => abortRef.current?.abort(), []);

  async function send(text) {
    const q = text.trim();
    if (!q || pending) return;
    setQuestion('');
    const ac = new AbortController();
    abortRef.current = ac;
    let turn = { question: q, answer: '', visuals: [], status: null };
    setPending(turn);
    const update = (patch) => setPending((turn = { ...turn, ...(typeof patch === 'function' ? patch(turn) : patch) }));
    try {
      await api.stream(
        '/insights/ask',
        { question: q, ...(conversationId && { conversationId }) },
        (e) => {
          if (e.type === 'status') update({ status: e.text });
          else if (e.type === 'text') update((t) => ({ answer: t.answer + e.delta, status: null }));
          else if (e.type === 'visual') update((t) => ({ visuals: [...t.visuals, e.visual] }));
          else if (e.type === 'error') update({ error: e.message });
          else if (e.type === 'done') {
            setConversationId(e.conversationId);
            turn = { ...e.turn };
          }
        },
        { signal: ac.signal },
      );
    } catch (err) {
      if (err.name === 'AbortError') turn = { ...turn, error: 'Stopped.' };
      else turn = { ...turn, error: err.message };
      if (!turn.answer && !turn.visuals.length && err.name !== 'AbortError') setQuestion(q); // let them retry
    } finally {
      abortRef.current = null;
      setTurns((list) => [...list, turn]);
      setPending(null);
      qc.invalidateQueries({ queryKey: ['insights'] });
      inputRef.current?.focus();
    }
  }

  async function open(id) {
    if (pending) return;
    setShowHistory(false);
    setLoadingConv(true);
    try {
      const c = await api.get(`/insights/conversations/${id}`);
      setConversationId(c.id);
      setTurns(c.turns);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingConv(false);
    }
  }

  function startNew() {
    if (pending) return;
    setShowHistory(false);
    setConversationId(null);
    setTurns([]);
    inputRef.current?.focus();
  }

  async function remove(id) {
    if (!window.confirm('Delete this conversation?')) return;
    try {
      await api.del(`/insights/conversations/${id}`);
      if (id === conversationId) startNew();
      qc.invalidateQueries({ queryKey: ['insights', 'conversations'] });
    } catch (err) {
      toast.error(err.message);
    }
  }

  if (status.isLoading) return <Loading />;
  if (status.error) return <ErrorBox error={status.error} />;
  const s = status.data;
  const firstName = user?.name?.split(' ')[0];
  const empty = turns.length === 0 && !pending;
  const limitReached = s.budgetReached || s.questionsToday >= s.dailyLimit;
  const history = <HistoryList conversations={conversations.data} activeId={conversationId} onOpen={open} onNew={startNew} onDelete={remove} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <div className="sticky top-6">
          <p className="mb-2 px-3 text-xs font-semibold tracking-wide text-slate-500 uppercase">Conversations</p>
          {history}
        </div>
      </aside>

      <section className="mx-auto flex w-full max-w-3xl min-w-0 flex-col">
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              <Sparkles className="size-5 text-brand-600" /> Ask SikaDesk
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">Ask about loans, collections, arrears and staff performance in plain English.</p>
          </div>
          <div className="flex shrink-0 gap-1.5 lg:hidden">
            <button type="button" onClick={() => setShowHistory(true)} className="grid size-10 place-items-center rounded-lg text-slate-600 ring-1 ring-slate-200" aria-label="Conversations">
              <History className="size-4.5" />
            </button>
            <button type="button" onClick={startNew} className="grid size-10 place-items-center rounded-lg text-slate-600 ring-1 ring-slate-200" aria-label="New conversation">
              <MessageSquarePlus className="size-4.5" />
            </button>
          </div>
        </header>

        {switchKnown && !switchedOn ? (
          <div className="card p-6 text-sm text-slate-600">
            <p className="font-medium text-slate-900">Ask SikaDesk is switched off.</p>
            <p className="mt-1">
              {can('ops.settings')
                ? <>Switch it on under <Link className="text-brand-700 underline" to="/admin/operations">Operations settings → Daily accounts &amp; apps</Link>.</>
                : 'An administrator can make it available.'}
            </p>
          </div>
        ) : !s.enabled ? (
          <div className="card p-6 text-sm text-slate-600">
            <p className="font-medium text-slate-900">Ask SikaDesk is not switched on yet.</p>
            <p className="mt-1">
              {can('company.manage')
                ? 'Add an Anthropic API key as ANTHROPIC_API_KEY in the server settings (Dokploy → Environment), then redeploy.'
                : 'Ask your system administrator to switch it on.'}
            </p>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-6">
              {loadingConv && <Loading />}
              {empty && !loadingConv && (
                <div className="py-6 sm:py-10">
                  <p className="font-display text-2xl font-semibold tracking-tight text-slate-900">{firstName ? `Good to see you, ${firstName}.` : 'Welcome.'}</p>
                  <p className="mt-1 text-slate-500">What would you like to know about the business today?</p>
                  <div className="mt-6 grid gap-2 sm:grid-cols-2">
                    {SUGGESTIONS.map((q) => (
                      <button key={q} type="button" disabled={limitReached} onClick={() => send(q)} className="rounded-xl px-4 py-3 text-left text-sm text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50 hover:ring-slate-300 disabled:opacity-50">
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {turns.map((t, i) => (
                <div key={i} className="space-y-4">
                  <Question text={t.question} />
                  <Answer turn={t} />
                </div>
              ))}
              {pending && (
                <div className="space-y-4">
                  <Question text={pending.question} />
                  <Answer turn={pending} pending />
                </div>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(question);
              }}
              className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] mt-6 bg-white/95 pt-2 pb-1 backdrop-blur lg:bottom-0 lg:pb-4"
            >
              <div className="flex items-end gap-2 rounded-2xl bg-white p-2 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.25)] ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-brand-500/60">
                <textarea
                  ref={inputRef}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      send(question);
                    }
                  }}
                  rows={1}
                  maxLength={2000}
                  disabled={limitReached}
                  placeholder={limitReached ? (s.budgetReached ? 'Monthly budget reached' : "You've reached today's question limit") : turns.length ? 'Ask a follow-up…' : 'Ask a question…'}
                  aria-label="Your question"
                  className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none [field-sizing:content]"
                />
                {pending ? (
                  <button type="button" onClick={() => abortRef.current?.abort()} className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-900 text-white" aria-label="Stop">
                    <Square className="size-3.5 fill-current" />
                  </button>
                ) : (
                  <button type="submit" disabled={!question.trim() || limitReached} className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-700 text-white transition disabled:bg-slate-200 disabled:text-slate-400" aria-label="Ask">
                    <ArrowUp className="size-4.5" />
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </section>

      {showHistory && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Conversations">
          <button type="button" className="absolute inset-0 bg-slate-900/40" onClick={() => setShowHistory(false)} aria-label="Close" />
          <div className="absolute inset-x-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-semibold text-slate-900">Conversations</p>
              <button type="button" onClick={() => setShowHistory(false)} className="rounded p-2 text-slate-500" aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            {history}
          </div>
        </div>
      )}
    </div>
  );
}
