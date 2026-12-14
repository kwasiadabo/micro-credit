/**
 * The built-in manual as a PDF: the whole of it with a cover, contents and bookmarks, or one chapter. Drawn from the
 * same chapter files the Help screen shows, in the Markdown the manual uses (see apps/web/src/features/help/markdown.jsx).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND, PRODUCT, displayDate } from '@mc/shared';
import { today } from '../../lib/time.js';

const FONTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assets/fonts');
const INK = '#1e293b';
const MUTED = '#64748b';
const RULE = '#cbd5e1';
const BLUE = BRAND.colors.blue;
const CALLOUT = { tip: ['Tip', '#ecfdf5', '#059669'], warning: ['Take care', '#fffbeb', '#d97706'], note: ['Note', '#eff6ff', '#2563eb'] };
const BODY = 10;

/** The few signs on the app's buttons that the font doesn't have. */
const SIGNS = { '🔍': '(search)', '☰': '≡', '✕': '×', 'ⓘ': '(i)', '↺': '(start again)' };
const readable = (s) => s.replace(/🔍|☰|✕|ⓘ|↺/gu, (c) => SIGNS[c]);

// --- Markdown ------------------------------------------------------------------------------------------
/** Inline text as runs: { text, font, color, to (chapter) | link (web) }. */
export function runs(text, style = {}) {
  const out = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ ...style, text: text.slice(last, m.index) });
    if (m[1] != null) out.push(...runs(m[1], { ...style, font: 'bold' }));
    else if (m[2] != null) out.push(...runs(m[2], { ...style, font: style.font ?? 'italic' }));
    else if (m[3] != null) out.push({ ...style, text: m[3] });
    else if (m[4] != null) out.push({ ...style, text: `[${m[4]}]` });
    else if (m[6].startsWith('help:')) out.push(...runs(m[5], { ...style, color: BLUE, to: m[6].slice(5).split('#')[0] }));
    else if (m[6].startsWith('/')) out.push(...runs(m[5], style)); // a screen of the app
    else out.push(...runs(m[5], { ...style, color: BLUE, link: m[6] }));
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ ...style, text: text.slice(last) });
  return out;
}

