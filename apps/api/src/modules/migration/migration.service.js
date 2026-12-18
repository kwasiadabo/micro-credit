/**
 * Bringing data over from the previous system: customers, savings balances and loans in progress.
 *
 * Each import is checked first: the whole file is processed inside a database transaction that is then
 * rolled back, so the check applies exactly the rules the real import will. The import itself is all or
 * nothing — any row with an error and nothing is saved.
 *
 * Loans in progress: the schedule is rebuilt from the original terms (product, principal, rate, frequency,
 * instalments, disbursement date); the amount already repaid (or the balance still owed) is applied to the
 * instalments oldest first, so arrears and days past due follow from today's date. Penalties owed in the old
 * system can be brought as an amount; no back-penalties are charged for the time before the import.
 * Imported balances are not shown as disbursements or collections of today: the customer's loan account opens
 * with one "balance brought forward" entry.
 *
 * If the books are already open, each import also posts a journal against Opening balance equity, so the
 * ledger keeps matching the loan and savings records.
 */
import ExcelJS from 'exceljs';
import { Op } from 'sequelize';
import { allocatePayment, buildSchedule, instalmentOutstanding, toMinor } from '@mc/shared';
import { badRequest } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { sequelize, Account, Branch, CreditProduct, Customer, Loan, LoanSchedule, PriorPayment, ProductCharge, User } from '../../models/index.js';
import { customerBody } from '../customers/customers.routes.js';
import { customerWithId } from '../customers/duplicates.js';
import { openAccount } from '../accounts/accounts.service.js';
import { collateralHeld, post } from '../accounts/ledger.service.js';
import { engineTerms, refreshLoan, snapshotProduct } from '../loans/loans.service.js';
import { loadCalendar } from '../calendar/calendar.service.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { bookSettings, postJournal, systemAccount } from '../accounting/gl.service.js';

/** Template columns: key, heading, required, example, help. */
export const TEMPLATES = {
  customers: {
    title: 'Customers',
    columns: [
      ['externalRef', 'Old customer ID', true, 'C-00123', 'The customer\'s number in the old system; collateral and loan rows refer to it'],
      ['firstName', 'First name', true, 'Abena', ''],
      ['lastName', 'Last name', true, 'Mensah', ''],
      ['otherNames', 'Other names', false, '', ''],
      ['gender', 'Gender', false, 'FEMALE', 'MALE or FEMALE'],
      ['dateOfBirth', 'Date of birth', false, '1985-04-12', 'YYYY-MM-DD or DD/MM/YYYY'],
      ['phone', 'Phone', true, '0244123456', ''],
      ['altPhone', 'Other phone', false, '', ''],
      ['email', 'Email', false, '', ''],
      ['idType', 'ID type', false, 'GHANA_CARD', 'GHANA_CARD, PASSPORT, VOTER_ID, DRIVERS_LICENSE, SSNIT or OTHER'],
      ['idNumber', 'ID number', false, 'GHA-123456789-0', ''],
      ['address', 'Address', false, 'Makola, Accra', ''],
      ['city', 'City', false, 'Accra', ''],
      ['occupation', 'Occupation', false, 'Trader', ''],
      ['businessName', 'Business name', false, '', ''],
      ['branchCode', 'Branch code', true, 'ACC', 'The branch code as set up under Branches'],
      ['officerEmail', 'Loan officer email', false, '', 'The officer\'s username in this app; blank = unassigned'],
      ['kycVerified', 'KYC verified', false, 'YES', 'YES if the old system had verified the customer\'s ID'],
    ],
  },
  savings: {
    title: 'Collateral balances',
    columns: [
      ['customerRef', 'Old customer ID', true, 'C-00123', 'Old customer ID (or this app\'s customer number, e.g. CUS000012)'],
      ['balance', 'Collateral balance', true, '450.00', 'Total balance in the old system, including any cash collateral'],
    ],
  },
  loans: {
    title: 'Loans in progress',
    columns: [
      ['externalRef', 'Old loan number', true, 'L-2026-0456', ''],
      ['customerRef', 'Old customer ID', true, 'C-00123', 'Old customer ID (or this app\'s customer number)'],
      ['productCode', 'Product code', true, 'MKT-W', 'A credit product code set up in this app'],
      ['principal', 'Amount disbursed', true, '2000.00', 'Original principal'],
      ['disbursementDate', 'Disbursement date', true, '2026-09-15', ''],
      ['frequency', 'Repayment frequency', true, 'WEEKLY', 'DAILY, WEEKLY, BIWEEKLY or MONTHLY'],
      ['instalments', 'Number of instalments', true, '16', ''],
      ['firstRepaymentDate', 'First repayment date', false, '', 'Blank = from the product\'s grace period'],
      ['ratePct', 'Interest rate %', false, '', 'Blank = the product\'s rate; same basis as the product'],
      ['amountRepaid', 'Amount repaid so far', false, '1200.00', 'Fill this OR the next column'],
      ['outstanding', 'Balance still owed', false, '', 'Principal + interest + charges still owed (excluding penalties)'],
      ['penaltyOutstanding', 'Penalties owed', false, '0', 'Unpaid penalties in the old system'],
      ['collateralHeld', 'Cash collateral held', false, '0', 'Part of the customer\'s collateral locked against this loan'],
      ['officerEmail', 'Loan officer email', false, '', 'Blank = the customer\'s officer'],
    ],
  },
  payments: {
    title: 'Payment history',
    columns: [
      ['loanRef', 'Old loan number', true, 'L-2026-0456', 'Old loan number of a loan already imported (or this app\'s loan number)'],
      ['paymentDate', 'Payment date', true, '2026-07-20', 'On or before the day the loan was imported'],
      ['amount', 'Amount paid', true, '400.00', ''],
      ['reference', 'Old receipt number', false, 'R-88812', ''],
      ['method', 'Method', false, 'CASH', 'CASH, MOMO, BANK or as the old system recorded it'],
      ['notes', 'Notes', false, '', ''],
    ],
  },
};

