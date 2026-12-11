/**
 * Sikaba: the guide to using SikaDesk, a chat panel on every screen. It answers from the built-in manual, knows the
 * screen you are on and your role, and links to the manual's chapters and to screens. The conversation is kept for
 * this browser tab (sessionStorage) and goes back with each question.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUp, RotateCcw, Square, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { cx } from '../../components/ui.jsx';
import { Markdown } from '../help/markdown.jsx';
import { dateTime } from '../../lib/format.js';
import { articleForPath } from '../help/articles.js';

const KEY = 'mc.sikaba';
const CONVERSATION = 'mc.sikaba.conversation';
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) ?? []; } catch { return []; } };
/** This conversation's id (kept with the chat history); New conversation starts another. */
const conversationKey = (fresh = false) => {
  let k = sessionStorage.getItem(CONVERSATION);
  if (!k || fresh) { k = crypto.randomUUID(); sessionStorage.setItem(CONVERSATION, k); }
  return k;
};

/** When a message was sent: the time today, otherwise the date and time. */
export function sentAt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' });
  const day = (x) => x.toLocaleDateString('en-CA', { timeZone: 'Africa/Accra' });
  return day(d) === day(new Date()) ? time : dateTime(iso);
}

/** Sikaba's face: a round mark, used on the button and beside its answers. */
export function SikabaMark({ className }) {
  return (
    <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-600 to-emerald-500 font-display font-bold text-white shadow-sm', className)}>
      S
    </span>
  );
}

function suggestionsFor(pathname, user) {
  const here = pathname.startsWith('/help') ? null : articleForPath(pathname);
  return [
    here && `How does the ${here.title} screen work?`,
    here && `What can I do on the ${here.title} screen?`,
    user?.roleName && `What does ${/^[aeiou]/i.test(user.roleName) ? 'an' : 'a'} ${user.roleName.toLowerCase()} do each day in SikaDesk?`,
    'How do I record a loan repayment?',
    'What do PAR and arrears mean?',
  ].filter(Boolean).slice(0, 4);
}

function Message({ m, onLink }) {
  const time = m.at && <time dateTime={m.at} className="mt-1 block text-[11px] text-slate-400">{sentAt(m.at)}</time>;
  if (m.role === 'user') {
    return (
      <div className="ml-10 text-right">
        <div className="inline-block rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2 text-left text-sm whitespace-pre-wrap text-white">{m.content}</div>
        {time}
      </div>
    );
  }
  return (
    <div className="flex gap-2.5">
      <SikabaMark className="mt-0.5 size-7 text-xs" />
      <div className="min-w-0 flex-1">
      {/* Links inside an answer go to the manual or a screen; on a phone the panel closes so the page shows. */}
      <div className={cx('sikaba-answer rounded-2xl rounded-tl-md bg-slate-100 px-3.5 py-2.5 text-sm text-slate-800', m.error && 'bg-rose-50 text-rose-800')} onClick={(e) => e.target.closest('a') && onLink()}>
        {m.content ? <Markdown source={m.content} /> : <span className="inline-flex gap-1 py-1" aria-label="Sikaba is writing"><i className="size-1.5 animate-bounce rounded-full bg-slate-400" /><i className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:120ms]" /><i className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:240ms]" /></span>}
      </div>
      {time}
      </div>
    </div>
  );
}