const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
export function blocks(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const take = (test) => { const got = []; while (i < lines.length && test(lines[i])) { got.push(lines[i]); i += 1; } return got; };
  while (i < lines.length) {
    const line = lines[i];
    const h = /^(#{2,4})\s+(.*)$/.exec(line);
    if (!line.trim()) i += 1;
    else if (h) { out.push({ type: 'h', level: h[1].length, text: h[2].trim() }); i += 1; }
    else if (/^---+\s*$/.test(line)) { out.push({ type: 'hr' }); i += 1; }
    else if (line.startsWith('>')) {
      const body = take((l) => l.startsWith('>')).map((l) => l.replace(/^>\s?/, ''));
      const first = /^\[!(tip|warning|note)\]\s*(.*)$/i.exec(body[0]);
      if (first) body[0] = first[2];
      out.push({ type: 'callout', kind: first ? first[1].toLowerCase() : 'note', body: body.filter((b) => b.trim()) });
    } else if (line.startsWith('|')) {
      const [head, ...rest] = take((l) => l.startsWith('|'));
      out.push({ type: 'table', head: cells(head), body: rest.filter((r) => !/^\|\s*:?-{2,}/.test(r)).map(cells) });
    } else if (ITEM.test(line)) {
      const items = [];
      for (const l of take((x) => ITEM.test(x) || /^\s{2,}\S/.test(x))) {
        const m = ITEM.exec(l);
        if (m) items.push({ deep: m[1].length >= 2, ordered: /\d/.test(m[2]), text: m[3] });
        else items.at(-1).text += ` ${l.trim()}`;
      }
      out.push({ type: 'list', items });
    } else {
      const para = [line.trim()];
      i += 1;
      para.push(...take((l) => l.trim() && !/^(#{2,4}\s|>|\||---|\s*([-*]|\d+\.)\s)/.test(l)).map((l) => l.trim()));
      out.push({ type: 'p', text: para.join(' ') });
    }
  }
  return out;
}

// --- Drawing -------------------------------------------------------------------------------------------
/** The company named on the cover: an example, never the real company using the app. */
const EXAMPLE_COMPANY = 'Variable-X';

/** Draws the manual on a PDFKit document whose first page is open. `whole` adds the cover, contents and bookmarks. */
export function drawManual(doc, chapters, { whole = true } = {}) {
  for (const [name, file] of [['regular', 'Regular'], ['bold', 'Bold'], ['italic', 'Italic']]) doc.registerFont(name, path.join(FONTS, `LiberationSans-${file}.ttf`));
  const left = doc.page.margins.left + 14;
  const width = doc.page.width - 2 * left;
  const top = doc.page.margins.top + 6;
  const bottom = doc.page.height - doc.page.margins.bottom - 14;
  const here = new Set(chapters.map((c) => c.slug)); // links to chapters that aren't in this file stay plain
  doc.info.Title = whole ? `${PRODUCT.name} manual` : `${PRODUCT.name} manual: ${chapters[0].title}`;

  let y = top;
  const newPage = () => { doc.addPage(); y = top; };
  const ensure = (h) => { if (y + h > bottom) newPage(); };

  const known = new Map();
  const measure = (text, font, size) => {
    const k = `${font}|${size}|${text}`;
    if (!known.has(k)) known.set(k, doc.font(font).fontSize(size).widthOfString(text));
    return known.get(k);
  };
  /** Wraps runs into lines of pieces { text, x, w, font, color, to, link }; neighbours in one style stay one piece. */
  const wrap = (list, w, size) => {
    const lines = [[]];
    let x = 0;
    for (const r of list) {
      const font = r.font ?? 'regular';
      for (const word of readable(r.text).split(/(\s+)/)) {
        if (!word) continue;
        const space = /^\s+$/.test(word);
        if (space && x === 0) continue;
        const text = space ? ' ' : word;
        const ww = measure(text, font, size);
        if (!space && x > 0 && x + ww > w) { lines.push([]); x = 0; }
        const line = lines.at(-1);
        const prev = line.at(-1);
        if (prev && prev.run === r) { prev.text += text; prev.w += ww; } else line.push({ ...r, run: r, font, text, x, w: ww });
        x += ww;
      }
    }
    return lines;
  };
  const drawLine = (line, x, at, size, color = INK) => {
    for (const p of line) {
      const text = p.text.trimEnd();
      if (!text) continue;
      doc.font(p.font).fontSize(size).fillColor(p.color && (p.link || here.has(p.to)) ? p.color : color).text(text, x + p.x, at, { lineBreak: false });
      if (p.link) doc.link(x + p.x, at, p.w, size * 1.2, p.link);
      else if (p.to && here.has(p.to)) doc.goTo(x + p.x, at, p.w, size * 1.2, p.to);
    }
  };
  /** A paragraph that may run over to the next page. */
  const para = (list, { x = left, w = width, size = BODY, lead = 1.45, color, after = 7 } = {}) => {
    for (const line of wrap(list, w, size)) { ensure(size * lead); drawLine(line, x, y, size, color); y += size * lead; }
    y += after;
  };

  const table = (b) => {
    const size = 8.5;
    const lh = size * 1.35;
    const pad = 5;
    const n = b.head.length;
    const rows = b.body.map((r) => Array.from({ length: n }, (_, i) => runs(r[i] ?? '', i === 0 ? { font: 'bold' } : {})));
    const head = b.head.map((h) => runs(h, { font: 'bold' }));
    // Each column gets room for its longest word, and the rest by how much text it holds.
    const size1 = (list) => list.reduce((a, r) => a + measure(readable(r.text), r.font ?? 'regular', size), 0);
    const word = (list) => Math.max(0, ...list.flatMap((r) => readable(r.text).split(/\s+/).map((t) => measure(t, r.font ?? 'regular', size))));
    const all = [head, ...rows];
    const least = head.map((_, i) => Math.min(width / n, Math.max(...all.map((r) => word(r[i]))) + 2 * pad + 1));
    const wish = head.map((_, i) => Math.min(width * 1.5, Math.max(...all.map((r) => size1(r[i]))) + 2 * pad + 1));
    const spare = width - least.reduce((a, v) => a + v, 0);
    const want = wish.map((v, i) => Math.max(1, v - least[i]));
    const wanted = want.reduce((a, v) => a + v, 0);
    const cols = least.map((v, i) => v + (spare * want[i]) / wanted);
    const row = (list, isHead) => {
      const wrapped = list.map((c, i) => wrap(c, cols[i] - 2 * pad, size));
      const h = Math.max(...wrapped.map((l) => l.length)) * lh + 2 * pad - 2;
      if (y + h > bottom) { newPage(); if (!isHead) row(head, true); }
      if (isHead) doc.rect(left, y, width, h).fill('#e8edf7');
      let x = left;
      wrapped.forEach((lines, i) => { lines.forEach((l, j) => drawLine(l, x + pad, y + pad + j * lh, size, isHead ? BLUE : INK)); x += cols[i]; });
      y += h;
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor(RULE).stroke();
    };
    ensure(60);
    row(head, true);
    rows.forEach((r) => row(r));
    y += 10;
  };

  const callout = (b) => {
    const [label, fill, edge] = CALLOUT[b.kind];
    const size = 9.5;
    const lh = size * 1.4;
    const lines = b.body.flatMap((t, i) => wrap([...(i ? [] : [{ text: `${label}: `, font: 'bold' }]), ...runs(t)], width - 24, size));
    const h = lines.length * lh + 14;
    ensure(h);
    doc.rect(left, y, width, h).fill(fill);
    doc.rect(left, y, 3, h).fill(edge);
    lines.forEach((l, i) => drawLine(l, left + 14, y + 8 + i * lh, size));
    y += h + 9;
  };

  const list = (b) => {
    let n = 0;
    let sub = 0;
    for (const it of b.items) {
      if (it.deep) sub += 1; else { n += 1; sub = 0; }
      const x = left + (it.deep ? 34 : 16);
      ensure(BODY * 1.45);
      doc.font('regular').fontSize(BODY).fillColor(MUTED).text(it.ordered ? `${it.deep ? sub : n}.` : it.deep ? '–' : '•', x - 14, y, { lineBreak: false });
      para(runs(it.text), { x, w: width - (x - left), after: 3 });
    }
    y += 5;
  };

  const chapter = (c) => {
    doc.addNamedDestination(c.slug, 'XYZ', null, null, null);
    para([{ text: c.section.toUpperCase(), font: 'bold' }], { size: 8, color: MUTED, after: 2 });
    para([{ text: c.title, font: 'bold' }], { size: 20, lead: 1.25, color: BLUE, after: 4 });
    if (c.summary) para(runs(c.summary), { size: 11, color: MUTED, after: 3 });
    if (c.who) para([{ text: 'Who: ', font: 'bold' }, { text: c.who }], { size: 9, color: MUTED, after: 3 });
    doc.moveTo(left, y + 3).lineTo(left + width, y + 3).lineWidth(1.2).strokeColor(BRAND.colors.gold).stroke();
    y += 16;
    for (const b of blocks(c.body)) {
      if (b.type === 'h') { ensure(70); y += b.level === 2 ? 7 : 3; para(runs(b.text, { font: 'bold' }), { size: { 2: 14, 3: 11.5, 4: 10 }[b.level], lead: 1.3, color: b.level === 2 ? BLUE : INK, after: 5 }); }
      else if (b.type === 'p') para(runs(b.text));
      else if (b.type === 'hr') { ensure(12); doc.moveTo(left, y + 2).lineTo(left + width, y + 2).lineWidth(0.5).strokeColor(RULE).stroke(); y += 12; }
      else ({ table, callout, list })[b.type](b);
    }
  };

  if (!whole) { chapters.forEach((c, i) => { if (i) newPage(); chapter(c); }); return; }

  // Cover
  doc.rect(0, 0, doc.page.width, 250).fill(BLUE);
  doc.rect(0, 250, doc.page.width, 5).fill(BRAND.colors.gold);
  doc.font('bold').fontSize(38).fillColor('#fff').text(PRODUCT.name, left, 120, { lineBreak: false });
  doc.font('regular').fontSize(20).text('User manual', left, 170, { lineBreak: false });
  y = 300;
  para([{ text: EXAMPLE_COMPANY, font: 'bold' }], { size: 15, after: 4 });
  para([{ text: `As at ${displayDate(today())}` }], { size: 11, color: MUTED, after: 16 });
  para([{ text: 'How every screen works, field by field, and how each role does its daily work. The same manual is in the app: press Help at the top of any screen to open the chapter about it.' }], { size: 11 });

  // Contents: room is set aside now and filled in when the page numbers are known.
  const groups = Map.groupBy(chapters, (c) => c.section);
  const entries = [];
  newPage();
  const firstContents = doc.bufferedPageRange().count - 1;
  y += 28;
  let sheet = 0;
  const place = (h, entry) => { if (y + h > bottom) { newPage(); sheet += 1; } entries.push({ ...entry, sheet, y }); y += h; };
  for (const [section, list2] of groups) {
    if (y + 40 > bottom) { newPage(); sheet += 1; }
    y += 7;
    place(16, { section });
    for (const c of list2) place(14, { chapter: c });
  }

  const pageOf = new Map();
  for (const [section, list2] of groups) {
    let mark;
    for (const c of list2) {
      newPage();
      pageOf.set(c.slug, doc.bufferedPageRange().count);
      mark ??= doc.outline.addItem(section);
      mark.addItem(c.title);
      chapter(c);
    }
  }

  const last = doc.bufferedPageRange().count - 1;
  doc.switchToPage(firstContents);
  doc.font('bold').fontSize(20).fillColor(BLUE).text('Contents', left, top, { lineBreak: false });
  for (const e of entries) {
    doc.switchToPage(firstContents + e.sheet);
    if (e.section) { doc.font('bold').fontSize(10.5).fillColor(BLUE).text(e.section, left, e.y, { lineBreak: false }); continue; }
    const no = String(pageOf.get(e.chapter.slug));
    const noWidth = measure(no, 'regular', BODY);
    const titleWidth = measure(e.chapter.title, 'regular', BODY);
    doc.font('regular').fontSize(BODY).fillColor(INK).text(e.chapter.title, left + 12, e.y, { lineBreak: false }).text(no, left + width - noWidth, e.y, { lineBreak: false });
    doc.moveTo(left + 12 + titleWidth + 6, e.y + 9).lineTo(left + width - noWidth - 6, e.y + 9).lineWidth(0.5).dash(1, { space: 3 }).strokeColor(RULE).stroke().undash();
    doc.goTo(left, e.y, width, 14, e.chapter.slug);
  }
  doc.switchToPage(last);
}
