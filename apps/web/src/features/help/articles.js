/**
 * The built-in manual: one Markdown file per chapter in ./content, bundled with the app.
 * Each starts with a heading block:
 *   ---
 *   title: Loans
 *   section: Lending          (the contents group)
 *   order: 30                 (place within the group)
 *   routes: /loans, /loans/:id, /loans/new   (screens this chapter explains: the Help button opens it)
 *   who: Loan officers, branch managers, cashiers
 *   summary: One line for the contents and search results.
 *   ---
 */
import { headingsOf, plainText } from './markdown.jsx';

const files = import.meta.glob('./content/*.md', { query: '?raw', import: 'default', eager: true });

export const SECTIONS = ['Getting started', 'Role guides', 'Lending', 'Customers & groups', 'Cash & collections', 'Savings', 'Investments', 'Reports & messages', 'Accounting', 'Finance', 'Compliance', 'Administration', 'Reference'];

function parseFile(path, raw) {
  const slug = path.split('/').pop().replace(/\.md$/, '');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw.replace(/\r/g, ''));
  const meta = {};
  if (m) for (const line of m[1].split('\n')) { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  const body = m ? m[2] : raw;
  return {
    slug,
    title: meta.title ?? slug,
    section: meta.section ?? 'Reference',
    order: Number(meta.order ?? 100),
    routes: (meta.routes ?? '').split(',').map((r) => r.trim()).filter(Boolean),
    who: meta.who ?? '',
    summary: meta.summary ?? '',
    body,
    headings: headingsOf(body),
    text: plainText(`${meta.title ?? ''} ${meta.summary ?? ''} ${body}`).toLowerCase(),
  };
}

export const ARTICLES = Object.entries(files).map(([p, raw]) => parseFile(p, raw)).sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.order - b.order || a.title.localeCompare(b.title));
export const bySlug = Object.fromEntries(ARTICLES.map((a) => [a.slug, a]));
export const grouped = SECTIONS.map((s) => [s, ARTICLES.filter((a) => a.section === s)]).filter(([, list]) => list.length);

/** The chapter for a screen: the most specific route pattern that matches (":id" matches one part). */
export function articleForPath(pathname) {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  let best = null;
  let bestScore = -1;
  for (const a of ARTICLES) {
    for (const r of a.routes) {
      const rp = r.split('/').filter(Boolean);
      if (rp.length !== parts.length) continue;
      let score = 0;
      let ok = true;
      rp.forEach((seg, i) => { if (seg.startsWith(':')) return; if (seg === parts[i]) score += 2; else ok = false; });
      if (ok && score > bestScore) { best = a; bestScore = score; }
    }
  }
  return best;
}

/** Search every chapter: each word must appear; the title counts most. Returns chapters with a snippet. */
export function searchArticles(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return ARTICLES
    .filter((a) => words.every((w) => a.text.includes(w)))
    .map((a) => {
      const title = a.title.toLowerCase();
      const score = words.reduce((t, w) => t + (title.includes(w) ? 10 : 0) + (a.summary.toLowerCase().includes(w) ? 3 : 0) + Math.min(5, a.text.split(w).length - 1), 0);
      const at = a.text.indexOf(words[0]);
      const snippet = at < 0 ? a.summary : `${at > 60 ? '…' : ''}${a.text.slice(Math.max(0, at - 60), at + 140).trim()}…`;
      return { ...a, score, snippet };
    })
    .sort((x, y) => y.score - x.score);
}
