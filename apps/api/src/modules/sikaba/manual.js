/**
 * The built-in manual, as Sikaba reads it: the same chapter files the Help & manual screen shows
 * (apps/web/src/features/help/content/*.md), so Sikaba and the manual never disagree. Read once, in a fixed order,
 * so the text sent to Claude is identical on every question (and stays in the prompt cache).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// The same folder in development and in the API image (the Dockerfile copies it to the same place).
export const MANUAL_DIR = path.resolve(here, '../../../../web/src/features/help/content');

// The manual's own contents order (apps/web/src/features/help/articles.js).
const SECTIONS = ['Getting started', 'Role guides', 'Lending', 'Customers & groups', 'Cash & collections', 'Savings', 'Investments', 'Reports & messages', 'Accounting', 'Finance', 'Compliance', 'Administration', 'Reference'];

function parse(file, raw) {
  const slug = path.basename(file, '.md');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw.replace(/\r/g, ''));
  const meta = {};
  if (m) for (const line of m[1].split('\n')) { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  const list = (v) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return {
    slug, title: meta.title ?? slug, section: meta.section ?? 'Reference', order: Number(meta.order ?? 100), routes: meta.routes ?? '', who: meta.who ?? '', summary: meta.summary ?? '', body: (m ? m[2] : raw).trim(),
    perms: list(meta.perms), // any one of these opens the chapter (its screens); none = everyone
    roles: list(meta.roles), // a role guide: for that role (and administrators, who manage everyone's roles)
  };
}

let cached;
/** Every chapter, in the manual's order. */
export function chapters() {
  if (!cached) {
    const files = fs.readdirSync(MANUAL_DIR).filter((f) => f.endsWith('.md')).sort();
    cached = files.map((f) => parse(f, fs.readFileSync(path.join(MANUAL_DIR, f), 'utf8')))
      .sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.order - b.order || a.title.localeCompare(b.title));
  }
  return cached;
}

/**
 * The chapters a person may read: those for screens their role can open (any one of the chapter's permissions), the
 * guide to their own role, and the chapters for everyone. Sikaba is given only these, so it can't explain screens or
 * tasks outside the person's role.
 */
export function canRead(user, c) {
  const has = (p) => (user?.permissions ?? []).includes(p);
  if (c.roles.length) return c.roles.includes(user?.role) || has('users.manage');
  return !c.perms.length || c.perms.some(has);
}
export const chaptersFor = (user) => chapters().filter((c) => canRead(user, c));

/** Manual text, as one string: each chapter tagged with its slug (for help: links), screens and audience. */
export function manualText(list = chapters()) {
  return list.map((c) => [
    `<chapter slug="${c.slug}" title="${c.title}" section="${c.section}"${c.routes ? ` screens="${c.routes}"` : ''}${c.who ? ` who="${c.who}"` : ''}>`,
    c.summary,
    c.body,
    '</chapter>',
  ].filter(Boolean).join('\n')).join('\n\n');
}

/** The chapter that explains a screen (the most specific route that matches; ":id" matches one part). */
export function chapterForPath(pathname) {
  const parts = String(pathname ?? '').replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').filter(Boolean);
  let best = null;
  let bestScore = -1;
  for (const c of chapters()) {
    for (const r of c.routes.split(',').map((x) => x.trim()).filter(Boolean)) {
      const rp = r.split('/').filter(Boolean);
      if (rp.length !== parts.length) continue;
      let score = 0;
      const ok = rp.every((seg, i) => (seg.startsWith(':') ? true : seg === parts[i] && (score += 2)));
      if (ok && score > bestScore) { best = c; bestScore = score; }
    }
  }
  return best;
}
