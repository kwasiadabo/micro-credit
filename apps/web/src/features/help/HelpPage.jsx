import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Download, ExternalLink, Printer, Search, X } from 'lucide-react';
import { Button, Input, cx } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { ARTICLES, bySlug, grouped, searchArticles } from './articles.js';
import { Markdown } from './markdown.jsx';

/** Contents down the side: every chapter by group; the open one marked. */
function Contents({ current, onPick }) {
  return (
    <nav aria-label="Manual contents" className="help-toc space-y-5 text-sm">
      {grouped.map(([section, list]) => (
        <div key={section}>
          <h2 className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{section}</h2>
          <ul className="space-y-0.5">
            {list.map((a) => (
              <li key={a.slug}>
                <Link
                  to={`/help/${a.slug}`}
                  onClick={onPick}
                  aria-current={current === a.slug ? 'page' : undefined}
                  className={cx('block rounded-md px-2 py-1 transition-colors', current === a.slug ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}
                >
                  {a.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Download the manual as a PDF: every chapter, or the one given. */
const useDownload = (chapter) => useAction(() => api.file('/help/manual.pdf', { chapter }, { download: true }));

/** A screen of the app a chapter explains, without ":id" parts (those need a record). */
const screenOf = (a) => a.routes.find((r) => !r.includes(':') && r !== '/help');

function Article({ a }) {
  const { hash } = useLocation();
  const i = ARTICLES.indexOf(a);
  const prev = ARTICLES[i - 1];
  const next = ARTICLES[i + 1];
  const screen = screenOf(a);
  const download = useDownload(a.slug);
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [a.slug, hash]);
  return (
    <article className="min-w-0">
      <p className="text-xs font-semibold tracking-wider text-brand-600 uppercase">{a.section}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{a.title}</h1>
      {a.summary && <p className="mt-2 text-base text-slate-600">{a.summary}</p>}
      <div className="no-print mt-3 flex flex-wrap items-center gap-2 text-sm">
        {a.who && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">Who: {a.who}</span>}
        {screen && <Link to={screen} className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-brand-700 hover:bg-brand-50"><ExternalLink className="size-3.5" />Open this screen</Link>}
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100"><Printer className="size-3.5" />Print</button>
        <button type="button" disabled={download.isPending} onClick={() => download.mutate()} className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"><Download className="size-3.5" />Download chapter</button>
      </div>
      {a.headings.length > 2 && (
        <nav aria-label="On this page" className="no-print mt-5 rounded-lg bg-slate-50 px-4 py-3 text-sm ring-1 ring-slate-200">
          <p className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">On this page</p>
          <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">{a.headings.map((h) => <li key={h.id}><a href={`#${h.id}`} className="text-brand-700 hover:underline">{h.text}</a></li>)}</ul>
        </nav>
      )}
      <div className="mt-6"><Markdown source={a.body} /></div>
      <div className="no-print mt-10 flex flex-wrap justify-between gap-3 border-t border-slate-200 pt-5 text-sm">
        {prev ? <Link to={`/help/${prev.slug}`} className="inline-flex items-center gap-1.5 text-brand-700 hover:underline"><ArrowLeft className="size-4" />{prev.title}</Link> : <span />}
        {next && <Link to={`/help/${next.slug}`} className="inline-flex items-center gap-1.5 text-brand-700 hover:underline">{next.title}<ArrowRight className="size-4" /></Link>}
      </div>
    </article>
  );
}

function Home() {
  const start = bySlug.welcome;
  const guides = grouped.find(([s]) => s === 'Role guides')?.[1] ?? [];
  return (
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">SikaDesk manual</h1>
      <p className="mt-2 max-w-2xl text-base text-slate-600">How every screen works, field by field, and how each role does its daily work. Search above, pick a chapter, or press <b>Help</b> at the top of any screen to open the chapter about it.</p>
      {start && <Link to="/help/welcome" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800"><BookOpen className="size-4" />Start here: {start.title}</Link>}
      {guides.length > 0 && (
        <>
          <h2 className="mt-8 text-lg font-semibold text-slate-900">Your role, day by day</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {guides.map((g) => (
              <Link key={g.slug} to={`/help/${g.slug}`} className="card block p-4 transition-colors hover:border-brand-200 hover:bg-brand-50/30">
                <p className="font-semibold text-slate-900">{g.title}</p>
                <p className="mt-1 text-sm text-slate-500">{g.summary}</p>
              </Link>
            ))}
          </div>
        </>
      )}
      <h2 className="mt-8 text-lg font-semibold text-slate-900">Every chapter</h2>
      <div className="mt-3 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {grouped.filter(([s]) => s !== 'Role guides').map(([section, list]) => (
          <div key={section}>
            <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">{section}</h3>
            <ul className="mt-2 space-y-1 text-sm">{list.map((a) => <li key={a.slug}><Link to={`/help/${a.slug}`} className="text-brand-700 hover:underline">{a.title}</Link></li>)}</ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function Results({ q, onPick }) {
  const found = useMemo(() => searchArticles(q), [q]);
  return (
    <div className="min-w-0">
      <h1 className="text-xl font-semibold text-slate-900">{found.length ? `${found.length} chapter${found.length === 1 ? '' : 's'} mention “${q.trim()}”` : `Nothing in the manual mentions “${q.trim()}”`}</h1>
      {!found.length && <p className="mt-2 text-sm text-slate-600">Try fewer or different words, e.g. a screen's name or what you want to do (“reverse payment”, “close the month”).</p>}
      <ul className="mt-4 space-y-3">
        {found.map((a) => (
          <li key={a.slug}>
            <Link to={`/help/${a.slug}`} onClick={onPick} className="card block p-4 transition-colors hover:border-brand-200 hover:bg-brand-50/30">
              <p className="text-xs font-semibold tracking-wider text-brand-600 uppercase">{a.section}</p>
              <p className="mt-0.5 font-semibold text-slate-900">{a.title}</p>
              <p className="mt-1 line-clamp-2 text-sm text-slate-500">{a.snippet}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Help & manual: /help (start), /help/:slug (a chapter); ?q= searches every chapter. */
export default function HelpPage() {
  const { slug } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [showToc, setShowToc] = useState(false);
  const download = useDownload();
  useEffect(() => { setSp(q ? { q } : {}, { replace: true }); }, [q, setSp]);
  const a = slug ? bySlug[slug] : null;
  const clear = () => { setQ(''); setShowToc(false); };
  return (
    <>
      <p className="no-print mb-3 flex items-center gap-1.5 text-sm font-medium text-slate-500"><BookOpen className="size-4" /><Link to="/help" className="hover:text-brand-700">Help &amp; manual</Link></p>
      <div className="no-print mb-6 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xl">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <Input
            className="pr-9 pl-9"
            placeholder="Search the manual, e.g. reverse a repayment"
            aria-label="Search the manual"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { const top = searchArticles(q)[0]; if (top) { clear(); nav(`/help/${top.slug}`); } } if (e.key === 'Escape') setQ(''); }}
          />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute top-2 right-2 rounded p-1 text-slate-400 hover:text-slate-600"><X className="size-4" /></button>}
        </div>
        <button type="button" className="rounded-lg px-3 py-2 text-sm font-medium text-brand-700 ring-1 ring-slate-200 hover:bg-slate-50 lg:hidden" onClick={() => setShowToc((v) => !v)} aria-expanded={showToc}>Contents</button>
        <Button variant="secondary" icon={Download} loading={download.isPending} onClick={() => download.mutate()}>Download manual (PDF)</Button>
      </div>
      <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className={cx('no-print lg:sticky lg:top-24 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pr-2', showToc ? 'block' : 'hidden')}>
          <Contents current={a?.slug} onPick={clear} />
        </aside>
        <div className="max-w-3xl">
          {q.trim() ? <Results q={q} onPick={clear} /> : a ? <Article a={a} /> : slug ? <p className="text-slate-600">That chapter doesn't exist. <Link to="/help" className="text-brand-700 underline">See every chapter</Link>.</p> : <Home />}
        </div>
      </div>
    </>
  );
}
