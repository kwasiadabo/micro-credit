/**
 * The audit log as a workbook to analyse: every entry with the customers it affected and the texts it sent, a row
 * for each text and for each customer affected, and counts by person, by activity and by day. Every sheet has
 * filter buttons on its headings, so it can be sorted, filtered and pivoted in Excel straight away.
 * The CSV is the Entries sheet on its own.
 */
import ExcelJS from 'exceljs';
import { BRAND } from '@mc/shared';
import { neutralise } from '../reports/export.js';
import { activityName } from './describe.js';

const LIST_CAP = 25; // names or numbers in one cell of Entries; the full lists are on their own sheets
const BLUE = 'FF012891';

const dayOf = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(new Date(d));
const timeOf = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Accra' });
const capped = (list, what) => (list.length > LIST_CAP ? `${list.slice(0, LIST_CAP).join('; ')}; … and ${list.length - LIST_CAP} more (see ${what})` : list.join('; '));
const unique = (list) => [...new Set(list.filter(Boolean))];

function cell(v, type) {
  if (v == null || v === '') return null;
  if (type === 'money') return Number(v) / 100;
  if (type === 'int') return Number(v);
  if (type === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : v;
  }
  return neutralise(String(v));
}

function sheet(wb, name, columns, rows, { note } = {}) {
  const ws = wb.addWorksheet(name);
  let first = 1;
  if (note) {
    ws.addRow([note]).font = { italic: true, color: { argb: 'FF555555' } };
    first = 2;
  }
  const head = ws.addRow(columns.map((c) => c.label));
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } }));
  for (const r of rows) ws.addRow(columns.map((c) => cell(r[c.key], c.type)));
  columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.width ?? (c.type === 'int' || c.type === 'money' ? 12 : c.type === 'date' ? 12 : 22);
    if (c.type === 'money') col.numFmt = '#,##0.00';
    if (c.type === 'date') col.numFmt = 'd mmm"." yy';
    if (c.wrap) col.alignment = { wrapText: true, vertical: 'top' };
  });
  ws.autoFilter = { from: { row: first, column: 1 }, to: { row: first + rows.length, column: columns.length } };
  ws.views = [{ state: 'frozen', ySplit: first }];
  return ws;
}

const ENTRY_COLUMNS = [
  { key: 'id', label: 'Entry', type: 'int', width: 9 },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'time', label: 'Time', width: 10 },
  { key: 'person', label: 'Person', width: 24 },
  { key: 'role', label: 'Role', width: 18 },
  { key: 'group', label: 'Activity group', width: 20 },
  { key: 'activity', label: 'Activity', width: 30 },
  { key: 'summary', label: 'What happened', width: 70, wrap: true },
  { key: 'record', label: 'Record', width: 30 },
  { key: 'customerCount', label: 'Customers affected', type: 'int', width: 11 },
  { key: 'customers', label: 'Customers', width: 40, wrap: true },
  { key: 'amount', label: 'Amount (GHS)', type: 'money', csv: (v) => (v == null ? '' : (v / 100).toFixed(2)) },
  { key: 'textCount', label: 'Texts sent', type: 'int', width: 10 },
  { key: 'phones', label: 'Sent to (numbers)', width: 30, wrap: true },
  { key: 'messages', label: 'Text message', width: 60, wrap: true },
  { key: 'about', label: 'Details', width: 60, wrap: true },
  { key: 'device', label: 'Device', width: 24 },
  { key: 'ip', label: 'IP address', width: 16 },
  { key: 'location', label: 'Location (lat, long)', width: 22 },
  { key: 'action', label: 'Action code', width: 24 },
  { key: 'entityType', label: 'Record type', width: 16 },
  { key: 'entityId', label: 'Record no.', width: 10 },
  { key: 'details', label: 'Details as recorded', width: 50 },
  { key: 'chainNo', label: 'Chain no.', type: 'int', width: 10 },
  { key: 'hash', label: 'Hash', width: 30 },
];

/** Rows for the Entries sheet (and the CSV). */
function entryRows(rows) {
  return rows.map((r) => {
    const d = r.details && typeof r.details === 'object' ? r.details : {};
    const person = r.user ? r.user.name : r.who;
    return {
      id: r.id,
      date: dayOf(r.createdAt),
      time: timeOf(r.createdAt),
      person: r.user?.email ? `${person} <${r.user.email}>` : person,
      role: r.whoRole ?? '',
      group: r.categoryLabel,
      activity: activityName(r.action, r.entityType),
      summary: r.summary,
      record: r.record?.label ?? '',
      customerCount: r.customerCount,
      customers: capped(r.customers.map((c) => `${c.name} (${c.customerNo})`), 'the Customers affected sheet'),
      amount: typeof d.amount === 'number' ? d.amount : null,
      textCount: r.messageCount || null,
      phones: capped(unique(r.messages.map((m) => m.phone).concat(r.testPhone ?? [])), 'the Text messages sheet'),
      messages: capped(unique(r.messages.map((m) => m.message)), 'the Text messages sheet'),
      about: r.lines.map(([k, v]) => `${k}: ${v}`).join('; '),
      device: r.device ?? '',
      ip: r.ip ?? '',
      location: r.latitude != null ? `${r.latitude}, ${r.longitude}` : '',
      action: r.action,
      entityType: r.entityType ?? '',
      entityId: r.entityId ?? '',
      details: r.details == null ? '' : JSON.stringify(r.details),
      chainNo: r.chainNo,
      hash: r.hash ?? '',
    };
  });
}

/**
 * `rows` are described entries with every customer and text (describe(..., { full: true })); `summary` is
 * auditSummary() for the same filters. Gives the Entries table (for the CSV) and a writer for the workbook.
 */