export async function templateWorkbook(kind) {
  const t = TEMPLATES[kind];
  if (!t) throw badRequest('Unknown import');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(t.title);
  ws.addRow(t.columns.map(([, h, req]) => (req ? `${h} *` : h))).font = { bold: true };
  ws.addRow(t.columns.map(([, , , ex]) => ex));
  t.columns.forEach((_, i) => (ws.getColumn(i + 1).width = 22));
  ws.getColumn(1).numFmt = '@';
  const notes = wb.addWorksheet('How to fill');
  notes.addRow(['Column', 'Required', 'Notes']).font = { bold: true };
  for (const [, h, req, , help] of t.columns) notes.addRow([h, req ? 'Yes' : '', help]);
  notes.addRow([]);
  notes.addRow(['Delete the example row before importing. Keep the headings in the first row; the column order does not matter.']);
  notes.getColumn(1).width = 26;
  notes.getColumn(3).width = 90;
  return wb.xlsx.writeBuffer();
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]/g, '');
/** Headings earlier templates used, still read (normalised heading → column). */
const OLD_HEADINGS = { 'Collateral balances': { savingsbalance: 'balance' } };

function cellValue(v) {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') return v.text ?? v.result ?? (Array.isArray(v.richText) ? v.richText.map((r) => r.text).join('') : '');
  return String(v).trim();
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cur.trim()); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur.trim()); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}

/** File (xlsx or csv) → [{ _row, key: value }] using the template headings (order free, case/spaces ignored). */
export async function parseFile(kind, { buffer, originalname }, template = TEMPLATES[kind]) {
  const t = template;
  if (!t) throw badRequest('Unknown import');
  let grid;
  if (/\.xlsx$/i.test(originalname)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    grid = [];
    ws.eachRow({ includeEmpty: false }, (r) => grid.push(r.values.slice(1).map(cellValue)));
  } else if (/\.(csv|txt)$/i.test(originalname)) {
    grid = parseCsv(buffer.toString('utf8').replace(/^﻿/, ''));
  } else throw badRequest('Upload the template as an Excel (.xlsx) or CSV file');
  if (grid.length < 2) throw badRequest('The file has no data rows under the headings');
  const headings = grid[0].map(norm);
  const keyFor = new Map([...Object.entries(OLD_HEADINGS[t.title] ?? {}), ...t.columns.flatMap(([key, h]) => [[norm(h), key], [norm(key), key]])]);
  const index = headings.map((h) => keyFor.get(h) ?? null);
  const missing = t.columns.filter(([key, , req]) => req && !index.includes(key)).map(([, h]) => h);
  if (missing.length) throw badRequest(`Missing column(s): ${missing.join(', ')}. Use the template headings.`);
  if (grid.length - 1 > 5000) throw badRequest('Import at most 5,000 rows at a time');
  return grid.slice(1).map((cells, i) => Object.fromEntries([['_row', i + 2], ...index.map((k, c) => [k, cells[c] ?? '']).filter(([k]) => k)]));
}