export default function Sikaba() {
  const { user } = useAuth();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState(load);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const abort = useRef(null);
  const end = useRef(null);
  const input = useRef(null);
  const status = useQuery({ queryKey: ['sikaba-status'], queryFn: () => api.get('/sikaba/status'), staleTime: 60_000, enabled: !!user });

  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify(turns.filter((t) => !t.error).slice(-40))); }, [turns]);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'end' }); }, [turns, open]);
  useEffect(() => { if (open && !busy) input.current?.focus(); }, [open, busy]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && open) setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!user || status.data?.enabled === false) return null;

  const send = async (text) => {
    const question = text.trim();
    if (!question || busy) return;
    const history = [...turns.filter((t) => !t.error), { role: 'user', content: question, at: new Date().toISOString() }];
    setTurns([...history, { role: 'assistant', content: '' }]);
    setDraft('');
    setBusy(true);
    const ac = new AbortController();
    abort.current = ac;
    let answer = '';
    const show = (patch) => setTurns((t) => [...t.slice(0, -1), { role: 'assistant', content: answer, at: new Date().toISOString(), ...patch }]);
    try {
      await api.stream('/sikaba/ask', { turns: history.map(({ role, content }) => ({ role, content })), screen: loc.pathname, conversationKey: conversationKey() }, (e) => {
        if (e.type === 'text') { answer += e.delta; show(); }
        if (e.type === 'error') { answer = e.message; show({ error: true }); }
      }, { signal: ac.signal });
      if (!answer) { answer = 'Sorry, I have no answer for that. Try asking another way.'; show({ error: true }); }
    } catch (err) {
      if (ac.signal.aborted) { if (!answer) answer = '(Stopped.)'; show(); } else { answer = err.message; show({ error: true }); }
    } finally {
      setBusy(false);
      abort.current = null;
      status.refetch();
    }
  };

  const suggestions = suggestionsFor(loc.pathname, user);
  const left = status.data ? status.data.dailyLimit - status.data.questionsToday : null;
  const closeOnPhone = () => { if (window.innerWidth < 640) setOpen(false); };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="sikaba-panel"
        title="Ask Sikaba how to do something in SikaDesk"
        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 print:hidden"
      >
        <SikabaMark className="size-6 text-[11px]" /><span className="hidden sm:inline">Sikaba</span>
      </button>

      {/* Also floating at the bottom right of every page (above the phone's tab bar), while the panel is closed. */}
      {!open && createPortal(
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Ask Sikaba"
          title="Ask Sikaba how to do something in SikaDesk"
          className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 inline-flex items-center gap-2 rounded-full bg-white py-1.5 pr-1.5 pl-1.5 text-sm font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200 transition hover:shadow-xl hover:ring-brand-300 sm:pr-4 lg:right-6 lg:bottom-6 print:hidden"
        >
          <SikabaMark className="size-10 text-base" />
          <span className="hidden sm:inline">Ask Sikaba</span>
        </button>,
        document.body,
      )}
      {/* On the page body: the top bar's blur would otherwise make it the frame that "fixed" positions against. */}
      {open && createPortal(
        <section id="sikaba-panel" role="dialog" aria-label="Sikaba, your guide to SikaDesk" className="fixed inset-0 z-50 flex flex-col bg-white shadow-2xl sm:inset-auto sm:top-3 sm:right-3 sm:bottom-3 sm:w-[26rem] sm:rounded-2xl sm:ring-1 sm:ring-slate-200 print:hidden">
          <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
            <SikabaMark className="size-9 text-sm" />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-slate-900">Sikaba</h2>
              <p className="text-xs text-slate-500">Your guide to SikaDesk, from the manual</p>
            </div>
            {turns.length > 0 && <button type="button" onClick={() => { abort.current?.abort(); setTurns([]); conversationKey(true); }} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Start a new conversation" aria-label="New conversation"><RotateCcw className="size-4" /></button>}
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close Sikaba"><X className="size-5" /></button>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
            {turns.length === 0 && (
              <div>
                <div className="flex gap-2.5">
                  <SikabaMark className="mt-0.5 size-7 text-xs" />
                  <div className="rounded-2xl rounded-tl-md bg-slate-100 px-3.5 py-2.5 text-sm text-slate-800">
                    Hello {user.name?.split(' ')[0]}! I'm <b>Sikaba</b>. Ask me how to do something in SikaDesk, what a screen or a word means, or who does what. I answer from the SikaDesk manual.
                  </div>
                </div>
                <p className="mt-5 mb-2 text-xs font-medium text-slate-500">Try asking</p>
                <div className="flex flex-col items-start gap-2">
                  {suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} className="rounded-full bg-white px-3 py-1.5 text-left text-sm text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((m, i) => <Message key={i} m={m} onLink={closeOnPhone} />)}
            <div ref={end} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); send(draft); }} className="border-t border-slate-100 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="flex items-end gap-2 rounded-xl bg-slate-50 p-1.5 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-brand-500">
              <textarea
                ref={input}
                rows={1}
                value={draft}
                maxLength={2000}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(draft); } }}
                placeholder="Ask Sikaba…"
                aria-label="Your question for Sikaba"
                className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-slate-400"
              />
              {busy ? (
                <button type="button" onClick={() => abort.current?.abort()} className="grid size-9 place-items-center rounded-lg bg-slate-700 text-white hover:bg-slate-800" aria-label="Stop"><Square className="size-3.5 fill-current" /></button>
              ) : (
                <button type="submit" disabled={!draft.trim()} className="grid size-9 place-items-center rounded-lg bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-40" aria-label="Ask"><ArrowUp className="size-4" /></button>
              )}
            </div>
            <p className="mt-1.5 px-1 text-[11px] text-slate-400">
              Sikaba explains the app; it can't see your company's data or do things for you. Chats are kept, and administrators can read them.{left != null && left <= 10 ? ` ${Math.max(0, left)} questions left today.` : ''}
            </p>
          </form>
        </section>,
        document.body,
      )}
    </>
  );
}