export function auditWorkbook(rows, summary, { companyName, filters }) {
  const entries = { columns: ENTRY_COLUMNS, data: entryRows(rows) };
  async function xlsx(stream) {
    const wb = new ExcelJS.Workbook();
    wb.creator = companyName;
    wb.created = new Date();

    // About: what this file is, for whom and which filters.
    const about = wb.addWorksheet('About');
    about.addRow([companyName]).font = { bold: true, size: 13 };
    about.addRow([BRAND.tagline]).font = { italic: true, color: { argb: 'FF06770D' } };
    about.addRow(['Audit log']).font = { bold: true, size: 12 };
    about.addRow([filters]).font = { italic: true, color: { argb: 'FF555555' } };
    about.addRow([`Downloaded ${dayOf(new Date())} at ${timeOf(new Date())}`]).font = { italic: true, color: { argb: 'FF555555' } };
    about.addRow([]);
    const texts = rows.reduce((n, r) => n + r.messages.length, 0);
    const affected = new Set(rows.flatMap((r) => r.customers.map((c) => c.id)));
    for (const [k, v] of [['Entries', rows.length], ['People', summary.people], ['Customers affected', affected.size], ['Text messages sent', texts]]) about.addRow([k, v]).getCell(1).font = { bold: true };
    about.addRow([]);
    about.addRow(['Sheets']).font = { bold: true };
    for (const line of [
      ['Entries', 'Everything that happened, one row each: who, when, what, the customers it affected and the texts it sent.'],
      ['Text messages', 'One row for each text: who sent it, the number, the customer, the message and whether it was delivered.'],
      ['Customers affected', 'One row for each customer an entry affected, to see everything done to a customer.'],
      ['By person', 'How many things each person did, in each activity group.'],
      ['By activity', 'How often each activity happened, and by how many people.'],
      ['By day', 'How many things happened each day, and by how many people.'],
    ]) about.addRow(line);
    about.addRow([]);
    about.addRow(['Each sheet has filter buttons on its headings. Times are Ghana time. The last columns of Entries (action code to hash) are the log as recorded, for external auditors.']).font = { italic: true, color: { argb: 'FF555555' } };
    about.getColumn(1).width = 22;
    about.getColumn(2).width = 100;

    sheet(wb, 'Entries', ENTRY_COLUMNS, entries.data);

    sheet(wb, 'Text messages', [
      { key: 'entry', label: 'Entry', type: 'int', width: 9 },
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'time', label: 'Time', width: 10 },
      { key: 'by', label: 'Sent by', width: 24 },
      { key: 'activity', label: 'Activity', width: 28 },
      { key: 'kind', label: 'Kind of text', width: 18 },
      { key: 'phone', label: 'Number', width: 16 },
      { key: 'to', label: 'Customer', width: 30 },
      { key: 'message', label: 'Message', width: 80, wrap: true },
      { key: 'status', label: 'Status', width: 16 },
      { key: 'error', label: 'Why not sent', width: 30 },
    ], rows.flatMap((r) => r.messages.map((m) => ({ entry: r.id, date: dayOf(m.at ?? r.createdAt), time: timeOf(m.at ?? r.createdAt), by: r.who, activity: activityName(r.action, r.entityType), kind: m.kind, phone: m.phone, to: m.to ?? (m.customerId ? `Customer #${m.customerId}` : 'Not a customer'), message: m.message, status: m.status, error: m.error ?? '' }))));

    sheet(wb, 'Customers affected', [
      { key: 'entry', label: 'Entry', type: 'int', width: 9 },
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'time', label: 'Time', width: 10 },
      { key: 'customer', label: 'Customer', width: 26 },
      { key: 'customerNo', label: 'Customer no.', width: 14 },
      { key: 'phone', label: 'Phone', width: 16 },
      { key: 'by', label: 'Done by', width: 24 },
      { key: 'group', label: 'Activity group', width: 20 },
      { key: 'activity', label: 'Activity', width: 30 },
      { key: 'summary', label: 'What happened', width: 70, wrap: true },
    ], rows.flatMap((r) => r.customers.map((c) => ({ entry: r.id, date: dayOf(r.createdAt), time: timeOf(r.createdAt), customer: c.name, customerNo: c.customerNo, phone: c.phone ?? '', by: r.who, group: r.categoryLabel, activity: activityName(r.action, r.entityType), summary: r.summary }))));

    const groups = summary.byCategory;
    sheet(wb, 'By person', [
      { key: 'who', label: 'Person', width: 28 },
      { key: 'role', label: 'Role', width: 18 },
      { key: 'entries', label: 'Entries', type: 'int', width: 10 },
      ...groups.map((g) => ({ key: g.category, label: g.label, type: 'int', width: 14 })),
    ], summary.byPerson.map((p) => ({ who: p.who, role: p.role ?? '', entries: p.entries, ...p.byCategory })));

    sheet(wb, 'By activity', [
      { key: 'group', label: 'Activity group', width: 22 },
      { key: 'name', label: 'Activity', width: 44 },
      { key: 'entries', label: 'Entries', type: 'int', width: 10 },
      { key: 'people', label: 'People', type: 'int', width: 10 },
      { key: 'action', label: 'Action code', width: 26 },
    ], summary.byActivity.map((a) => ({ group: a.categoryLabel, name: a.name, entries: a.entries, people: a.people, action: a.action })));

    sheet(wb, 'By day', [
      { key: 'day', label: 'Date', type: 'date' },
      { key: 'entries', label: 'Entries', type: 'int', width: 10 },
      { key: 'people', label: 'People', type: 'int', width: 10 },
    ], summary.byDay);

    await wb.xlsx.write(stream);
  }
  return { entries, xlsx };
}
