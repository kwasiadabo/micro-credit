/**
 * KYC / AML and credit reporting:
 *   ID verification           a manager records the Ghana Card check (in person or with the NIA)
 *   Cash transaction report   cash in or out of GH¢50,000 or more in a day (single or combined), for the FIC
 *   Suspicious reports        raised by any staff member, seen only by compliance (no tipping off)
 *   Credit bureau checks      the result of a bureau search, with the customer's consent
 *   Bureau data file          the monthly loan data for the licensed credit bureaus
 *   Guarantor exposure        everything a guarantor stands behind, across customers
 */
import { Op } from 'sequelize';
import { BUREAU_LABELS, formatBureauDate, ghanaCardProblem, toIso } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import {
  sequelize, Account, AccountTransaction, Branch, CreditCheck, CreditProduct, Customer, CustomerDocument, FixedDeposit, Guarantor, Loan, Repayment, SuspiciousReport, User,
} from '../../models/index.js';
import { complianceSettings } from './settings.js';

const name = (c) => (c ? [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ') : '');
const custAttrs = ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'phone', 'branchId', 'officerId', 'idType', 'idNumber'];

// --- ID verification ---------------------------------------------------------------------------------
export async function verifyId(req, customerId, { method, result, reference, notes, nameOnId }) {
  const c = await Customer.findByPk(customerId);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  if (c.createdBy === req.user.id) throw forbidden('The ID must be verified by someone other than the person who registered the customer');
  if (!c.idNumber) throw badRequest('Record the customer\'s ID number first');
  if (c.idType === 'GHANA_CARD') {
    const problem = ghanaCardProblem(c.idNumber);
    if (problem) throw badRequest(problem);
  }
  const verification = { method, result, reference: reference ?? null, notes: notes ?? null, nameOnId: nameOnId ?? null, by: req.user.name, at: new Date().toISOString() };
  await c.update({ idVerification: verification, idVerifiedAt: result === 'MATCH' ? new Date() : null, idVerifiedBy: result === 'MATCH' ? req.user.id : null, ...(result === 'MISMATCH' && { kycStatus: 'REJECTED', riskRating: 'HIGH' }) });
  await audit(req, 'customer.id_verify', 'Customer', c.id, { method, result, reference });
  return c;
}

// --- Cash transaction report -------------------------------------------------------------------------
/** Every cash movement in the period, with the customer. */
async function cashMovements(from, to, branchWhere) {
  const out = [];
  const range = { [Op.between]: [from, to] };
  const reps = await Repayment.findAll({ where: { method: 'CASH', reversed: false, paymentDate: range }, include: [{ model: Loan, as: 'loan', attributes: ['id', 'loanNo', 'branchId', 'customerId'], where: branchWhere, include: [{ model: Customer, as: 'customer', attributes: custAttrs }] }] });
  for (const r of reps) out.push({ date: r.paymentDate, customer: r.loan.customer, branchId: r.loan.branchId, direction: 'IN', kind: 'Loan repayment', reference: `${r.receiptNo} (${r.loan.loanNo})`, amount: r.amount });
  const disb = await Loan.findAll({ where: { ...branchWhere, disbursementMethod: 'CASH', disbursementDate: range }, include: [{ model: Customer, as: 'customer', attributes: custAttrs }] });
  for (const l of disb) out.push({ date: l.disbursementDate, customer: l.customer, branchId: l.branchId, direction: 'OUT', kind: 'Loan paid out', reference: l.loanNo, amount: l.netDisbursement });
  const up = await Loan.findAll({ where: { ...branchWhere, upfrontMethod: 'CASH', upfrontPaidDate: range }, include: [{ model: Customer, as: 'customer', attributes: custAttrs }] });
  for (const l of up) out.push({ date: l.upfrontPaidDate, customer: l.customer, branchId: l.branchId, direction: 'IN', kind: 'Registration fee and collateral', reference: l.upfrontReceiptNo, amount: l.processingFee + (l.supportFee ?? 0) + l.collateralAmount - (l.collateralAdded ?? 0) - (l.collateralFromSavings ?? 0) - (l.collateralCarried ?? 0) });
  const sav = await AccountTransaction.findAll({ where: { type: ['DEPOSIT', 'WITHDRAWAL', 'SUSU_CONTRIBUTION'], txnDate: range }, include: [{ model: Account, as: 'account', attributes: ['id', 'accountNo', 'branchId', 'type'], where: branchWhere, include: [{ model: Customer, as: 'customer', attributes: custAttrs }] }] });
  for (const t of sav) out.push({ date: t.txnDate, customer: t.account.customer, branchId: t.account.branchId, direction: t.direction === 'CREDIT' ? 'IN' : 'OUT', kind: t.type === 'WITHDRAWAL' ? 'Collateral refund' : t.account.type === 'SUSU' ? 'Susu contribution' : 'Collateral payment', reference: t.account.accountNo, amount: t.amount });
  const fdIn = await FixedDeposit.findAll({ where: { ...branchWhere, fundedFrom: 'CASH', startDate: range }, include: [{ model: Customer, as: 'customer', attributes: custAttrs }] });
  for (const d of fdIn) out.push({ date: d.startDate, customer: d.customer, branchId: d.branchId, direction: 'IN', kind: 'Fixed deposit', reference: d.depositNo, amount: d.amount });
  const fdOut = await FixedDeposit.findAll({ where: { ...branchWhere, paidTo: 'CASH', closedDate: range }, include: [{ model: Customer, as: 'customer', attributes: custAttrs }] });
  for (const d of fdOut) out.push({ date: d.closedDate, customer: d.customer, branchId: d.branchId, direction: 'OUT', kind: 'Fixed deposit paid out', reference: d.depositNo, amount: d.amount + d.interestPaid });
  return out;
}

/**
 * Cash transaction report: each customer-day whose cash in, or cash out, reaches the threshold — either in
 * one transaction or several (splitting a large amount into smaller ones is itself a warning sign).
 */
export async function cashTransactionReport(req, { from, to, branchId }) {
  const { ctrThreshold } = await complianceSettings();
  const scope = scopeWhere(req.user, { officerField: null });
  const branchWhere = { ...(branchId && { branchId }), ...scope };
  const moves = await cashMovements(from, to, branchWhere);
  const groups = new Map();
  for (const m of moves) {
    const key = `${m.customer.id}|${m.date}|${m.direction}`;
    const g = groups.get(key) ?? { ...m, count: 0, amount: 0, largest: 0, kinds: new Set(), refs: [] };
    g.count += 1;
    g.amount += m.amount;
    g.largest = Math.max(g.largest, m.amount);
    g.kinds.add(m.kind);
    g.refs.push(m.reference);
    groups.set(key, g);
  }
  const branches = new Map((await Branch.findAll({ attributes: ['id', 'name'] })).map((b) => [b.id, b.name]));
  const rows = [...groups.values()]
    .filter((g) => g.amount >= ctrThreshold)
    .sort((a, b) => (a.date === b.date ? b.amount - a.amount : a.date < b.date ? -1 : 1))
    .map((g) => ({
      date: g.date,
      customer: name(g.customer),
      customerNo: g.customer.customerNo,
      idNumber: g.customer.idNumber,
      phone: g.customer.phone,
      branch: branches.get(g.branchId),
      direction: g.direction === 'IN' ? 'Cash in' : 'Cash out',
      what: [...g.kinds].join(', '),
      count: g.count,
      amount: g.amount,
      basis: g.largest >= ctrThreshold ? 'Single transaction' : `${g.count} transactions combined`,
      references: g.refs.join(', ').slice(0, 250),
      customerId: g.customer.id,
    }));
  return {
    key: 'cash-transaction-report',
    title: 'Cash transaction report',
    summary: [{ label: 'Threshold', value: ctrThreshold, type: 'money' }, { label: 'Reportable', value: rows.length, type: 'int' }],
    columns: [
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'customer', label: 'Customer', type: 'text' },
      { key: 'customerNo', label: 'Customer no.', type: 'text' },
      { key: 'idNumber', label: 'ID number', type: 'text' },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'direction', label: 'In / out', type: 'text' },
      { key: 'what', label: 'Transactions', type: 'text' },
      { key: 'basis', label: 'Basis', type: 'text' },
      { key: 'amount', label: 'Amount', type: 'money' },
    ],
    rows,
    totals: { customer: 'Total', amount: rows.reduce((a, r) => a + r.amount, 0) },
  };
}

