/** The manual as a PDF: the whole of it, one chapter, and that the font can print everything in it. */
import PDFDocument from 'pdfkit';
import { beforeAll, describe, expect, it } from 'vitest';
import { blocks, drawManual, runs } from '../src/modules/help/manual-pdf.js';
import { chapters } from '../src/modules/sikaba/manual.js';
import { api, login } from './helpers.js';

let token;
beforeAll(async () => { token = await login('admin@microcredit.local', 'Admin@12345'); });
const binary = (res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); };
const get = (query = '') => api().get(`/api/v1/help/manual.pdf${query}`).set('Authorization', as(token)).buffer(true).parse(binary);
const as = (t) => (t.startsWith('Bearer') ? t : `Bearer ${t}`);

describe('the manual as a PDF', () => {
  it('downloads whole or by chapter, when signed in', async () => {
    const all = await get();
    expect(all.status).toBe(200);
    expect(all.headers['content-type']).toContain('application/pdf');
    expect(all.headers['content-disposition']).toContain('sikadesk-manual.pdf');
    expect(all.body.subarray(0, 5).toString()).toBe('%PDF-');
    const one = await get('?chapter=loans');
    expect(one.headers['content-disposition']).toContain('sikadesk-manual-loans.pdf');
    expect(one.body.length).toBeLessThan(all.body.length / 3);
    expect((await get('?chapter=nothing-like-it')).status).toBe(404);
    expect((await api().get('/api/v1/help/manual.pdf')).status).toBe(401);
  });

  it('puts every chapter on its own page, and the font has every sign used', () => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
    doc.resume();
    const missing = new Set();
    const words = [];
    const text = doc.text.bind(doc);
    doc.text = (s, ...rest) => { words.push(s); for (const c of String(s)) if (!doc._font.font.hasGlyphForCodePoint(c.codePointAt(0))) missing.add(c); return text(s, ...rest); };
    drawManual(doc, chapters());
    expect([...missing]).toEqual([]);
    expect(words.join(' ')).toContain('Variable-X');
    expect(words.join(' ')).not.toMatch(/\bFTG\b|First Time Grade/i); // never a real customer
    expect(doc.bufferedPageRange().count).toBeGreaterThan(chapters().length);
    doc.end();
  });

  it('reads the Markdown the manual uses', () => {
    expect(blocks('## A\n\ntext\nmore\n\n- one\n  - deep\n- two\n\n> [!tip] Hi\n\n| a | b |\n|---|---|\n| 1 | 2 |').map((b) => b.type)).toEqual(['h', 'p', 'list', 'callout', 'table']);
    expect(runs('See **[Loans](help:loans#x)** or `a`')).toEqual([{ text: 'See ' }, expect.objectContaining({ text: 'Loans', font: 'bold', to: 'loans' }), { text: ' or ' }, { text: 'a' }]);
  });
});
