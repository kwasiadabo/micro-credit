import { PassThrough } from 'node:stream';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND, displayDate, displayDay, formatMoney } from '@mc/shared';

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assets');
const LOGO = fs.readFileSync(path.join(ASSETS, 'ftg-logo.jpg'));
const EMBLEM = fs.readFileSync(path.join(ASSETS, 'ftg-emblem.png'));
export const BRAND_BLUE = BRAND.colors.blue;

/**
 * Letterhead used on every PDF.
 *  full    — the complete logo (schedules, receipts)
 *  compact — emblem + company name + tagline on one band (reports, which need the page height)
 * Leaves doc.y below the header.
 */
export function letterhead(doc, { companyName = BRAND.name, variant = 'full', logo } = {}) {
  const left = doc.page.margins.left;
  const top = doc.page.margins.top - 8;
  const right = doc.page.width - doc.page.margins.right;
  if (logo?.custom) {
    // Uploaded logo: fit it in a box, with the company name and tagline beside it
    // (an uploaded mark may not contain the name, unlike the built-in FTG artwork).
    const h = variant === 'full' ? 54 : 40;
    const w = variant === 'full' ? 150 : 110;
    doc.image(logo.buffer, left, top, { fit: [w, h], valign: 'center' });
    const used = w; // company name starts after the logo box
    doc.font('Helvetica-Bold').fontSize(variant === 'full' ? 15 : 13).fillColor(BRAND_BLUE).text(companyName, left + used + 12, top + (variant === 'full' ? 12 : 6), { lineBreak: false });
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#06770d').text(BRAND.tagline, left + used + 12, top + (variant === 'full' ? 32 : 24), { lineBreak: false });
  } else if (variant === 'full') {
    doc.image(LOGO, left, top, { height: 54 });
  } else {
    doc.image(EMBLEM, left, top, { height: 40 });
    doc.font('Helvetica-Bold').fontSize(13).fillColor(BRAND_BLUE).text(companyName, left + 48, top + 6, { lineBreak: false });
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#06770d').text(BRAND.tagline, left + 48, top + 24, { lineBreak: false });
  }
  const lineY = top + (variant === 'full' ? 62 : 48);
  doc.moveTo(left, lineY).lineTo(right, lineY).lineWidth(1.5).strokeColor(BRAND.colors.gold).stroke().lineWidth(1);
  doc.x = left;
  doc.y = lineY + 10;
}

/** PDF standard fonts have no ₵ glyph, so documents print the ISO code instead. */
export const pdfMoney = (minor) => `GHS ${formatMoney(Number(minor ?? 0)).replace(/[^\d.,-]/g, '')}`;

/**
 * Column: { key, label, type: 'text' | 'money' | 'date' | 'int' | 'pct', width? }
 * Money values are minor units; pct values are numbers like 12.5 meaning 12.5 %.
 */
export function formatCell(value, type) {
  if (value == null || value === '') return '';
  switch (type) {
    case 'money':
      return formatMoney(Number(value)).replace(/[^\d.,-]/g, '');
    case 'pct':
      return `${Number(value).toFixed(2)}%`;
    case 'date':
      return displayDate(value);
    case 'day': // a date with its weekday (payment schedules)
      return /^\d{4}-\d{2}-\d{2}/.test(String(value)) ? displayDay(value) : String(value);
    case 'int':
      return String(value);
    default:
      return String(value);
  }
}

/** Receipts print on A5 (half an A4 sheet). */
export const RECEIPT_PAGE = 'A5';

export function sendPdf(res, filename, draw, { landscape = false, size = 'A4', title } = {}) {
  const small = size !== 'A4';
  // The title is what a PDF viewer shows at the top (in the app's report panel too), not a file code.
  const named = title ?? filename.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const doc = new PDFDocument({ size, layout: landscape ? 'landscape' : 'portrait', margin: small ? 28 : 36, bufferPages: true, displayTitle: true, info: { Title: named } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('X-Document-Title', encodeURIComponent(named)); // the app shows it above the document
  doc.pipe(res);
  draw(doc);
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would make PDFKit start a new page; lift the margin first.
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const bottom = doc.page.height - (small ? 18 : 24);
    const m = doc.page.margins.left;
    doc.fontSize(small ? 6 : 7).fillColor('#888').text(`SikaDesk  ·  Page ${i + 1} of ${range.count}  ·  Generated ${displayDate(new Date())} ${new Date().toISOString().slice(11, 16)} GMT`, m, bottom, {
      width: doc.page.width - 2 * m,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins.bottom = savedBottom;
  }
  doc.end();
}

/** The same PDF as sendPdf, as bytes (to keep a document exactly as issued). */
export function pdfBuffer(filename, draw, opts) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const sink = new PassThrough();
    sink.setHeader = () => {};
    sink.on('data', (c) => chunks.push(c));
    sink.on('end', () => resolve(Buffer.concat(chunks)));
    sink.on('error', reject);
    try {
      sendPdf(sink, filename, draw, opts);
    } catch (err) {
      reject(err);
    }
  });
}