// --- Field helpers ---------------------------------------------------------------------------------------
function isoDateOf(v, label, errors, { required = false } = {}) {
  const s = String(v ?? '').trim();
  if (!s) { if (required) errors.push(`${label} is required`); return null; }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  errors.push(`${label} "${s}" is not a date (use YYYY-MM-DD or DD/MM/YYYY)`);
  return null;
}
function moneyOf(v, label, errors, { required = false } = {}) {
  const s = String(v ?? '').replace(/[,\s]|GH[S₵¢]/gi, '');
  if (!s) { if (required) errors.push(`${label} is required`); return null; }
  try {
    const n = toMinor(s);
    if (n < 0) throw new Error();
    return n;
  } catch {
    errors.push(`${label} "${v}" is not a valid amount`);
    return null;
  }
}
const yes = (v) => /^(y|yes|true|1)$/i.test(String(v ?? '').trim());

async function findCustomer(ref, transaction) {
  const r = String(ref ?? '').trim();
  if (!r) return null;
  return Customer.findOne({ where: { [Op.or]: [{ externalRef: r }, { customerNo: r }] }, transaction });
}

/** Post the balancing journal only once the books are open (before that, the opening balances capture it). */
async function migrationJournal(narration, lines, req, transaction) {
  if (!(await bookSettings(transaction)).booksOpenedDate) return null;
  return postJournal({ date: today(), sourceType: 'MIGRATION', narration, lines, userId: req.user.id, approvedBy: req.user.id }, transaction);
}