// --- Suspicious transaction reports ------------------------------------------------------------------
export async function raiseSuspicion(req, { customerId, loanId, grounds, amount }) {
  const c = await Customer.findByPk(customerId);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  if (loanId) {
    const l = await Loan.findByPk(loanId);
    if (!l || l.customerId !== c.id) throw badRequest('The loan does not belong to this customer');
  }
  return sequelize.transaction(async (transaction) => {
    const reportNo = await nextNumber('str', { prefix: 'STR', width: 6, transaction });
    const r = await SuspiciousReport.create({ reportNo, customerId: c.id, loanId: loanId ?? null, branchId: c.branchId, grounds, amount: amount ?? null, createdBy: req.user.id }, { transaction });
    await audit(req, 'compliance.str_raise', 'SuspiciousReport', r.id, { reportNo, customerId: c.id }, transaction);
    // Only the report number goes back: the person who raised it is not shown its progress (tipping off).
    return { id: r.id, reportNo };
  });
}

export async function decideSuspicion(req, id, { status, decision, ficReference }) {
  const r = await SuspiciousReport.findByPk(id);
  if (!r) throw notFound('Report');
  if (r.status === 'CLOSED' || r.status === 'SUBMITTED') throw badRequest(`This report is already ${r.status.toLowerCase()}`);
  if (status === 'SUBMITTED' && !ficReference) throw badRequest('Enter the FIC reference of the submitted report');
  await r.update({ status, decision, ficReference: ficReference ?? null, submittedAt: status === 'SUBMITTED' ? new Date() : null, reviewedBy: req.user.id, reviewedAt: new Date() });
  await audit(req, 'compliance.str_decide', 'SuspiciousReport', r.id, { status, ficReference });
  return r;
}

