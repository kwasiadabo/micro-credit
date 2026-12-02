/**
 * Export the general ledger for QuickBooks or Xero.
 *
 *   xero        Xero "Manual Journal" CSV import: *Narration, *Date, Description, *AccountCode, *TaxRate,
 *               *Amount (debit positive, credit negative), TrackingName1/TrackingOption1 (branch)
 *   quickbooks  QuickBooks Online journal entry import (spreadsheet): Journal No, Journal Date, Account,
 *               Debits, Credits, Description, Location (branch)
 *   iif         QuickBooks Desktop IIF general journal (TRNS/SPL/ENDTRNS)
 *   accounts    The chart of accounts as CSV, to create the matching accounts in the other system first
 * Account codes are this ledger's codes; set up the same codes (or a mapping) in the target before importing.
 */
import { Op } from 'sequelize';
import { badRequest } from '../../lib/errors.js';
import { Branch, GlAccount, Journal, JournalLine } from '../../models/index.js';

const csvCell = (v) => {
  const s = String(v ?? '');
  // Spreadsheet formula injection: a leading =, +, - or @ is neutralised for text (amounts are numbers).
  const safe = /^[=+@]/.test(s) || (/^-/.test(s) && Number.isNaN(Number(s))) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const amount = (minor) => (minor / 100).toFixed(2);
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const mdy = (iso) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
const TYPE = { ASSET: 'Asset', LIABILITY: 'Liability', EQUITY: 'Equity', INCOME: 'Revenue', EXPENSE: 'Expense' };

async function journals(from, to) {
  return Journal.findAll({
    where: { status: 'POSTED', date: { [Op.gte]: from, [Op.lte]: to } },
    include: [{ model: JournalLine, as: 'lines', include: [{ model: GlAccount, as: 'account', attributes: ['code', 'name', 'type'] }, { model: Branch, as: 'branch', attributes: ['name'] }] }],
    order: [['date', 'ASC'], ['id', 'ASC'], [{ model: JournalLine, as: 'lines' }, 'id', 'ASC']],
  });
}

export async function exportLedger({ format, from, to }) {
  if (format === 'accounts') {
    const accounts = await GlAccount.findAll({ order: [['code', 'ASC']] });
    return { filename: 'chart-of-accounts.csv', type: 'text/csv', body: csv([['Code', 'Name', 'Type', 'Description', 'Active'], ...accounts.map((a) => [a.code, a.name, TYPE[a.type], a.description ?? '', a.active ? 'Yes' : 'No'])]) };
  }
  if (!from || !to || from > to) throw badRequest('Choose the period to export');
  const js = await journals(from, to);
  if (format === 'xero') {
    const rows = [['*Narration', '*Date', 'Description', '*AccountCode', '*TaxRate', '*Amount', 'TrackingName1', 'TrackingOption1']];
    for (const j of js) for (const l of j.lines) rows.push([`${j.journalNo} ${j.narration}`, dmy(j.date), l.memo ?? j.narration, l.account.code, 'Tax Exempt', amount(l.debit - l.credit), 'Branch', l.branch?.name ?? 'Company']);
    return { filename: `xero-journals-${from}-to-${to}.csv`, type: 'text/csv', body: csv(rows) };
  }
  if (format === 'quickbooks') {
    const rows = [['Journal No', 'Journal Date', 'Account', 'Debits', 'Credits', 'Description', 'Location']];
    for (const j of js) for (const l of j.lines) rows.push([j.journalNo, mdy(j.date), `${l.account.code} ${l.account.name}`, l.debit ? amount(l.debit) : '', l.credit ? amount(l.credit) : '', l.memo ?? j.narration, l.branch?.name ?? 'Company']);
    return { filename: `quickbooks-journals-${from}-to-${to}.csv`, type: 'text/csv', body: csv(rows) };
  }
  if (format === 'iif') {
    const tab = (r) => r.map((v) => String(v ?? '').replace(/[\t\r\n]/g, ' ')).join('\t');
    const out = [tab(['!TRNS', 'TRNSTYPE', 'DATE', 'ACCNT', 'AMOUNT', 'DOCNUM', 'MEMO']), tab(['!SPL', 'TRNSTYPE', 'DATE', 'ACCNT', 'AMOUNT', 'DOCNUM', 'MEMO']), tab(['!ENDTRNS'])];
    for (const j of js) {
      j.lines.forEach((l, i) => out.push(tab([i === 0 ? 'TRNS' : 'SPL', 'GENERAL JOURNAL', mdy(j.date), `${l.account.code} ${l.account.name}`, amount(l.debit - l.credit), j.journalNo, l.memo ?? j.narration])));
      out.push(tab(['ENDTRNS']));
    }
    return { filename: `quickbooks-desktop-${from}-to-${to}.iif`, type: 'text/plain', body: `${out.join('\r\n')}\r\n` };
  }
  throw badRequest('Unknown export format');
}
