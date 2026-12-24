/**
 * A small Markdown renderer for the built-in manual (our own text, so only what the manual uses):
 *   ## / ### headings (given ids for "On this page"), paragraphs, - and 1. lists (one level of nesting by two
 *   spaces), | tables |, > callouts ("> [!tip]", "> [!warning]", "> [!note]" on the first line), ---,
 *   **bold**, *italic*, `code`, [[Key]] for a keyboard key, [text](help:slug) to another chapter,
 *   [text](/path) to a screen of the app, [text](https://…) to the web.
 */
import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Info, Lightbulb } from 'lucide-react';

export const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Inline: **bold**, *italic*, `code`, [[key]], [text](href). */
export function inline(text, keyBase = 'i') {
  const out = [];
  const re = /(\*\*([^*]+)\*\*)|(\*([^*]+)\*)|(`([^`]+)`)|(\[\[([^\]]+)\]\])|(\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0;
  let m;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${keyBase}-${n++}`;
    if (m[1]) out.push(<strong key={k} className="font-semibold text-slate-900">{inline(m[2], k)}</strong>);
    else if (m[3]) out.push(<em key={k}>{inline(m[4], k)}</em>);
    else if (m[5]) out.push(<code key={k} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-slate-800">{m[6]}</code>);
    else if (m[7]) out.push(<kbd key={k} className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[0.8em] text-slate-700 shadow-[0_1px_0_#cbd5e1]">{m[8]}</kbd>);
    else if (m[9]) {
      const [label, href] = [m[10], m[11]];
      if (href.startsWith('help:')) {
        const [slug, hash] = href.slice(5).split('#');
        out.push(<Link key={k} to={`/help/${slug}${hash ? `#${hash}` : ''}`} className="font-medium text-brand-700 underline decoration-brand-200 underline-offset-2 hover:decoration-brand-600">{inline(label, k)}</Link>);
      } else if (/^\/(?!\/)/.test(href)) {
        out.push(<Link key={k} to={href} className="font-medium text-brand-700 underline decoration-brand-200 underline-offset-2 hover:decoration-brand-600">{inline(label, k)}</Link>);
      } else if (/^https:\/\//i.test(href)) {
        out.push(<a key={k} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline underline-offset-2">{inline(label, k)}</a>);
      } else {
        // Anything else (javascript:, data:, plain http) is shown as text, never as a link.
        out.push(<Fragment key={k}>{inline(label, k)}</Fragment>);
      }
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const CALLOUT = {
  tip: { icon: Lightbulb, box: 'bg-emerald-50 ring-emerald-200 text-emerald-950', label: 'Tip' },
  warning: { icon: AlertTriangle, box: 'bg-amber-50 ring-amber-200 text-amber-950', label: 'Take care' },
  note: { icon: Info, box: 'bg-brand-50 ring-brand-100 text-brand-950', label: 'Note' },
};

/** Split into blocks. */
function parse(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    let m;
    if ((m = /^(#{2,4})\s+(.*)$/.exec(line))) { blocks.push({ type: 'h', level: m[1].length, text: m[2].trim() }); i += 1; continue; }
    if (/^---+\s*$/.test(line)) { blocks.push({ type: 'hr' }); i += 1; continue; }
    if (line.startsWith('>')) {
      const body = [];
      while (i < lines.length && lines[i].startsWith('>')) { body.push(lines[i].replace(/^>\s?/, '')); i += 1; }
      let kind = 'note';
      const first = /^\[!(tip|warning|note)\]\s*(.*)$/i.exec(body[0] ?? '');
      if (first) { kind = first[1].toLowerCase(); body[0] = first[2]; }
      blocks.push({ type: 'callout', kind, body: body.filter((b, j) => j > 0 || b.trim()).join('\n') });
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) { rows.push(lines[i]); i += 1; }
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(1).filter((r) => !/^\|\s*:?-{2,}/.test(r)).map(cells);
      blocks.push({ type: 'table', head, body });
      continue;
    }
    if (/^(\s*)([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && (/^(\s*)([-*]|\d+\.)\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const l = lines[i];
        const lm = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(l);
        if (lm && lm[1].length < 2) items.push({ text: lm[3], sub: [] });
        else if (lm) items.at(-1).sub.push({ text: lm[3], ordered: /\d/.test(lm[2]) });
        else items.at(-1).text += ` ${l.trim()}`;
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{2,4}\s|>|\||---|(\s*)([-*]|\d+\.)\s)/.test(lines[i])) { para.push(lines[i].trim()); i += 1; }
    blocks.push({ type: 'p', text: para.join(' ') });
  }
  return blocks;
}

/** Headings of a chapter (for "On this page"). */
export const headingsOf = (md) => parse(md).filter((b) => b.type === 'h' && b.level === 2).map((b) => ({ id: slugify(b.text), text: b.text }));

/** Plain text of a chapter (for search). */
export const plainText = (md) => md.replace(/[*`#>|[\]]/g, ' ').replace(/\(help:[^)]+\)|\(\/[^)]*\)/g, ' ').replace(/\s+/g, ' ');

export function Markdown({ source }) {
  const blocks = parse(source);
  return (
    <div className="help-body space-y-4 text-[15px] leading-relaxed text-slate-700">
      {blocks.map((b, n) => {
        const k = `b${n}`;
        if (b.type === 'h') {
          const id = slugify(b.text);
          if (b.level === 2) return <h2 key={k} id={id} className="scroll-mt-24 border-t border-slate-200 pt-6 text-xl font-semibold text-slate-900 first:border-0 first:pt-0">{inline(b.text, k)}</h2>;
          if (b.level === 3) return <h3 key={k} id={id} className="scroll-mt-24 pt-2 text-base font-semibold text-slate-900">{inline(b.text, k)}</h3>;
          return <h4 key={k} id={id} className="scroll-mt-24 text-sm font-semibold tracking-wide text-slate-500 uppercase">{inline(b.text, k)}</h4>;
        }
        if (b.type === 'hr') return <hr key={k} className="border-slate-200" />;
        if (b.type === 'p') return <p key={k}>{inline(b.text, k)}</p>;
        if (b.type === 'callout') {
          const c = CALLOUT[b.kind] ?? CALLOUT.note;
          return (
            <div key={k} className={`flex gap-3 rounded-lg px-4 py-3 text-sm ring-1 ${c.box}`} role="note">
              <c.icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1"><span className="sr-only">{c.label}: </span>{b.body.split('\n').map((t, j) => <p key={j}>{inline(t, `${k}-${j}`)}</p>)}</div>
            </div>
          );
        }
        if (b.type === 'table') {
          return (
            <div key={k} className="overflow-x-auto rounded-lg ring-1 ring-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase"><tr>{b.head.map((h, j) => <th key={j} className="px-3 py-2 font-semibold">{inline(h, `${k}-h${j}`)}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {b.body.map((r, j) => <tr key={j} className="align-top">{r.map((c, x) => <td key={x} className={`px-3 py-2 ${x === 0 ? 'font-medium text-slate-900' : ''}`}>{inline(c, `${k}-${j}-${x}`)}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
          );
        }
        const List = b.ordered ? 'ol' : 'ul';
        return (
          <List key={k} className={`space-y-1.5 pl-6 ${b.ordered ? 'list-decimal' : 'list-disc'} marker:text-slate-400`}>
            {b.items.map((it, j) => (
              <li key={j} className="pl-1">
                {inline(it.text, `${k}-${j}`)}
                {it.sub.length > 0 && (
                  <Fragment>
                    {(() => { const Sub = it.sub[0].ordered ? 'ol' : 'ul'; return <Sub className={`mt-1 space-y-1 pl-5 ${it.sub[0].ordered ? 'list-decimal' : 'list-[circle]'}`}>{it.sub.map((s, x) => <li key={x}>{inline(s.text, `${k}-${j}-${x}`)}</li>)}</Sub>; })()}
                  </Fragment>
                )}
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