// --- Importers (each row inside the caller's transaction) -------------------------------------------------
async function importCustomers(req, rows, t, out) {
  const branches = new Map((await Branch.findAll({ transaction: t })).map((b) => [b.code.toUpperCase(), b]));
  const officers = new Map((await User.findAll({ where: { role: await portfolioRoleCodes() }, transaction: t })).map((u) => [u.email.toLowerCase(), u]));
  const seen = new Set();
  const seenIds = new Set();
  for (const r of rows) {
    const errors = [];
    const ref = r.externalRef?.trim();
    if (!ref) errors.push('Old customer ID is required');
    else if (seen.has(ref)) errors.push(`Old customer ID ${ref} appears twice in the file`);
    else if (await Customer.findOne({ where: { externalRef: ref }, transaction: t })) errors.push(`Old customer ID ${ref} has already been imported`);
    seen.add(ref);
    const branch = branches.get(String(r.branchCode ?? '').trim().toUpperCase());
    if (!branch) errors.push(`Unknown branch code "${r.branchCode ?? ''}"`);
    let officer = null;
    if (r.officerEmail?.trim()) {
      officer = officers.get(r.officerEmail.trim().toLowerCase());
      if (!officer) errors.push(`No loan officer with username ${r.officerEmail}`);
      else if (branch && officer.branchId !== branch.id) errors.push(`${officer.name} works in another branch`);
    }
    const dateOfBirth = isoDateOf(r.dateOfBirth, 'Date of birth', errors);
    const parsed = customerBody.safeParse({
      branchId: branch?.id ?? 1, officerId: officer?.id ?? null, firstName: r.firstName, lastName: r.lastName, otherNames: r.otherNames || null,
      gender: r.gender ? r.gender.trim().toUpperCase() : null, dateOfBirth, phone: r.phone, altPhone: r.altPhone || null, email: r.email || null,
      idType: r.idType ? r.idType.trim().toUpperCase().replace(/[\s'-]+/g, '_') : 'GHANA_CARD', idNumber: r.idNumber || null, address: r.address || null, city: r.city || null,
      occupation: r.occupation || null, businessName: r.businessName || null,
    });
    if (!parsed.success) for (const i of parsed.error.issues) errors.push(`${i.path.join('.') || 'value'}: ${i.message}`);
    // One person, one customer: an ID number already registered, or twice in the file, is refused.
    const idNo = parsed.success && parsed.data.idNumber ? parsed.data.idNumber.trim().toUpperCase() : null;
    if (idNo) {
      const key = `${parsed.data.idType}:${idNo}`;
      if (seenIds.has(key)) errors.push(`ID number ${idNo} appears twice in the file`);
      else {
        const other = await customerWithId(parsed.data.idType, idNo, null, t);
        if (other) errors.push(`ID number ${idNo} is already registered to ${other.firstName} ${other.lastName} (${other.customerNo})`);
      }
      seenIds.add(key);
      parsed.data.idNumber = idNo;
    }
    if (errors.length) { out.push({ row: r._row, ref, errors }); continue; }
    const customerNo = await nextNumber('customer', { prefix: 'CUS', width: 6, transaction: t });
    const c = await Customer.create({ ...parsed.data, customerNo, externalRef: ref, kycStatus: yes(r.kycVerified) ? 'VERIFIED' : 'PENDING', status: 'ACTIVE', createdBy: req.user.id, notes: 'Imported from the previous system' }, { transaction: t });
    out.push({ row: r._row, ref, ok: true, branchId: c.branchId, info: `${customerNo} ${c.firstName} ${c.lastName}` });
  }
}

async function importSavings(req, rows, t, out) {
  const seen = new Set();
  const perBranch = new Map();
  for (const r of rows) {
    const errors = [];
    const c = await findCustomer(r.customerRef, t);
    if (!c) errors.push(`No customer "${r.customerRef ?? ''}" — import the customers first`);
    else if (seen.has(c.id)) errors.push('This customer appears twice in the file');
    const balance = moneyOf(r.balance, 'Collateral balance', errors, { required: true });
    if (c && !errors.length) {
      const existing = await Account.findOne({ where: { customerId: c.id, type: 'SAVINGS', status: 'ACTIVE' }, transaction: t });
      if (existing && existing.balance !== 0) errors.push(`Already has a collateral balance of ${(existing.balance / 100).toFixed(2)} in this app`);
    }
    if (errors.length) { out.push({ row: r._row, ref: r.customerRef, errors }); continue; }
    seen.add(c.id);
    if (balance > 0) {
      const acc = (await Account.findOne({ where: { customerId: c.id, type: 'SAVINGS', status: 'ACTIVE' }, transaction: t })) ?? (await openAccount({ customer: c, type: 'SAVINGS', userId: req.user.id, openedDate: today() }, t));
      await post(acc, { type: 'BALANCE_BROUGHT_FORWARD', direction: 'CREDIT', amount: balance, txnDate: today(), userId: req.user.id, narration: 'Balance brought forward from the previous system' }, t);
      perBranch.set(c.branchId, (perBranch.get(c.branchId) ?? 0) + balance);
    }
    out.push({ row: r._row, ref: r.customerRef, ok: true, branchId: c.branchId, amount: balance, info: `${c.customerNo} ${c.firstName} ${c.lastName}` });
  }
  if (perBranch.size) {
    const ob = await systemAccount('OPENING_BALANCE', t);
    const sav = await systemAccount('SAVINGS', t);
    await migrationJournal('Collateral balances brought over from the previous system', [...perBranch].flatMap(([branchId, v]) => [{ account: ob, branchId, debit: v }, { account: sav, branchId, credit: v }]), req, t);
  }
}

async function importLoans(req, rows, t, out) {
  const calendar = await loadCalendar(t);
  const products = new Map((await CreditProduct.findAll({ include: [{ model: ProductCharge, as: 'charges', required: false, where: { active: true } }], transaction: t })).map((p) => [p.code.toUpperCase(), p]));
  const officers = new Map((await User.findAll({ where: { role: await portfolioRoleCodes() }, transaction: t })).map((u) => [u.email.toLowerCase(), u]));
  const seen = new Set();
  const asOf = today();
  const gl = new Map(); // branchId -> { principal, collateral }
  for (const r of rows) {
    const errors = [];
    const ref = r.externalRef?.trim();
    if (!ref) errors.push('Old loan number is required');
    else if (seen.has(ref)) errors.push(`Old loan number ${ref} appears twice in the file`);
    else if (await Loan.findOne({ where: { externalRef: ref }, transaction: t })) errors.push(`Old loan ${ref} has already been imported`);
    seen.add(ref);
    const c = await findCustomer(r.customerRef, t);
    if (!c) errors.push(`No customer "${r.customerRef ?? ''}" — import the customers first`);
    const product = products.get(String(r.productCode ?? '').trim().toUpperCase());
    if (!product) errors.push(`Unknown product code "${r.productCode ?? ''}"`);
    const principal = moneyOf(r.principal, 'Amount disbursed', errors, { required: true });
    const disbursementDate = isoDateOf(r.disbursementDate, 'Disbursement date', errors, { required: true });
    if (disbursementDate && disbursementDate > asOf) errors.push('The disbursement date is in the future');
    const frequency = String(r.frequency ?? '').trim().toUpperCase().replace(/[\s-]/g, '');
    if (!['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'].includes(frequency)) errors.push(`Frequency "${r.frequency ?? ''}" must be DAILY, WEEKLY, BIWEEKLY or MONTHLY`);
    const instalments = Number(r.instalments);
    if (!Number.isInteger(instalments) || instalments < 1 || instalments > 1000) errors.push('Number of instalments must be a whole number');
    const firstRepaymentDate = isoDateOf(r.firstRepaymentDate, 'First repayment date', errors);
    const ratePct = String(r.ratePct ?? '').trim();
    if (ratePct && !/^\d+(\.\d{1,6})?$/.test(ratePct)) errors.push(`Interest rate "${ratePct}" is not a number`);
    const repaid = moneyOf(r.amountRepaid, 'Amount repaid', errors);
    const owed = moneyOf(r.outstanding, 'Balance still owed', errors);
    if (repaid == null && owed == null) errors.push('Fill either the amount repaid so far or the balance still owed');
    const penalty = moneyOf(r.penaltyOutstanding, 'Penalties owed', errors) ?? 0;
    const collateral = moneyOf(r.collateralHeld, 'Cash collateral held', errors) ?? 0;
    let officer = null;
    if (r.officerEmail?.trim()) {
      officer = officers.get(r.officerEmail.trim().toLowerCase());
      if (!officer) errors.push(`No loan officer with username ${r.officerEmail}`);
    }
    if (c && c.status !== 'ACTIVE') errors.push('The customer is not active');
    if (errors.length) { out.push({ row: r._row, ref, errors }); continue; }

    const terms = snapshotProduct(product);
    terms.migration = { importedOn: asOf, amountPaid: 0 };
    const draft = { principal, ratePct: ratePct || String(product.ratePct), rateBasis: product.rateBasis, interestMethod: product.interestMethod, frequency, instalments, graceDays: product.graceDays, graceUnit: product.graceUnit, terms };
    let schedule;
    try {
      schedule = buildSchedule(engineTerms(draft, { disbursementDate, firstRepaymentDate }, calendar), calendar);
    } catch (e) {
      out.push({ row: r._row, ref, errors: [`The terms don't make a valid schedule: ${e.message}`] });
      continue;
    }
    const repayable = schedule.totals.repayable;
    const paid = repaid ?? repayable - owed;
    if (paid < 0) { out.push({ row: r._row, ref, errors: [`The balance owed (${(owed / 100).toFixed(2)}) is more than the loan's total repayable at these terms (${(repayable / 100).toFixed(2)}) — check the rate, frequency and number of instalments`] }); continue; }
    if (paid >= repayable) { out.push({ row: r._row, ref, errors: ['This loan is fully repaid at these terms — leave it out of the import'] }); continue; }
    terms.migration.amountPaid = paid;

    let rows2 = schedule.rows.map((x) => ({ instalmentNo: x.instalmentNo, dueDate: x.dueDate, principalDue: x.principalDue, interestDue: x.interestDue, chargesDue: x.chargesDue, penaltyDue: 0, principalPaid: 0, interestPaid: 0, chargesPaid: 0, penaltyPaid: 0, penaltyLastDate: null }));
    if (paid > 0) rows2 = allocatePayment(paid, rows2, terms.allocationOrder).instalments;
    // Penalties owed go on the oldest unpaid instalment; no back-penalties for the time before the import.
    if (penalty > 0) {
      const target = rows2.find((x) => instalmentOutstanding(x) > 0);
      target.penaltyDue += penalty;
    }
    for (const x of rows2) if (x.dueDate <= asOf && instalmentOutstanding(x) > 0) x.penaltyLastDate = asOf;

    const loanNo = await nextNumber('loan', { prefix: 'LN', width: 7, transaction: t });
    const account = await openAccount({ customer: c, type: 'LOAN', userId: req.user.id, openedDate: disbursementDate }, t);
    const loan = await Loan.create(
      {
        ...draft, loanNo, externalRef: ref, migratedAt: new Date(), customerId: c.id, productId: product.id, branchId: c.branchId, officerId: officer?.id ?? c.officerId ?? null,
        accountId: account.id, applicationDate: disbursementDate, status: 'ACTIVE', disbursementDate, disbursementMethod: 'MIGRATED', netDisbursement: schedule.netDisbursement,
        graceEndDate: schedule.graceEndDate, firstRepaymentDate: schedule.firstDueDate, maturityDate: schedule.maturityDate,
        totalInterest: schedule.totals.interest, totalCharges: schedule.totals.instalmentCharges, upfrontCharges: schedule.totals.upfrontCharges, totalRepayable: repayable, createdBy: req.user.id,
      },
      { transaction: t },
    );
    const saved = await LoanSchedule.bulkCreate(rows2.map((x) => ({ ...x, loanId: loan.id, status: 'PENDING', paidDate: instalmentOutstanding(x) === 0 ? asOf : null })), { transaction: t, returning: true });
    const owing = rows2.reduce((a, x) => a + instalmentOutstanding(x), 0);
    await post(account, { loanId: loan.id, type: 'BALANCE_BROUGHT_FORWARD', direction: 'DEBIT', amount: owing, txnDate: asOf, userId: req.user.id, reference: ref, narration: `Balance brought forward from the previous system (old loan ${ref})` }, t);
    await refreshLoan(loan, asOf, t, await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']], transaction: t }));
    void saved;

    if (collateral > 0) {
      const sav = await Account.findOne({ where: { customerId: c.id, type: 'SAVINGS', status: 'ACTIVE' }, transaction: t });
      const free = sav ? sav.balance - (await collateralHeld(c.id, t)) : 0;
      if (free < collateral) {
        out.push({ row: r._row, ref, errors: [`Cash collateral ${(collateral / 100).toFixed(2)} is more than the customer's free collateral (${(Math.max(0, free) / 100).toFixed(2)}) — import the collateral balances first`] });
        continue;
      }
      await loan.update({ collateralAmount: collateral, collateralHeld: collateral, upfrontPaidDate: disbursementDate, upfrontMethod: 'MIGRATED' }, { transaction: t });
    }
    const g = gl.get(c.branchId) ?? gl.set(c.branchId, { principal: 0, collateral: 0 }).get(c.branchId);
    g.principal += loan.principalOutstanding;
    g.collateral += collateral;
    out.push({ row: r._row, ref, ok: true, branchId: c.branchId, amount: loan.principalOutstanding, owing, info: `${loanNo} · ${c.firstName} ${c.lastName} · owes ${(owing / 100).toFixed(2)}${loan.arrearsAmount ? ` · arrears ${(loan.arrearsAmount / 100).toFixed(2)} (${loan.daysPastDue} days)` : ''}` });
  }
  if (gl.size) {
    const [ob, port, sav, held] = await Promise.all(['OPENING_BALANCE', 'LOAN_PORTFOLIO', 'SAVINGS', 'COLLATERAL_HELD'].map((k) => systemAccount(k, t)));
    const lines = [...gl].flatMap(([branchId, v]) => [
      { account: port, branchId, debit: v.principal }, { account: ob, branchId, credit: v.principal },
      ...(v.collateral ? [{ account: sav, branchId, debit: v.collateral }, { account: held, branchId, credit: v.collateral }] : []),
    ]);
    await migrationJournal('Loans in progress brought over from the previous system', lines, req, t);
  }
}

/**
 * The old system's individual payments on loans already imported. They itemise the loan's "amount repaid before
 * the import" (never add to it), so nothing about the balance, the schedule or the ledger changes.
 */
async function importPayments(req, rows, t, out) {
  const loans = new Map();
  const seen = new Set();
  for (const r of rows) {
    const errors = [];
    const ref = String(r.loanRef ?? '').trim();
    let entry = loans.get(ref);
    if (!entry && ref) {
      const loan = await Loan.findOne({ where: { [Op.or]: [{ externalRef: ref }, { loanNo: ref }] }, include: [{ model: Customer, as: 'customer', attributes: ['firstName', 'lastName'] }], transaction: t });
      if (loan?.terms?.migration) {
        const itemised = (await PriorPayment.sum('amount', { where: { loanId: loan.id, reversed: false }, transaction: t })) || 0;
        entry = { loan, itemised };
        loans.set(ref, entry);
      } else if (loan) errors.push(`Loan ${ref} was not brought over from the old system`);
    }
    if (!ref) errors.push('Old loan number is required');
    else if (!entry && !errors.length) errors.push(`No imported loan "${ref}" — import the loans first`);
    const paymentDate = isoDateOf(r.paymentDate, 'Payment date', errors, { required: true });
    const amount = moneyOf(r.amount, 'Amount paid', errors, { required: true });
    if (amount === 0) errors.push('Amount paid must be more than zero');
    const reference = String(r.reference ?? '').trim().slice(0, 100) || null;
    const method = String(r.method ?? '').trim().toUpperCase().replace(/\s+/g, '_').slice(0, 20) || null;
    if (entry && paymentDate && amount) {
      const { loan } = entry;
      const m = loan.terms.migration;
      if (paymentDate < loan.disbursementDate) errors.push(`Payment date is before the loan was paid out (${loan.disbursementDate})`);
      if (paymentDate > m.importedOn) errors.push(`Payment date is after the loan was imported (${m.importedOn}); record later payments as repayments in this app`);
      const key = `${loan.id}|${paymentDate}|${amount}|${reference ?? ''}`;
      if (seen.has(key)) errors.push('The same payment appears twice in the file');
      else if (await PriorPayment.findOne({ where: { loanId: loan.id, paymentDate, amount, reference, reversed: false }, transaction: t })) errors.push('This payment has already been imported');
      if (!errors.length && entry.itemised + amount > (m.amountPaid ?? 0)) {
        errors.push(`Payments for ${ref} add up to more than the ${((m.amountPaid ?? 0) / 100).toFixed(2)} recorded as repaid when the loan was imported`);
      }
      seen.add(key);
    }
    if (errors.length) { out.push({ row: r._row, ref, errors }); continue; }
    entry.itemised += amount;
    await PriorPayment.create({ loanId: entry.loan.id, paymentDate, amount, reference, method, notes: String(r.notes ?? '').trim().slice(0, 500) || null, createdBy: req.user.id }, { transaction: t });
    const c = entry.loan.customer;
    out.push({ row: r._row, ref, ok: true, branchId: entry.loan.branchId, amount, info: `${entry.loan.loanNo} · ${c ? `${c.firstName} ${c.lastName}` : ''} · ${paymentDate} · ${(amount / 100).toFixed(2)}` });
  }
}

const IMPORTERS = { customers: importCustomers, savings: importSavings, loans: importLoans, payments: importPayments };

/**
 * Check (commit = false) or import (commit = true). Returns { rows, ok, errors, totals, committed }.
 * Nothing is saved unless commit is true and every row passed.
 */
export async function runImport(req, kind, rows, { commit }) {
  const t = await sequelize.transaction();
  const out = [];
  try {
    await IMPORTERS[kind](req, rows, t, out);
    const errors = out.filter((r) => r.errors).length;
    const branches = new Map((await Branch.findAll({ attributes: ['id', 'name'], transaction: t })).map((b) => [b.id, b.name]));
    const totals = {};
    for (const r of out.filter((x) => x.ok)) {
      const b = (totals[r.branchId] ??= { branch: branches.get(r.branchId), rows: 0, amount: 0, owing: 0 });
      b.rows += 1; b.amount += r.amount ?? 0; b.owing += r.owing ?? 0;
    }
    const result = { rows: out, ok: out.length - errors, errors, totals: Object.values(totals), committed: false };
    if (commit && !errors) {
      await audit(req, `import.${kind}`, 'Import', null, { rows: out.length }, t);
      await t.commit();
      result.committed = true;
    } else await t.rollback();
    return result;
  } catch (err) {
    await t.rollback().catch(() => {});
    throw err;
  }
}