// --- Credit bureau -----------------------------------------------------------------------------------
export async function recordCreditCheck(req, customerId, input) {
  const c = await Customer.findByPk(customerId);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  if (!input.consentGiven) throw badRequest('The customer\'s written consent is needed before a credit bureau search (Credit Reporting Act, 2007)');
  if (input.checkedDate > today()) throw badRequest('The check date cannot be in the future');
  if (input.loanId) {
    const l = await Loan.findByPk(input.loanId);
    if (!l || l.customerId !== c.id) throw badRequest('The loan does not belong to this customer');
  }
  if (input.documentId && !(await CustomerDocument.findOne({ where: { id: input.documentId, customerId: c.id } }))) throw badRequest('Attach a document of this customer');
  const check = await CreditCheck.create({ ...input, customerId: c.id, createdBy: req.user.id });
  await audit(req, 'customer.credit_check', 'Customer', c.id, { checkId: check.id, bureau: input.bureau, result: input.result });
  return check;
}

export async function creditChecks(req, customerId) {
  const c = await Customer.findByPk(customerId);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  return CreditCheck.findAll({ where: { customerId: c.id }, include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }, { model: Loan, as: 'loan', attributes: ['id', 'loanNo'] }], order: [['checkedDate', 'DESC'], ['id', 'DESC']] });
}

const CLASS = (dpd, status) => (status === 'WRITTEN_OFF' ? 'WRITTEN OFF' : status === 'CLOSED' ? 'CLOSED' : dpd <= 0 ? 'CURRENT' : dpd <= 30 ? 'OLEM' : dpd <= 90 ? 'SUBSTANDARD' : dpd <= 180 ? 'DOUBTFUL' : 'LOSS');

/**
 * Monthly loan data for the credit bureaus: every loan that was running at some point in the month.
 * The columns follow the data the Credit Reporting Regulations ask for; map them to each bureau's
 * template when submitting. Balances are those at the time the file is produced: produce it at month end.
 */