/** Draw a table that flows across pages, repeating the header. */
export function drawTable(doc, columns, rows, totals) {
  const left = doc.page.margins.left;
  const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const weights = columns.map((c) => c.width ?? (c.type === 'text' ? 2 : 1.2));
  const scale = usable / weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => w * scale);
  const fontSize = columns.length > 10 ? 6.5 : 7.5;
  const rowH = fontSize + 6;

  const header = () => {
    let x = left;
    const y = doc.y;
    doc.rect(left, y - 2, usable, rowH + 2).fill(BRAND_BLUE);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(fontSize);
    columns.forEach((c, i) => {
      doc.text(c.label, x + 2, y + 1, { width: widths[i] - 4, align: ['text', 'date', 'day'].includes(c.type) ? 'left' : 'right', lineBreak: false, ellipsis: true, height: fontSize + 2 });
      x += widths[i];
    });
    doc.y = y + rowH + 2;
    doc.font('Helvetica').fillColor('#111');
  };

  const line = (values, { bold = false, shade = false } = {}) => {
    if (doc.y + rowH > doc.page.height - doc.page.margins.bottom - 12) {
      doc.addPage();
      header();
    }
    const y = doc.y;
    if (shade) doc.rect(left, y - 1, usable, rowH).fill('#f1f4f8').fillColor('#111');
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
    let x = left;
    columns.forEach((c, i) => {
      doc.text(formatCell(values[c.key], c.type), x + 2, y + 1, { width: widths[i] - 4, align: ['text', 'date', 'day'].includes(c.type) ? 'left' : 'right', lineBreak: false, ellipsis: true, height: fontSize + 2 });
      x += widths[i];
    });
    doc.y = y + rowH;
  };

  header();
  rows.forEach((r, i) => line(r, { shade: i % 2 === 1, bold: !!r._bold }));
  if (totals) {
    doc.moveTo(left, doc.y).lineTo(left + usable, doc.y).strokeColor(BRAND_BLUE).stroke();
    doc.y += 2;
    line(totals, { bold: true });
  }
  if (!rows.length) doc.font('Helvetica-Oblique').fontSize(9).text('No records match the selected filters.', left, doc.y + 6);
}

export function reportPdf(res, report, { companyName, filtersText, logo }) {
  sendPdf(
    res,
    `${report.key}.pdf`,
    (doc) => {
      letterhead(doc, { companyName, variant: 'compact', logo });
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#111').text(report.title);
      if (filtersText) doc.font('Helvetica').fontSize(8).fillColor('#555').text(filtersText);
      if (report.summary?.length) {
        doc.moveDown(0.3).font('Helvetica').fontSize(8).fillColor('#111');
        doc.text(report.summary.map((s) => `${s.label}: ${formatCell(s.value, s.type)}`).join('    '));
      }
      doc.moveDown(0.6);
      drawTable(doc, report.columns, report.rows, report.totals);
    },
    { landscape: report.columns.length > 7, title: report.title },
  );
}

async function sendXlsx(res, wb, name) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

/** A report as a one-sheet workbook, or in its own layout when it builds its `workbook` itself. */
export async function reportXlsx(res, report, { companyName, filtersText }) {
  if (report.workbook) return sendXlsx(res, report.workbook(), report.filename ?? report.key);
  const wb = new ExcelJS.Workbook();
  wb.creator = companyName;
  const ws = wb.addWorksheet(report.title.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Report'); // Excel forbids [ ] : * ? / \ in sheet names
  ws.addRow([companyName]).font = { bold: true, size: 13 };
  ws.addRow([BRAND.tagline]).font = { italic: true, color: { argb: 'FF06770D' } };
  ws.addRow([report.title]).font = { bold: true, size: 12 };
  if (filtersText) ws.addRow([filtersText]).font = { italic: true, color: { argb: 'FF555555' } };
  for (const s of report.summary ?? []) ws.addRow([neutralise(s.label), toCell(s.value, s.type)]);
  ws.addRow([]);
  const head = ws.addRow(report.columns.map((c) => c.label));
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF012891' } }));
  for (const r of report.rows) {
    const row = ws.addRow(report.columns.map((c) => toCell(r[c.key], c.type)));
    if (r._bold) row.font = { bold: true };
  }
  if (report.totals) ws.addRow(report.columns.map((c) => toCell(report.totals[c.key], c.type))).font = { bold: true };
  report.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.type === 'text' ? 24 : 14;
    if (c.type === 'money') col.numFmt = '#,##0.00';
    if (c.type === 'pct') col.numFmt = '0.00"%"';
    // Excel number formats have no ordinal day, so "2nd Nov. 26" becomes "2 Nov. 26" in spreadsheets.
    if (c.type === 'date') {
      col.numFmt = 'd mmm"." yy';
      col.width = 12;
    }
    if (c.type === 'day') {
      col.numFmt = 'ddd d mmm"." yy';
      col.width = 16;
    }
  });
  ws.views = [{ state: 'frozen', ySplit: head.number }];
  return sendXlsx(res, wb, report.key);
}

/**
 * Text that starts like a formula (= + - @, tab or CR) is prefixed with an apostrophe so Excel shows it as
 * text instead of executing it — prevents CSV/formula injection via names, references or notes.
 */
export const neutralise = (s) => (typeof s === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

function toCell(v, type) {
  if (v == null || v === '') return null;
  if (type === 'text' || type == null) return neutralise(v);
  if (type === 'money') return Number(v) / 100;
  if (type === 'int' || type === 'pct') return Number(v);
  if (type === 'date' || type === 'day') {
    // Real Excel dates (sortable / filterable). Midnight UTC so the serial lands on the right day.
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : v;
  }
  return v;
}