export async function bureauFile({ month, bureau }) {
  const start = `${month}-01`;
  const end = toIso(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)));
  const loans = await Loan.findAll({
    where: {
      status: ['ACTIVE', 'CLOSED', 'WRITTEN_OFF', 'RESTRUCTURED'],
      disbursementDate: { [Op.lte]: end },
      [Op.and]: [{ [Op.or]: [{ closedDate: null }, { closedDate: { [Op.gte]: start } }] }, { [Op.or]: [{ writtenOffDate: null }, { writtenOffDate: { [Op.gte]: start } }] }],
    },
    include: [
      { model: Customer, as: 'customer' },
      { model: CreditProduct, as: 'product', attributes: ['code', 'name'] },
      { model: Branch, as: 'branch', attributes: ['code', 'name'] },
      { model: Guarantor, as: 'guarantor', attributes: ['name', 'phone', 'idNumber'] },
    ],
    order: [['id', 'ASC']],
  });
  const lastPay = new Map(
    (await Repayment.findAll({ attributes: ['loanId', [sequelize.fn('MAX', sequelize.col('paymentDate')), 'date']], where: { loanId: loans.map((l) => l.id).length ? loans.map((l) => l.id) : [0], reversed: false, paymentDate: { [Op.lte]: end } }, group: ['loanId'], raw: true })).map((r) => [r.loanId, r.date]),
  );
  const rows = loans.map((l) => {
    const c = l.customer;
    return {
      reportingMonth: month,
      customerNo: c.customerNo,
      surname: c.lastName,
      firstName: c.firstName,
      otherNames: c.otherNames,
      gender: c.gender,
      dateOfBirth: c.dateOfBirth,
      idType: c.idType,
      idNumber: c.idNumber,
      phone: c.phone,
      address: [c.address, c.city].filter(Boolean).join(', '),
      occupation: c.occupation,
      loanNo: l.loanNo,
      product: l.product?.name,
      branch: l.branch?.code,
      disbursementDate: l.disbursementDate,
      amount: l.principal,
      maturityDate: l.maturityDate,
      frequency: l.frequency,
      instalments: l.instalments,
      instalmentAmount: Math.round(l.totalRepayable / l.instalments),
      outstanding: l.totalOutstanding,
      arrears: l.arrearsAmount,
      daysPastDue: l.daysPastDue,
      classification: CLASS(l.daysPastDue, l.status),
      status: l.status,
      lastPaymentDate: lastPay.get(l.id) ?? null,
      closedDate: l.closedDate ?? l.writtenOffDate ?? null,
      writtenOff: l.writeOffAmount || null,
      guarantor: l.guarantor ? `${l.guarantor.name} (${l.guarantor.idNumber ?? l.guarantor.phone})` : null,
    };
  });
  const missingId = rows.filter((r) => !r.idNumber).length;
  const report = {
    key: `credit-bureau-${month}`,
    title: `Credit bureau data submission — ${month}`,
    summary: [{ label: 'Loans', value: rows.length, type: 'int' }, { label: 'Without an ID number', value: missingId, type: 'int' }],
    columns: [
      ['reportingMonth', 'Reporting month', 'text'], ['customerNo', 'Customer number', 'text'], ['surname', 'Surname', 'text'], ['firstName', 'First name', 'text'], ['otherNames', 'Other names', 'text'],
      ['gender', 'Gender', 'text'], ['dateOfBirth', 'Date of birth', 'date'], ['idType', 'ID type', 'text'], ['idNumber', 'ID number', 'text'], ['phone', 'Phone', 'text'], ['address', 'Address', 'text'],
      ['occupation', 'Occupation', 'text'], ['loanNo', 'Account number', 'text'], ['product', 'Facility type', 'text'], ['branch', 'Branch', 'text'], ['disbursementDate', 'Disbursement date', 'date'],
      ['amount', 'Amount disbursed', 'money'], ['maturityDate', 'Maturity date', 'date'], ['frequency', 'Repayment frequency', 'text'], ['instalments', 'Number of instalments', 'int'],
      ['instalmentAmount', 'Instalment amount', 'money'], ['outstanding', 'Current balance', 'money'], ['arrears', 'Amount overdue', 'money'], ['daysPastDue', 'Days in arrears', 'int'],
      ['classification', 'Asset classification', 'text'], ['status', 'Account status', 'text'], ['lastPaymentDate', 'Last payment date', 'date'], ['closedDate', 'Closed / written off', 'date'],
      ['writtenOff', 'Amount written off', 'money'], ['guarantor', 'Guarantor', 'text'],
    ].map(([key, label, type]) => ({ key, label, type })),
    rows,
  };
  report.standardColumns = report.columns;
  return bureau ? inBureauLayout(report, bureau, (await complianceSettings()).bureauLayouts?.[bureau]) : report;
}

/**
 * The file in a bureau's own layout (Compliance → Credit bureau file → Columns for this bureau): only its columns,
 * in its order, under its headings, with its date and amount formats. No layout set: the standard columns.
 */
function inBureauLayout(report, bureau, layout) {
  const out = { ...report, key: `${report.key}-${bureau.toLowerCase()}`, title: `${report.title} (${BUREAU_LABELS[bureau] ?? bureau})`, layout: layout ?? null };
  if (!layout?.columns?.length) return out;
  const std = new Map(report.columns.map((c) => [c.key, c]));
  const cols = layout.columns.filter((c) => std.has(c.key));
  out.columns = cols.map((c) => {
    const type = std.get(c.key).type;
    return { key: c.key, label: c.header || std.get(c.key).label, type: type === 'date' ? 'text' : type === 'money' && layout.amounts === 'PESEWAS' ? 'int' : type };
  });
  out.rows = report.rows.map((r) => Object.fromEntries(cols.map((c) => [c.key, std.get(c.key).type === 'date' ? formatBureauDate(r[c.key], layout.dateFormat) : r[c.key]])));
  return out;
}

/** Plain CSV (amounts in cedis, dates YYYY-MM-DD), as bureaus usually accept for uploads. */
export function toCsv(report) {
  const esc = (v) => {
    if (v == null) return '';
    const s = String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const cell = (v, type) => (v == null ? '' : type === 'money' ? (Number(v) / 100).toFixed(2) : v);
  return [report.columns.map((c) => esc(c.label)).join(','), ...report.rows.map((r) => report.columns.map((c) => esc(cell(r[c.key], c.type))).join(','))].join('\r\n');
}

// --- Guarantor exposure ------------------------------------------------------------------------------
/**
 * Everything a person stands behind: loans they guarantee (matched by phone or ID) and their own borrowing.
 * The totals count the whole company, but loans and customers outside the user's branch or portfolio are only
 * counted (no names, numbers or links), so a branch user cannot learn about other branches' customers this way.
 */
export async function guarantorExposure(req, { phone, idNumber }) {
  if (!phone && !idNumber) throw badRequest('Give a phone number or an ID number');
  const or = [phone && { phone }, idNumber && { idNumber }].filter(Boolean);
  const reach = Object.entries(scopeWhere(req.user));
  const mine = (r) => reach.every(([k, v]) => r[k] === v);
  const guarantors = await Guarantor.findAll({ where: { [Op.or]: or }, attributes: ['id'] });
  const guaranteed = guarantors.length
    ? await Loan.findAll({ where: { guarantorId: guarantors.map((g) => g.id), status: ['PENDING', 'APPROVED', 'ACTIVE'] }, attributes: ['id', 'loanNo', 'status', 'principal', 'totalOutstanding', 'arrearsAmount', 'daysPastDue', 'branchId', 'officerId'], include: [{ model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName'] }], order: [['id', 'DESC']] })
    : [];
  const self = await Customer.findAll({ where: { [Op.or]: or }, attributes: ['id', 'customerNo', 'firstName', 'lastName', 'branchId', 'officerId'] });
  const own = self.length ? await Loan.findAll({ where: { customerId: self.map((s) => s.id), status: ['PENDING', 'APPROVED', 'ACTIVE'] }, attributes: ['id', 'loanNo', 'status', 'principal', 'totalOutstanding', 'arrearsAmount', 'daysPastDue', 'branchId', 'officerId'] }) : [];
  const amount = (l) => (l.status === 'ACTIVE' ? l.totalOutstanding : l.principal);
  const elsewhere = (list) => list.filter((x) => !mine(x));
  return {
    guaranteed: guaranteed.filter(mine).map((l) => ({ id: l.id, loanNo: l.loanNo, status: l.status, borrower: name(l.customer), customerNo: l.customer.customerNo, amount: amount(l), arrears: l.arrearsAmount, daysPastDue: l.daysPastDue })),
    guaranteedElsewhere: elsewhere(guaranteed).length, // outside the user's reach: counted only
    guaranteedTotal: guaranteed.reduce((t, l) => t + amount(l), 0),
    inArrears: guaranteed.filter((l) => l.arrearsAmount > 0).length,
    ownLoans: own.filter(mine).map((l) => ({ id: l.id, loanNo: l.loanNo, status: l.status, amount: amount(l), arrears: l.arrearsAmount })),
    ownLoansElsewhere: elsewhere(own).length,
    ownTotal: own.reduce((t, l) => t + amount(l), 0),
    isCustomer: self.filter(mine).map((s) => ({ id: s.id, customerNo: s.customerNo, name: name(s) })),
    customerElsewhere: elsewhere(self).length,
  };
}


