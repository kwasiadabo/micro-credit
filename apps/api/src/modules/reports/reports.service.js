import { Op } from 'sequelize';
import { ACCOUNTING_REPORTS } from '../accounting/reports.js';
import { FINANCE_REPORTS } from '../finance/reports.js';
import { INVESTMENT_REPORTS } from '../investments/reports.js';
import { SAVINGS_REPORTS } from './savings-reports.js';
import { EXPENSE_REPORTS } from '../expenses/expense-reports.js';
import { COMPLIANCE_REPORTS } from '../compliance/reports.js';
import { VENDOR_REPORTS } from '../vendor/reports.js';
import { addDays, can, FEATURES, displayDate, formatMoney, PAR_BUCKETS, sum, displayTime } from '@mc/shared';
import { badRequest, forbidden } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import { collectionSheet } from '../collections/collections.service.js';
import { arrearsList } from '../arrears/arrears.service.js';
import { getSettings } from '../calendar/calendar.service.js';
import { requirementFor } from '../loans/upfront.service.js';
import { LOAN_CUSTOMER_FIELDS, wordsWhere } from '../../lib/search.js';
import {
  Account, AccountTransaction, SavingsProduct, Branch, CompanyBankAccount, CreditProduct, Customer, DisbursementCheque, Group, GroupLoan, Guarantor, Loan, LoanSchedule, PriorPayment, Repayment,
  RepaymentAllocation, User,
} from '../../models/index.js';

/*
 * Every report returns { key, title, columns, rows, totals?, summary? } so the same data drives the
 * on-screen table, the PDF and the Excel export. Filters common to all reports:
 *   from, to (ISO dates), asOf, branchId, officerId, productId, bankAccountId, minDpd, maxDpd, days, loanId, groupBy
 */

const bankLabel = (b) => (b ? `${b.bankName} — ${b.accountNumber}` : '');
const customerName = (c) => (c ? [c.firstName, c.lastName].filter(Boolean).join(' ') : '');
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0);
/** The day an account entry was keyed in (Ghana time is UTC). */
const enteredDay = (t) => new Date(t.createdAt).toISOString().slice(0, 10);
const range = (from, to) => ({ ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) });
const totalsFor = (rows, columns, label = 'Total') => {
  const t = { [columns[0].key]: label };
  for (const c of columns) if (c.type === 'money' || c.sum) t[c.key] = sum(rows.map((r) => Number(r[c.key] ?? 0)));
  return t;
};

/**
 * `search`: also apply the report's search box (customer name, number, phone, loan number) — only where the
 * loan is the top of the query; a query that starts elsewhere adds `loanSearch(f, 'loan')` to its own where.
 */
function loanWhere(user, f, extra = {}, { search = false } = {}) {
  const where = { ...extra, ...scopeWhere(user) };
  if (f.branchId && !where.branchId) where.branchId = f.branchId;
  if (f.officerId && !where.officerId) where.officerId = f.officerId;
  if (f.productId) where.productId = f.productId;
  if (search) addWords(where, loanSearch(f));
  return where;
}

/** Search box condition on a loan and its customer; `under`: the loan's association when the query starts elsewhere. */
function loanSearch(f, under = null) {
  const fields = LOAN_CUSTOMER_FIELDS.map((c) => (under ? `$${under}.${c.split('$').join('')}$` : c));
  return wordsWhere(f.q, fields);
}
const addWords = (where, words) => {
  if (words) where[Op.and] = [...(where[Op.and] ?? []), words];
  return where;
};
const CUSTOMER_FIELDS = ['firstName', 'otherNames', 'lastName', 'customerNo', 'phone', 'idNumber', 'businessName'];

const loanInclude = [
  { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone'] },
  { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: User, as: 'officer', attributes: ['id', 'name'] },
];

const loanBase = (l) => ({
  loanId: l.id, // not a column: lets a screen open the loan
  loanNo: l.loanNo,
  customerNo: l.customer?.customerNo,
  customer: customerName(l.customer),
  phone: l.customer?.phone,
  branch: l.branch?.name,
  officer: l.officer?.name ?? '',
  product: l.product?.code,
});

const baseCols = [
  { key: 'loanNo', label: 'Loan no.', type: 'text', width: 1.3 },
  { key: 'customer', label: 'Customer', type: 'text' },
  { key: 'phone', label: 'Phone', type: 'text', width: 1.4 },
  { key: 'branch', label: 'Branch', type: 'text', width: 1.3 },
  { key: 'officer', label: 'Officer', type: 'text', width: 1.4 },
  { key: 'product', label: 'Product', type: 'text', width: 1 },
];

const groupLabel = (groupBy) => (groupBy === 'product' ? 'Product' : groupBy === 'officer' ? 'Loan officer' : 'Branch');

/** Group loans by branch / product / officer for PAR and portfolio summaries. */
function groupKey(l, groupBy) {
  if (groupBy === 'product') return l.product ? `${l.product.code} — ${l.product.name}` : '—';
  if (groupBy === 'officer') return l.officer?.name ?? 'Unassigned';
  return l.branch?.name ?? '—';
}

export const REPORTS = {
  customers: {
    title: 'Customer list',
    description: 'Every customer with contact details, ID, branch, loan officer, KYC and standing, collateral balance and what they owe on running loans.',
    filters: ['branchId', 'officerId', 'from', 'to', 'customerStatus', 'kycStatus', 'q'],
    async run(user, f) {
      const where = addWords({ ...scopeWhere(user) }, wordsWhere(f.q, CUSTOMER_FIELDS));
      if (f.branchId && !where.branchId) where.branchId = f.branchId;
      if (f.officerId && !where.officerId) where.officerId = f.officerId;
      if (f.customerStatus) where.status = f.customerStatus;
      if (f.kycStatus) where.kycStatus = f.kycStatus;
      if (f.from || f.to) where.createdAt = { ...(f.from && { [Op.gte]: new Date(`${f.from}T00:00:00Z`) }), ...(f.to && { [Op.lt]: new Date(`${addDays(f.to, 1)}T00:00:00Z`) }) };
      const customers = await Customer.findAll({
        where,
        include: [{ model: Branch, as: 'branch', attributes: ['name'] }, { model: User, as: 'officer', attributes: ['name'] }],
        order: [['customerNo', 'ASC']],
      });
      const ids = customers.map((c) => c.id);
      const savings = new Map();
      const loans = new Map();
      if (ids.length) {
        for (const r of await Account.findAll({ attributes: ['customerId', [Account.sequelize.fn('SUM', Account.sequelize.col('balance')), 'total']], where: { customerId: ids, type: ['SAVINGS', 'SUSU'] }, group: ['customerId'], raw: true })) savings.set(r.customerId, Number(r.total ?? 0));
        for (const r of await Loan.findAll({ attributes: ['customerId', [Loan.sequelize.fn('COUNT', Loan.sequelize.col('id')), 'n'], [Loan.sequelize.fn('SUM', Loan.sequelize.col('totalOutstanding')), 'owed']], where: { customerId: ids, status: 'ACTIVE' }, group: ['customerId'], raw: true })) loans.set(r.customerId, { n: Number(r.n), owed: Number(r.owed ?? 0) });
      }
      const columns = [
        { key: 'customerNo', label: 'Customer no.', type: 'text', width: 1.2 },
        { key: 'name', label: 'Name', type: 'text', width: 2 },
        { key: 'phone', label: 'Phone', type: 'text', width: 1.3 },
        { key: 'idNumber', label: 'ID number', type: 'text', width: 1.6 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.3 },
        { key: 'officer', label: 'Loan officer', type: 'text', width: 1.4 },
        { key: 'registered', label: 'Registered', type: 'date' },
        { key: 'kyc', label: 'KYC', type: 'text', width: 0.9 },
        { key: 'status', label: 'Status', type: 'text', width: 0.9 },
        { key: 'savings', label: 'Collateral', type: 'money' },
        { key: 'activeLoans', label: 'Loans', type: 'int', sum: true, width: 0.6 },
        { key: 'owed', label: 'Owed on loans', type: 'money' },
      ];
      const word = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : '');
      const rows = customers.map((c) => ({
        customerNo: c.customerNo,
        name: [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' '),
        phone: c.phone,
        idNumber: c.idNumber ?? '',
        branch: c.branch?.name ?? '',
        officer: c.officer?.name ?? 'Unassigned',
        registered: c.createdAt ? new Date(c.createdAt).toISOString().slice(0, 10) : null,
        kyc: word(c.kycStatus),
        status: word(c.status),
        savings: savings.get(c.id) ?? 0,
        activeLoans: loans.get(c.id)?.n ?? 0,
        owed: loans.get(c.id)?.owed ?? 0,
      }));
      return {
        columns,
        rows,
        totals: totalsFor(rows, columns),
        summary: [
          { label: 'Customers', value: rows.length, type: 'int' },
          { label: 'KYC verified', value: customers.filter((c) => c.kycStatus === 'VERIFIED').length, type: 'int' },
          { label: 'With a running loan', value: rows.filter((r) => r.activeLoans > 0).length, type: 'int' },
          { label: 'Collateral held', value: sum(rows.map((r) => r.savings)), type: 'money' },
        ],
      };
    },
  },

  'customer-balances': {
    title: 'Customer balances',
    category: 'Collateral',
    description: `Every customer's free collateral${FEATURES.susu ? ', cash collateral held and susu' : ' and cash collateral held'} as separate balances. Collateral is locked inside the collateral account, so it is shown apart from the free collateral the customer can take back.`,
    filters: ['branchId', 'officerId', 'customerStatus', 'q'],
    async run(user, f) {
      const where = addWords({ ...scopeWhere(user) }, wordsWhere(f.q, CUSTOMER_FIELDS));
      if (f.branchId && !where.branchId) where.branchId = f.branchId;
      if (f.officerId && !where.officerId) where.officerId = f.officerId;
      if (f.customerStatus) where.status = f.customerStatus;
      const customers = await Customer.findAll({
        where,
        include: [{ model: Branch, as: 'branch', attributes: ['name'] }, { model: User, as: 'officer', attributes: ['name'] }],
        order: [['customerNo', 'ASC']],
      });
      const ids = customers.map((c) => c.id);
      const savings = new Map();
      const susu = new Map();
      const collateral = new Map();
      if (ids.length) {
        const fn = Account.sequelize.fn;
        const col = Account.sequelize.col;
        for (const r of await Account.findAll({ attributes: ['customerId', 'type', [fn('SUM', col('balance')), 'total']], where: { customerId: ids, type: FEATURES.susu ? ['SAVINGS', 'SUSU'] : 'SAVINGS' }, group: ['customerId', 'type'], raw: true })) {
          (r.type === 'SUSU' ? susu : savings).set(r.customerId, Number(r.total ?? 0));
        }
        for (const r of await Loan.findAll({ attributes: ['customerId', [fn('SUM', col('collateralHeld')), 'total']], where: { customerId: ids, collateralHeld: { [Op.gt]: 0 } }, group: ['customerId'], raw: true })) {
          collateral.set(r.customerId, Number(r.total ?? 0));
        }
      }
      const columns = [
        { key: 'customerNo', label: 'Customer no.', type: 'text', width: 1.2 },
        { key: 'name', label: 'Name', type: 'text', width: 2 },
        { key: 'phone', label: 'Phone', type: 'text', width: 1.3 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.3 },
        { key: 'officer', label: 'Loan officer', type: 'text', width: 1.4 },
        { key: 'savings', label: 'Collateral (available)', type: 'money' },
        { key: 'collateral', label: 'Collateral held', type: 'money' },
        { key: 'susu', label: 'Susu', type: 'money' },
        { key: 'total', label: 'Total balance', type: 'money' },
      ].filter((c) => c.key !== 'susu' || FEATURES.susu);
      const rows = customers.map((c) => {
        // Collateral sits locked in the savings account: split it out so nothing is counted twice.
        const book = savings.get(c.id) ?? 0;
        const u = susu.get(c.id) ?? 0;
        const k = Math.min(collateral.get(c.id) ?? 0, book);
        const s = book - k;
        return {
          customerNo: c.customerNo,
          name: [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' '),
          phone: c.phone,
          branch: c.branch?.name ?? '',
          officer: c.officer?.name ?? 'Unassigned',
          savings: s,
          susu: u,
          collateral: k,
          total: sum([s, u, k]),
        };
      });
      return {
        columns,
        rows,
        totals: totalsFor(rows, columns),
        summary: [
          { label: 'Customers', value: rows.length, type: 'int' },
          { label: 'Collateral (available)', value: sum(rows.map((r) => r.savings)), type: 'money' },
          { label: 'Collateral held', value: sum(rows.map((r) => r.collateral)), type: 'money' },
          { label: 'Susu', value: sum(rows.map((r) => r.susu)), type: 'money' },
        ].filter((s) => s.label !== 'Susu' || FEATURES.susu),
      };
    },
  },

  'customer-loan-balances': {
    title: 'Customer loan balances',
    description: 'Every customer with a running loan and what they still owe, all their loans added together: principal, interest, charges and penalty, overdue amount and days late. Filter by branch or loan officer.',
    filters: ['branchId', 'officerId', 'productId', 'q'],
    async run(user, f) {
      const loans = await Loan.findAll({
        where: loanWhere(user, f, { status: 'ACTIVE' }, { search: true }),
        include: [
          { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'phone'] },
          { model: Branch, as: 'branch', attributes: ['name'] },
          { model: User, as: 'officer', attributes: ['name'] },
        ],
      });
      const byCustomer = new Map();
      for (const l of loans) {
        const c = l.customer;
        if (!c) continue;
        if (!byCustomer.has(c.id)) {
          byCustomer.set(c.id, {
            customerNo: c.customerNo,
            name: [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' '),
            phone: c.phone,
            branch: l.branch?.name ?? '',
            officer: l.officer?.name ?? 'Unassigned',
            loans: 0, principalOs: 0, interestOs: 0, chargesOs: 0, penaltyOs: 0, totalOs: 0, arrears: 0, dpd: 0,
          });
        }
        const r = byCustomer.get(c.id);
        r.loans += 1;
        r.principalOs = sum([r.principalOs, l.principalOutstanding]);
        r.interestOs = sum([r.interestOs, l.interestOutstanding]);
        r.chargesOs = sum([r.chargesOs, l.chargesOutstanding]);
        r.penaltyOs = sum([r.penaltyOs, l.penaltyOutstanding]);
        r.totalOs = sum([r.totalOs, l.totalOutstanding]);
        r.arrears = sum([r.arrears, l.arrearsAmount]);
        r.dpd = Math.max(r.dpd, l.daysPastDue ?? 0);
      }
      const rows = [...byCustomer.values()].sort((a, b) => String(a.customerNo).localeCompare(String(b.customerNo)));
      const columns = [
        { key: 'customerNo', label: 'Customer no.', type: 'text', width: 1.2 },
        { key: 'name', label: 'Name', type: 'text', width: 2 },
        { key: 'phone', label: 'Phone', type: 'text', width: 1.3 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.3 },
        { key: 'officer', label: 'Loan officer', type: 'text', width: 1.4 },
        { key: 'loans', label: 'Loans', type: 'int', sum: true, width: 0.6 },
        { key: 'principalOs', label: 'Principal o/s', type: 'money' },
        { key: 'interestOs', label: 'Interest o/s', type: 'money' },
        { key: 'chargesOs', label: 'Charges o/s', type: 'money' },
        { key: 'penaltyOs', label: 'Penalty o/s', type: 'money' },
        { key: 'totalOs', label: 'Total owed', type: 'money' },
        { key: 'arrears', label: 'Overdue', type: 'money' },
        { key: 'dpd', label: 'Days late', type: 'int', width: 0.6 },
      ];
      const totals = totalsFor(rows, columns);
      totals.dpd = null;
      return {
        columns,
        rows,
        totals,
        summary: [
          { label: 'Customers owing', value: rows.length, type: 'int' },
          { label: 'Running loans', value: loans.length, type: 'int' },
          { label: 'Total owed', value: totals.totalOs, type: 'money' },
          { label: 'Overdue', value: totals.arrears, type: 'money' },
        ],
      };
    },
  },

  'payment-schedule': {
    numbered: false, // instalment number already sequences the rows
    title: 'Payment schedule',
    description: 'Instalment-by-instalment schedule of one loan with amounts paid and balances.',
    filters: ['loanId'],
    async run(user, f) {
      if (!f.loanId) throw badRequest('Choose a loan');
      const loan = await Loan.findByPk(f.loanId, { include: loanInclude });
      if (!loan) throw badRequest('Loan not found');
      assertInScope(user, loan);
      const sched = await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']] });
      const columns = [
        { key: 'instalmentNo', label: '#', type: 'int', width: 0.5 },
        { key: 'dueDate', label: 'Due date', type: 'day' },
        { key: 'principalDue', label: 'Principal', type: 'money' },
        { key: 'interestDue', label: 'Interest', type: 'money' },
        { key: 'chargesDue', label: 'Charges', type: 'money' },
        { key: 'penaltyDue', label: 'Penalty', type: 'money' },
        { key: 'totalDue', label: 'Total due', type: 'money' },
        { key: 'paid', label: 'Paid', type: 'money' },
        { key: 'balance', label: 'Balance', type: 'money' },
        { key: 'paidDate', label: 'Paid on', type: 'date' },
      ];
      const rows = sched.map((r) => {
        const totalDue = r.principalDue + r.interestDue + r.chargesDue + r.penaltyDue;
        const paid = r.principalPaid + r.interestPaid + r.chargesPaid + r.penaltyPaid;
        return { instalmentNo: r.instalmentNo, dueDate: r.dueDate, principalDue: r.principalDue, interestDue: r.interestDue, chargesDue: r.chargesDue, penaltyDue: r.penaltyDue, totalDue, paid, balance: totalDue - paid, status: r.status, paidDate: r.paidDate };
      });
      return {
        title: `Payment schedule — ${loan.loanNo} (${customerName(loan.customer)})`,
        columns,
        rows,
        totals: totalsFor(rows, columns.slice(1), 'Total'),
        summary: [
          { label: 'Principal', value: loan.principal, type: 'money' },
          { label: 'Disbursed', value: loan.disbursementDate ? displayDate(loan.disbursementDate) : 'Not disbursed' },
          { label: 'Maturity', value: displayDate(loan.maturityDate) },
          { label: 'Outstanding', value: loan.totalOutstanding, type: 'money' },
          { label: 'Days past due', value: loan.daysPastDue, type: 'int' },
        ],
      };
    },
  },

  defaulters: {
    title: 'Defaulters list',
    description: 'Active loans in arrears beyond the product default threshold (or a chosen days-past-due range).',
    filters: ['branchId', 'officerId', 'productId', 'minDpd', 'maxDpd', 'q'],
    async run(user, f) {
      const extra = { status: 'ACTIVE' };
      if (f.minDpd != null || f.maxDpd != null) extra.daysPastDue = { [Op.gte]: f.minDpd ?? 1, ...(f.maxDpd != null && { [Op.lte]: f.maxDpd }) };
      else extra.isDefaulted = true;
      const loans = await Loan.findAll({
        where: loanWhere(user, f, extra, { search: true }),
        include: [...loanInclude, { model: Guarantor, as: 'guarantor', attributes: ['name', 'phone'] }],
        order: [['daysPastDue', 'DESC']],
      });
      const columns = [
        ...baseCols,
        { key: 'disbursed', label: 'Disbursed', type: 'date' },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'outstanding', label: 'Outstanding', type: 'money' },
        { key: 'arrears', label: 'Arrears', type: 'money' },
        { key: 'dpd', label: 'Days late', type: 'int', width: 0.6 },
        { key: 'lastPayment', label: 'Last paid', type: 'date' },
        { key: 'guarantor', label: 'Guarantor', type: 'text' },
      ];
      const rows = loans.map((l) => ({
        ...loanBase(l),
        disbursed: l.disbursementDate,
        principal: l.principal,
        outstanding: l.totalOutstanding,
        arrears: l.arrearsAmount,
        dpd: l.daysPastDue,
        lastPayment: l.lastRepaymentDate,
        guarantor: l.guarantor ? `${l.guarantor.name} ${l.guarantor.phone}` : '',
      }));
      return { columns, rows, totals: totalsFor(rows, columns), summary: [{ label: 'Defaulters', value: rows.length, type: 'int' }, { label: 'Total arrears', value: sum(rows.map((r) => r.arrears)), type: 'money' }] };
    },
  },

  par: {
    title: 'Portfolio at risk (PAR)',
    description: 'Outstanding principal by days-past-due bucket, grouped by branch, product or loan officer.',
    filters: ['branchId', 'officerId', 'productId', 'groupBy'],
    async run(user, f) {
      const loans = await Loan.findAll({ where: loanWhere(user, f, { status: 'ACTIVE' }), include: loanInclude });
      const groups = new Map();
      for (const l of loans) {
        const k = groupKey(l, f.groupBy);
        const g = groups.get(k) ?? { group: k, loans: 0, portfolio: 0, CURRENT: 0, PAR_1_30: 0, PAR_31_60: 0, PAR_61_90: 0, PAR_90_PLUS: 0 };
        g.loans += 1;
        g.portfolio += l.principalOutstanding;
        g[l.parBucket] += l.principalOutstanding;
        groups.set(k, g);
      }
      const rows = [...groups.values()].map((g) => ({
        ...g,
        par1: pct(g.portfolio - g.CURRENT, g.portfolio),
        par30: pct(g.PAR_31_60 + g.PAR_61_90 + g.PAR_90_PLUS, g.portfolio),
        par90: pct(g.PAR_90_PLUS, g.portfolio),
      }));
      const columns = [
        { key: 'group', label: f.groupBy === 'product' ? 'Product' : f.groupBy === 'officer' ? 'Loan officer' : 'Branch', type: 'text' },
        { key: 'loans', label: 'Loans', type: 'int', sum: true, width: 0.7 },
        { key: 'portfolio', label: 'Principal outstanding', type: 'money' },
        ...PAR_BUCKETS.map((b) => ({ key: b.key, label: b.label, type: 'money' })),
        { key: 'par1', label: 'PAR>0', type: 'pct', width: 0.8 },
        { key: 'par30', label: 'PAR>30', type: 'pct', width: 0.8 },
        { key: 'par90', label: 'PAR>90', type: 'pct', width: 0.8 },
      ];
      const totals = totalsFor(rows, columns);
      totals.par1 = pct(totals.portfolio - totals.CURRENT, totals.portfolio);
      totals.par30 = pct(totals.PAR_31_60 + totals.PAR_61_90 + totals.PAR_90_PLUS, totals.portfolio);
      totals.par90 = pct(totals.PAR_90_PLUS, totals.portfolio);
      return { columns, rows, totals, summary: [{ label: 'PAR>30', value: totals.par30, type: 'pct' }, { label: 'Portfolio', value: totals.portfolio, type: 'money' }] };
    },
  },

  arrears: {
    title: 'Arrears list',
    description: 'Every loan behind on payments: instalments missed, oldest unpaid due date, days past due, arrears split into principal, interest, charges and penalty, last payment and guarantor.',
    filters: ['branchId', 'officerId', 'productId', 'bucket', 'minDpd', 'maxDpd', 'q'],
    async run(user, f) {
      const list = await arrearsList(user, f);
      const columns = [
        { key: 'loanNo', label: 'Loan no.', type: 'text', width: 1.2 },
        { key: 'customer', label: 'Customer', type: 'text', width: 1.6 },
        { key: 'phone', label: 'Phone', type: 'text', width: 1.3 },
        { key: 'officer', label: 'Officer', type: 'text', width: 1.2 },
        { key: 'product', label: 'Product', type: 'text', width: 0.75 },
        { key: 'missed', label: 'Missed', type: 'int', width: 0.75 },
        { key: 'oldestDue', label: 'Oldest due', type: 'date' },
        { key: 'daysPastDue', label: 'Days late', type: 'int', width: 0.5 },
        { key: 'arrearsPrincipal', label: 'Principal', type: 'money' },
        { key: 'arrearsInterest', label: 'Interest', type: 'money' },
        { key: 'arrearsCharges', label: 'Charges', type: 'money' },
        { key: 'arrearsPenalty', label: 'Penalty', type: 'money' },
        { key: 'arrears', label: 'Total arrears', type: 'money' },
        { key: 'outstanding', label: 'Balance', type: 'money' },
        { key: 'lastPaidDate', label: 'Last paid', type: 'date' },
        { key: 'lastPaidAmount', label: 'Last amount', type: 'money' },
        { key: 'guarantor', label: 'Guarantor', type: 'text', width: 2.6 },
      ];
      const totals = totalsFor(list.rows, columns.filter((c) => c.key !== 'lastPaidAmount'));
      totals.missed = sum(list.rows.map((r) => r.missed));
      return {
        columns,
        rows: list.rows,
        totals,
        summary: [
          { label: 'Loans in arrears', value: list.totals.loans, type: 'int' },
          { label: 'Total arrears', value: list.totals.arrears, type: 'money' },
          ...list.buckets.filter((b) => b.loans).map((b) => ({ label: b.label, value: b.arrears, type: 'money' })),
        ],
      };
    },
  },

  disbursements: {
    title: 'Disbursements',
    description: 'Loans disbursed in a period with principal, fees and net cash paid out.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'bankAccountId', 'q'],
    async run(user, f) {
      const loans = await Loan.findAll({
        where: loanWhere(user, f, { disbursementDate: { [Op.ne]: null, ...range(f.from, f.to) }, ...(f.bankAccountId && { disbursementBankAccountId: f.bankAccountId }) }, { search: true }),
        include: [...loanInclude, { model: CompanyBankAccount, as: 'disbursementBankAccount' }],
        order: [['disbursementDate', 'ASC'], ['id', 'ASC']],
      });
      const columns = [
        { key: 'disbursed', label: 'Date', type: 'date' },
        ...baseCols.slice(0, 2),
        ...baseCols.slice(3),
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'fees', label: 'Upfront fees', type: 'money' },
        { key: 'net', label: 'Net paid', type: 'money' },
        { key: 'interest', label: 'Interest', type: 'money' },
        { key: 'terms', label: 'Terms', type: 'text', width: 1.3 },
        { key: 'method', label: 'Method', type: 'text', width: 1.1 },
        { key: 'source', label: 'Paid from', type: 'text', width: 1.8 },
        { key: 'ref', label: 'Cheque / ref.', type: 'text', width: 1.2 },
      ];
      const rows = loans.map((l) => ({
        source: bankLabel(l.disbursementBankAccount),
        ref: l.disbursementReference ?? '',
        disbursed: l.disbursementDate,
        ...loanBase(l),
        principal: l.principal,
        fees: l.upfrontCharges,
        net: l.netDisbursement,
        interest: l.totalInterest,
        terms: `${l.instalments} ${l.frequency.toLowerCase()}`,
        method: l.disbursementMethod,
      }));
      return { columns, rows, totals: totalsFor(rows, columns), summary: [{ label: 'Loans', value: rows.length, type: 'int' }] };
    },
  },

  'cash-collateral': {
    title: 'Cash collateral',
    description: 'Each customer\'s cash collateral by loan: amount paid, date, receipt, and what is held, applied or released.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'collateralState', 'q'],
    async run(user, f) {
      // Paid: the amount is on the loan. Applications not paid yet: worked out from the product and settings.
      const and = [{ [Op.or]: [{ collateralAmount: { [Op.gt]: 0 } }, { upfrontPaidDate: null, status: ['PENDING', 'APPROVED'] }] }];
      if (f.from || f.to) and.push({ upfrontPaidDate: range(f.from, f.to) });
      const words = wordsWhere(f.q, LOAN_CUSTOMER_FIELDS);
      if (words) and.push(words);
      const loans = await Loan.findAll({
        where: loanWhere(user, f, { status: { [Op.notIn]: ['REJECTED', 'CANCELLED'] }, [Op.and]: and }),
        include: loanInclude,
        order: [['upfrontPaidDate', 'ASC'], ['id', 'ASC']],
      });
      const applied = new Map(loans.length
        ? (await Repayment.findAll({ where: { loanId: loans.map((l) => l.id), method: 'COLLATERAL', reversed: false }, attributes: ['loanId', [Repayment.sequelize.fn('SUM', Repayment.sequelize.col('amount')), 'total']], group: ['loanId'], raw: true })).map((r) => [r.loanId, Number(r.total)])
        : []);
      const settings = await getSettings();
      const STATE = { AWAITING: 'Not paid yet', HELD: 'Held as collateral', APPLIED: 'Applied to the loan', RELEASED: 'Released' };
      let rows = loans.map((l) => {
        const paid = l.upfrontPaidDate ? l.collateralAmount : requirementFor(l, settings).collateral;
        const used = applied.get(l.id) ?? 0;
        const state = !l.upfrontPaidDate ? 'AWAITING' : l.collateralHeld > 0 ? 'HELD' : !l.collateralReleasedDate && used > 0 ? 'APPLIED' : 'RELEASED';
        return {
          _state: state,
          paidDate: l.upfrontPaidDate,
          ...loanBase(l),
          customerNo: l.customer?.customerNo,
          oldLoan: l.externalRef ?? '',
          loanStatus: l.status,
          principal: l.principal,
          collateral: paid,
          held: l.collateralHeld ?? 0,
          applied: used,
          released: state === 'RELEASED' ? Math.max(0, paid - used) : 0,
          method: !l.upfrontPaidDate ? '' : l.upfrontMethod === 'MIGRATED' ? 'Previous system' : (l.upfrontMethod ?? '').replace('_', ' ').toLowerCase(),
          receiptNo: l.upfrontReceiptNo ?? '',
          releasedDate: l.collateralReleasedDate,
          state: STATE[state],
        };
      }).filter((r) => r.collateral > 0);
      if (f.collateralState) rows = rows.filter((r) => r._state === f.collateralState);
      const columns = [
        { key: 'paidDate', label: 'Paid on', type: 'date' },
        { key: 'customer', label: 'Customer', type: 'text' },
        { key: 'loanNo', label: 'Loan no.', type: 'text', width: 1.1 },
        { key: 'collateral', label: 'Collateral paid', type: 'money' },
        { key: 'held', label: 'Held now', type: 'money' },
        { key: 'applied', label: 'Applied to loan', type: 'money' },
        { key: 'released', label: 'Released', type: 'money' },
        { key: 'state', label: 'State', type: 'text', width: 1.2 },
        { key: 'method', label: 'Method', type: 'text', width: 1 },
        { key: 'receiptNo', label: 'Receipt', type: 'text', width: 1.1 },
        { key: 'customerNo', label: 'Customer no.', type: 'text', width: 1.1 },
        { key: 'phone', label: 'Phone', type: 'text', width: 1.2 },
        { key: 'oldLoan', label: 'Old loan', type: 'text', width: 1.1 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.2 },
        { key: 'officer', label: 'Officer', type: 'text', width: 1.2 },
        { key: 'product', label: 'Product', type: 'text', width: 0.9 },
        { key: 'loanStatus', label: 'Loan', type: 'text', width: 0.9 },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'releasedDate', label: 'Released on', type: 'date' },
      ];
      const out = rows.map(({ _state, ...r }) => r);
      const totals = totalsFor(out, columns);
      delete totals.principal;
      return {
        columns,
        rows: out,
        totals,
        summary: [
          { label: 'Customers', value: new Set(out.map((r) => r.customerNo)).size, type: 'int' },
          { label: 'Loans', value: out.length, type: 'int' },
          { label: 'Collateral paid', value: sum(out.filter((r) => r.paidDate).map((r) => r.collateral)), type: 'money' },
          { label: 'Held now', value: sum(out.map((r) => r.held)), type: 'money' },
          { label: 'Not paid yet', value: sum(rows.filter((r) => r._state === 'AWAITING').map((r) => r.collateral)), type: 'money' },
        ],
      };
    },
  },

  cheques: {
    title: 'Cheques disbursed',
    description: 'Cheque register of loan disbursements: cheque number, date, payee, amount, bank account drawn on, and whether it has cleared or been cancelled.',
    filters: ['from', 'to', 'chequeStatus', 'bankAccountId', 'branchId', 'officerId', 'productId', 'q'],
    async run(user, f) {
      const where = {};
      if (f.chequeStatus) where.status = f.chequeStatus;
      if (f.from || f.to) where.chequeDate = range(f.from, f.to);
      if (f.bankAccountId) where.bankAccountId = f.bankAccountId;
      const cheques = await DisbursementCheque.findAll({
        where: addWords(where, loanSearch(f, 'loan')),
        include: [
          { model: Loan, as: 'loan', where: loanWhere(user, f), required: true, include: loanInclude },
          { model: CompanyBankAccount, as: 'bankAccount' },
          { model: User, as: 'issuer', attributes: ['name'] },
          { model: DisbursementCheque, as: 'replaces', attributes: ['chequeNumber'] },
        ],
        order: [['chequeDate', 'ASC'], ['bankAccountId', 'ASC'], ['chequeNumber', 'ASC']],
      });
      const columns = [
        { key: 'chequeDate', label: 'Cheque date', type: 'date' },
        { key: 'chequeNumber', label: 'Cheque no.', type: 'text', width: 1.1 },
        { key: 'bank', label: 'Drawn on', type: 'text', width: 2.2 },
        { key: 'payee', label: 'Payee', type: 'text', width: 2 },
        { key: 'amount', label: 'Cheque amount', type: 'money' },
        { key: 'status', label: 'Status', type: 'text', width: 1 },
        { key: 'statusDate', label: 'Cleared / cancelled', type: 'date' },
        { key: 'loanNo', label: 'Loan no.', type: 'text', width: 1.3 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.3 },
        { key: 'product', label: 'Product', type: 'text', width: 1 },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'issuedBy', label: 'Issued by', type: 'text', width: 1.4 },
        { key: 'note', label: 'Notes', type: 'text', width: 2 },
      ];
      const rows = cheques.map((c) => ({
        status: c.status[0] + c.status.slice(1).toLowerCase(),
        statusDate: c.clearedDate ?? c.cancelledDate,
        note: [c.cancelReason, c.replaces && `Replaces ${c.replaces.chequeNumber}`].filter(Boolean).join(' · '),
        chequeDate: c.chequeDate,
        chequeNumber: c.chequeNumber,
        bank: bankLabel(c.bankAccount),
        payee: c.payeeName,
        loanNo: c.loan.loanNo,
        branch: c.loan.branch?.name,
        product: c.loan.product?.code,
        principal: c.loan.principal,
        amount: c.amount,
        issuedBy: c.issuer?.name,
      }));
      // Cancelled cheques paid nothing, so they stay listed but are left out of the money totals.
      const live = rows.filter((r) => r.status !== 'Cancelled');
      const byAccount = new Map();
      for (const r of live) byAccount.set(r.bank, (byAccount.get(r.bank) ?? 0) + r.amount);
      const sumBy = (st) => sum(rows.filter((r) => r.status === st).map((r) => r.amount));
      return {
        columns,
        rows,
        totals: totalsFor(live, columns), // cancelled cheques excluded
        summary: [
          { label: 'Cheques', value: rows.length, type: 'int' },
          { label: 'Issued (uncleared)', value: sumBy('Issued'), type: 'money' },
          { label: 'Cleared', value: sumBy('Cleared'), type: 'money' },
          { label: 'Cancelled', value: sumBy('Cancelled'), type: 'money' },
          ...[...byAccount].map(([bank, value]) => ({ label: bank, value, type: 'money' })),
        ],
      };
    },
  },

  collections: {
    title: 'Collections (repayments received)',
    description: 'Repayments received in a period, split into principal, interest, charges and penalty.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'q'],
    async run(user, f) {
      const reps = await Repayment.findAll({
        where: addWords({ reversed: false, ...(f.from || f.to ? { paymentDate: range(f.from, f.to) } : {}) }, loanSearch(f, 'loan')),
        include: [
          { model: Loan, as: 'loan', where: loanWhere(user, f), required: true, include: loanInclude },
          { model: User, as: 'receiver', attributes: ['name'] },
        ],
        order: [['paymentDate', 'ASC'], ['id', 'ASC']],
      });
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'time', label: 'Time', type: 'text', width: 0.8 },
        { key: 'receiptNo', label: 'Receipt', type: 'text', width: 1.3 },
        { key: 'loanNo', label: 'Loan no.', type: 'text', width: 1.3 },
        { key: 'customer', label: 'Customer', type: 'text' },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.2 },
        { key: 'method', label: 'Method', type: 'text', width: 1.1 },
        { key: 'amount', label: 'Amount', type: 'money' },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'interest', label: 'Interest', type: 'money' },
        { key: 'charges', label: 'Charges', type: 'money' },
        { key: 'penalty', label: 'Penalty', type: 'money' },
        { key: 'receivedBy', label: 'Received by', type: 'text', width: 1.3 },
      ];
      const rows = reps.map((r) => ({
        date: r.paymentDate,
        // Time it was recorded; one entered on a later day shows that day too.
        time: r.createdAt ? (new Date(r.createdAt).toISOString().slice(0, 10) === r.paymentDate ? displayTime(r.createdAt) : `${displayTime(r.createdAt)} (${displayDate(r.createdAt)})`) : '',
        receiptNo: r.receiptNo,
        loanNo: r.loan.loanNo,
        customer: customerName(r.loan.customer),
        branch: r.loan.branch?.name,
        method: r.method,
        amount: r.amount,
        principal: r.principalPaid,
        interest: r.interestPaid,
        charges: r.chargesPaid,
        penalty: r.penaltyPaid,
        receivedBy: r.receiver?.name,
      }));
      return { columns, rows, totals: totalsFor(rows, columns) };
    },
  },

  'expected-vs-actual': {
    title: 'Expected vs actual collections',
    description: 'Instalments falling due in a period against what has been paid on them (repayment rate).',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'groupBy'],
    async run(user, f) {
      const from = f.from ?? addDays(today(), -30);
      const to = f.to ?? today();
      const insts = await LoanSchedule.findAll({
        where: { dueDate: range(from, to) },
        include: [{ model: Loan, as: 'loan', where: loanWhere(user, f, { status: { [Op.in]: ['ACTIVE', 'CLOSED', 'WRITTEN_OFF'] } }), required: true, include: loanInclude }],
      });
      const groups = new Map();
      for (const i of insts) {
        const k = groupKey(i.loan, f.groupBy);
        const g = groups.get(k) ?? { group: k, instalments: 0, expected: 0, collected: 0, shortfall: 0, fullyPaid: 0 };
        const due = i.principalDue + i.interestDue + i.chargesDue;
        const paid = Math.min(due, i.principalPaid + i.interestPaid + i.chargesPaid);
        g.instalments += 1;
        g.expected += due;
        g.collected += paid;
        g.shortfall += due - paid;
        if (paid >= due) g.fullyPaid += 1;
        groups.set(k, g);
      }
      const rows = [...groups.values()].map((g) => ({ ...g, rate: pct(g.collected, g.expected) }));
      const columns = [
        { key: 'group', label: f.groupBy === 'product' ? 'Product' : f.groupBy === 'officer' ? 'Loan officer' : 'Branch', type: 'text' },
        { key: 'instalments', label: 'Instalments due', type: 'int', sum: true },
        { key: 'fullyPaid', label: 'Fully paid', type: 'int', sum: true },
        { key: 'expected', label: 'Expected', type: 'money' },
        { key: 'collected', label: 'Collected', type: 'money' },
        { key: 'shortfall', label: 'Shortfall', type: 'money' },
        { key: 'rate', label: 'Repayment rate', type: 'pct' },
      ];
      const totals = totalsFor(rows, columns);
      totals.rate = pct(totals.collected, totals.expected);
      return { columns, rows, totals, filtersApplied: { from, to }, summary: [{ label: 'Period', value: `${displayDate(from)} to ${displayDate(to)}` }, { label: 'Repayment rate', value: totals.rate, type: 'pct' }] };
    },
  },

  portfolio: {
    title: 'Outstanding loan portfolio',
    description: 'All active loans with outstanding principal, interest, charges and penalty.',
    filters: ['branchId', 'officerId', 'productId', 'q'],
    async run(user, f) {
      const loans = await Loan.findAll({ where: loanWhere(user, f, { status: 'ACTIVE' }, { search: true }), include: loanInclude, order: [['disbursementDate', 'ASC']] });
      const columns = [
        ...baseCols.slice(0, 2),
        ...baseCols.slice(3),
        { key: 'disbursed', label: 'Disbursed', type: 'date' },
        { key: 'maturity', label: 'Maturity', type: 'date' },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'principalOs', label: 'Principal o/s', type: 'money' },
        { key: 'interestOs', label: 'Interest o/s', type: 'money' },
        { key: 'chargesOs', label: 'Charges o/s', type: 'money' },
        { key: 'penaltyOs', label: 'Penalty o/s', type: 'money' },
        { key: 'totalOs', label: 'Total o/s', type: 'money' },
        { key: 'dpd', label: 'Days late', type: 'int', width: 0.6 },
      ];
      const rows = loans.map((l) => ({
        ...loanBase(l),
        disbursed: l.disbursementDate,
        maturity: l.maturityDate,
        principal: l.principal,
        principalOs: l.principalOutstanding,
        interestOs: l.interestOutstanding,
        chargesOs: l.chargesOutstanding,
        penaltyOs: l.penaltyOutstanding,
        totalOs: l.totalOutstanding,
        dpd: l.daysPastDue,
      }));
      return { columns, rows, totals: totalsFor(rows, columns), summary: [{ label: 'Active loans', value: rows.length, type: 'int' }] };
    },
  },

  income: {
    title: 'Interest and fee income',
    description: 'Income collected in a period: interest, instalment charges and penalties from repayments, registration fees paid with applications (the software support fee is not income), plus upfront fees on disbursement.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'groupBy'],
    async run(user, f) {
      const reps = await Repayment.findAll({
        where: { reversed: false, ...(f.from || f.to ? { paymentDate: range(f.from, f.to) } : {}) },
        include: [{ model: Loan, as: 'loan', where: loanWhere(user, f), required: true, include: loanInclude }],
      });
      const disbursed = await Loan.findAll({ where: loanWhere(user, f, { disbursementDate: { [Op.ne]: null, ...range(f.from, f.to) } }), include: loanInclude });
      const groups = new Map();
      const g = (l) => {
        const k = groupKey(l, f.groupBy);
        if (!groups.has(k)) groups.set(k, { group: k, interest: 0, charges: 0, penalty: 0, fees: 0, processing: 0 });
        return groups.get(k);
      };
      for (const r of reps) {
        const row = g(r.loan);
        row.interest += r.interestPaid;
        row.charges += r.chargesPaid;
        row.penalty += r.penaltyPaid;
      }
      for (const l of disbursed) g(l).fees += l.upfrontCharges;
      // Registration fees are earned when paid (before approval), whatever happened to the application after.
      const feePaid = await Loan.findAll({ where: loanWhere(user, f, { upfrontPaidDate: { [Op.ne]: null, ...range(f.from, f.to) }, processingFee: { [Op.gt]: 0 } }), include: loanInclude });
      for (const l of feePaid) g(l).processing += l.processingFee;
      const rows = [...groups.values()].map((r) => ({ ...r, total: r.interest + r.charges + r.penalty + r.fees + r.processing }));
      const columns = [
        { key: 'group', label: f.groupBy === 'product' ? 'Product' : f.groupBy === 'officer' ? 'Loan officer' : 'Branch', type: 'text' },
        { key: 'interest', label: 'Interest', type: 'money' },
        { key: 'charges', label: 'Instalment charges', type: 'money' },
        { key: 'penalty', label: 'Penalties', type: 'money' },
        { key: 'processing', label: 'Registration fees', type: 'money' },
        { key: 'fees', label: 'Upfront fees', type: 'money' },
        { key: 'total', label: 'Total income', type: 'money' },
      ];
      return { columns, rows, totals: totalsFor(rows, columns) };
    },
  },

  'collection-sheet': {
    defaultGroupBy: null,
    title: 'Daily collection sheet',
    description: 'What each loan officer must collect on a day: instalments due that day plus arrears brought forward, with phone and location, and what has been collected so far.',
    filters: ['date', 'branchId', 'officerId', 'productId'],
    async run(user, f) {
      const sheet = await collectionSheet(user, f);
      const columns = [
        { key: 'officer', label: 'Officer', type: 'text', width: 1.4 },
        { key: 'customer', label: 'Customer', type: 'text', width: 1.8 },
        { key: 'phone', label: 'Phone', type: 'text', width: 1.5 },
        { key: 'location', label: 'Location', type: 'text', width: 2 },
        { key: 'loanNo', label: 'Loan no.', type: 'text', width: 1.2 },
        { key: 'product', label: 'Product', type: 'text', width: 0.9 },
        { key: 'dueToday', label: 'Due today', type: 'money' },
        { key: 'arrears', label: 'Arrears b/f', type: 'money' },
        { key: 'daysPastDue', label: 'Days late', type: 'int', width: 0.5 },
        { key: 'toCollect', label: 'To collect', type: 'money' },
        { key: 'collected', label: 'Collected', type: 'money' },
        { key: 'remaining', label: 'Outstanding', type: 'money' },
      ];
      return {
        title: `Daily collection sheet — ${displayDate(sheet.date)}`,
        columns,
        rows: sheet.rows,
        totals: totalsFor(sheet.rows, columns),
        filtersApplied: { date: sheet.date },
        summary: [
          { label: 'Customers', value: sheet.totals.customers, type: 'int' },
          { label: 'To collect', value: sheet.totals.toCollect, type: 'money' },
          { label: 'Collected', value: sheet.totals.collected, type: 'money' },
          { label: 'Still to collect', value: sheet.totals.remaining, type: 'money' },
          { label: 'Collection rate', value: sheet.totals.collectionRate, type: 'pct' },
        ],
      };
    },
  },

  'officer-portfolio': {
    defaultGroupBy: 'officer',
    title: 'Loan portfolio performance',
    description: 'Size and quality of each officer\'s loan book: active loans, outstanding, arrears, PAR and defaulters, plus loans disbursed and written off in the period.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'groupBy'],
    async run(user, f) {
      const groupBy = f.groupBy ?? 'officer';
      const inPeriod = (d) => d && (!f.from || d >= f.from) && (!f.to || d <= f.to);
      const loans = await Loan.findAll({ where: loanWhere(user, f, { status: { [Op.in]: ['ACTIVE', 'CLOSED', 'WRITTEN_OFF'] } }), include: loanInclude });
      const groups = new Map();
      const g = (l) => {
        const k = groupKey(l, groupBy);
        if (!groups.has(k)) groups.set(k, { group: k, customers: new Set(), active: 0, portfolio: 0, outstanding: 0, arrears: 0, par1Amt: 0, par30Amt: 0, defaulters: 0, disbursedCount: 0, disbursed: 0, writtenOff: 0, closed: 0 });
        return groups.get(k);
      };
      for (const l of loans) {
        const r = g(l);
        if (l.status === 'ACTIVE') {
          r.active += 1;
          r.customers.add(l.customerId);
          r.portfolio += l.principalOutstanding;
          r.outstanding += l.totalOutstanding;
          r.arrears += l.arrearsAmount;
          if (l.daysPastDue > 0) r.par1Amt += l.principalOutstanding;
          if (l.daysPastDue > 30) r.par30Amt += l.principalOutstanding;
          if (l.isDefaulted) r.defaulters += 1;
        }
        if (inPeriod(l.disbursementDate)) {
          r.disbursedCount += 1;
          r.disbursed += l.principal;
        }
        if (l.status === 'WRITTEN_OFF' && inPeriod(l.writtenOffDate)) r.writtenOff += l.writeOffAmount;
        if (l.status === 'CLOSED' && inPeriod(l.closedDate)) r.closed += 1;
      }
      const rows = [...groups.values()].map(({ customers, ...r }) => ({
        ...r,
        customers: customers.size,
        avgLoan: r.disbursedCount ? Math.round(r.disbursed / r.disbursedCount) : null,
        par1: pct(r.par1Amt, r.portfolio),
        par30: pct(r.par30Amt, r.portfolio),
      }));
      rows.sort((a, b) => b.portfolio - a.portfolio);
      const columns = [
        { key: 'group', label: groupLabel(groupBy), type: 'text', width: 1.6 },
        { key: 'customers', label: 'Borrowers', type: 'int', sum: true, width: 0.8 },
        { key: 'active', label: 'Active loans', type: 'int', sum: true, width: 0.8 },
        { key: 'portfolio', label: 'Principal o/s', type: 'money' },
        { key: 'outstanding', label: 'Total o/s', type: 'money' },
        { key: 'arrears', label: 'Arrears', type: 'money' },
        { key: 'par1', label: 'PAR>0', type: 'pct', width: 0.8 },
        { key: 'par30', label: 'PAR>30', type: 'pct', width: 0.8 },
        { key: 'defaulters', label: 'Defaulters', type: 'int', sum: true, width: 0.8 },
        { key: 'disbursedCount', label: 'Disbursed (no.)', type: 'int', sum: true, width: 0.8 },
        { key: 'disbursed', label: 'Disbursed', type: 'money' },
        { key: 'avgLoan', label: 'Avg loan', type: 'money' },
        { key: 'closed', label: 'Repaid in full', type: 'int', sum: true, width: 0.8 },
        { key: 'writtenOff', label: 'Written off', type: 'money' },
      ];
      const totals = totalsFor(rows, columns.filter((c) => c.key !== 'avgLoan'));
      totals.par1 = pct(sum(rows.map((r) => r.par1Amt)), totals.portfolio);
      totals.par30 = pct(sum(rows.map((r) => r.par30Amt)), totals.portfolio);
      totals.avgLoan = totals.disbursedCount ? Math.round(totals.disbursed / totals.disbursedCount) : null;
      return { columns, rows, totals, summary: [{ label: 'PAR>30', value: totals.par30, type: 'pct' }, { label: 'Principal outstanding', value: totals.portfolio, type: 'money' }] };
    },
  },

  'officer-collections': {
    defaultGroupBy: 'officer',
    title: 'Collection performance',
    description: 'How well each officer collected in a period: amount falling due vs collected on it, on-time rate, arrears recovered, prepayments and total cash collected.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'groupBy'],
    async run(user, f) {
      const groupBy = f.groupBy ?? 'officer';
      const to = f.to ?? today();
      const from = f.from ?? `${to.slice(0, 8)}01`; // default: month to date
      const scope = { model: Loan, as: 'loan', where: loanWhere(user, f), required: true, include: loanInclude };

      // What fell due in the period, and how much of it was paid by the end of the period / on time.
      const due = await LoanSchedule.findAll({ where: { dueDate: { [Op.between]: [from, to] } }, include: [scope] });
      const paidOn = new Map(); // scheduleId -> [{ date, amount }] for principal/interest/charges
      if (due.length) {
        const allocs = await RepaymentAllocation.findAll({
          where: { scheduleId: due.map((d) => d.id), component: { [Op.ne]: 'PENALTY' } },
          include: [{ model: Repayment, as: 'repayment', attributes: ['paymentDate'], where: { reversed: false, paymentDate: { [Op.lte]: to } }, required: true }],
        });
        for (const a of allocs) {
          if (!paidOn.has(a.scheduleId)) paidOn.set(a.scheduleId, []);
          paidOn.get(a.scheduleId).push({ date: a.repayment.paymentDate, amount: a.amount });
        }
      }
      // Cash received in the period, split by what it paid for.
      const reps = await Repayment.findAll({
        where: { reversed: false, paymentDate: { [Op.between]: [from, to] } },
        include: [scope, { model: RepaymentAllocation, as: 'allocations', include: [{ model: LoanSchedule, as: 'schedule', attributes: ['dueDate'] }] }],
      });

      const groups = new Map();
      const g = (l) => {
        const k = groupKey(l, groupBy);
        if (!groups.has(k)) groups.set(k, { group: k, instalments: 0, expected: 0, collectedOnDue: 0, onTime: 0, paidOnTimeCount: 0, arrearsRecovered: 0, prepaid: 0, penalties: 0, cash: 0, payments: 0 });
        return groups.get(k);
      };
      for (const d of due) {
        const r = g(d.loan);
        const amount = d.principalDue + d.interestDue + d.chargesDue;
        const paid = paidOn.get(d.id) ?? [];
        const total = Math.min(amount, sum(paid.map((p) => p.amount)));
        const early = Math.min(amount, sum(paid.filter((p) => p.date <= d.dueDate).map((p) => p.amount)));
        r.instalments += 1;
        r.expected += amount;
        r.collectedOnDue += total;
        r.onTime += early;
        if (amount > 0 && early >= amount) r.paidOnTimeCount += 1;
      }
      for (const p of reps) {
        const r = g(p.loan);
        r.cash += p.amount;
        r.payments += 1;
        for (const a of p.allocations) {
          if (a.component === 'PENALTY') r.penalties += a.amount;
          else if (a.schedule.dueDate < from) r.arrearsRecovered += a.amount;
          else if (a.schedule.dueDate > to) r.prepaid += a.amount;
        }
      }
      const rows = [...groups.values()].map((r) => ({
        ...r,
        shortfall: r.expected - r.collectedOnDue,
        rate: pct(r.collectedOnDue, r.expected),
        onTimeRate: pct(r.paidOnTimeCount, r.instalments),
      }));
      rows.sort((a, b) => b.rate - a.rate || b.cash - a.cash);
      const columns = [
        { key: 'group', label: groupLabel(groupBy), type: 'text', width: 1.6 },
        { key: 'instalments', label: 'Instalments due', type: 'int', sum: true, width: 0.8 },
        { key: 'expected', label: 'Amount due', type: 'money' },
        { key: 'collectedOnDue', label: 'Collected on due', type: 'money' },
        { key: 'shortfall', label: 'Shortfall', type: 'money' },
        { key: 'rate', label: 'Collection rate', type: 'pct', width: 0.9 },
        { key: 'onTimeRate', label: 'Paid on time', type: 'pct', width: 0.9 },
        { key: 'arrearsRecovered', label: 'Arrears recovered', type: 'money' },
        { key: 'prepaid', label: 'Prepayments', type: 'money' },
        { key: 'penalties', label: 'Penalties', type: 'money' },
        { key: 'cash', label: 'Total collected', type: 'money' },
        { key: 'payments', label: 'Payments', type: 'int', sum: true, width: 0.7 },
      ];
      const totals = totalsFor(rows, columns.filter((c) => !['onTime', 'paidOnTimeCount'].includes(c.key)));
      totals.rate = pct(totals.collectedOnDue, totals.expected);
      totals.onTimeRate = pct(sum(rows.map((r) => r.paidOnTimeCount)), totals.instalments);
      return {
        columns,
        rows,
        totals,
        filtersApplied: { from, to },
        summary: [
          { label: 'Period', value: `${displayDate(from)} to ${displayDate(to)}` },
          { label: 'Collection rate', value: totals.rate, type: 'pct' },
          { label: 'Paid on time', value: totals.onTimeRate, type: 'pct' },
          { label: 'Total collected', value: totals.cash, type: 'money' },
        ],
      };
    },
  },

  'upcoming-dues': {
    title: 'Upcoming dues',
    description: 'Instalments falling due in the next N days (default 7) — the collection call list.',
    filters: ['days', 'branchId', 'officerId', 'productId', 'q'],
    async run(user, f) {
      const from = today();
      const to = addDays(from, f.days ?? 7);
      const insts = await LoanSchedule.findAll({
        where: addWords({ dueDate: { [Op.between]: [from, to] }, status: { [Op.ne]: 'PAID' } }, loanSearch(f, 'loan')),
        include: [{ model: Loan, as: 'loan', where: loanWhere(user, f, { status: 'ACTIVE' }), required: true, include: loanInclude }],
        order: [['dueDate', 'ASC']],
      });
      const columns = [
        { key: 'dueDate', label: 'Due date', type: 'date' },
        ...baseCols,
        { key: 'instalmentNo', label: 'Inst.', type: 'int', width: 0.5 },
        { key: 'amountDue', label: 'Amount due', type: 'money' },
        { key: 'arrears', label: 'Existing arrears', type: 'money' },
      ];
      const rows = insts.map((i) => ({
        dueDate: i.dueDate,
        ...loanBase(i.loan),
        instalmentNo: i.instalmentNo,
        amountDue: i.principalDue + i.interestDue + i.chargesDue + i.penaltyDue - (i.principalPaid + i.interestPaid + i.chargesPaid + i.penaltyPaid),
        arrears: i.loan.arrearsAmount,
      }));
      return { columns, rows, totals: totalsFor(rows, columns.filter((c) => c.key !== 'arrears')), summary: [{ label: 'Window', value: `${displayDate(from)} to ${displayDate(to)}` }] };
    },
  },

  maturing: {
    title: 'Maturing loans',
    description: 'Active loans whose final instalment falls in a period.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'q'],
    async run(user, f) {
      const from = f.from ?? today();
      const to = f.to ?? addDays(from, 30);
      const loans = await Loan.findAll({ where: loanWhere(user, f, { status: 'ACTIVE', maturityDate: range(from, to) }, { search: true }), include: loanInclude, order: [['maturityDate', 'ASC']] });
      const columns = [
        { key: 'maturity', label: 'Maturity', type: 'date' },
        ...baseCols,
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'outstanding', label: 'Outstanding', type: 'money' },
        { key: 'arrears', label: 'Arrears', type: 'money' },
      ];
      const rows = loans.map((l) => ({ maturity: l.maturityDate, ...loanBase(l), principal: l.principal, outstanding: l.totalOutstanding, arrears: l.arrearsAmount }));
      return { columns, rows, totals: totalsFor(rows, columns) };
    },
  },

  'written-off': {
    title: 'Written-off loans',
    description: 'Loans written off in a period with the amount and reason.',
    filters: ['from', 'to', 'branchId', 'officerId', 'productId', 'q'],
    async run(user, f) {
      const loans = await Loan.findAll({ where: loanWhere(user, f, { status: 'WRITTEN_OFF', ...(f.from || f.to ? { writtenOffDate: range(f.from, f.to) } : {}) }, { search: true }), include: loanInclude, order: [['writtenOffDate', 'DESC']] });
      const columns = [
        { key: 'date', label: 'Written off', type: 'date' },
        ...baseCols.slice(0, 2),
        ...baseCols.slice(3),
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'amount', label: 'Amount written off', type: 'money' },
        { key: 'reason', label: 'Reason', type: 'text', width: 3 },
      ];
      const rows = loans.map((l) => ({ date: l.writtenOffDate, ...loanBase(l), principal: l.principal, amount: l.writeOffAmount, reason: l.writeOffReason }));
      return { columns, rows, totals: totalsFor(rows, columns) };
    },
  },

  'group-portfolio': {
    title: 'Group loans portfolio',
    description: 'Each group loan in progress: group, members borrowing, amount lent, outstanding, arrears, members behind on payments, worst days past due and PAR>30.',
    filters: ['branchId', 'officerId', 'productId'],
    async run(user, f) {
      const where = { status: 'ACTIVE', ...scopeWhere(user) };
      if (f.branchId && !where.branchId) where.branchId = f.branchId;
      if (f.officerId && !where.officerId) where.officerId = f.officerId;
      if (f.productId) where.productId = f.productId;
      const gls = await GroupLoan.findAll({
        where,
        include: [
          { model: Group, as: 'group', attributes: ['groupNo', 'name'] },
          { model: CreditProduct, as: 'product', attributes: ['code'] },
          { model: Branch, as: 'branch', attributes: ['name'] },
          { model: User, as: 'officer', attributes: ['name'] },
          { model: Loan, as: 'memberLoans', attributes: ['status', 'principal', 'principalOutstanding', 'totalOutstanding', 'arrearsAmount', 'daysPastDue', 'maturityDate'] },
        ],
        order: [['disbursementDate', 'ASC']],
      });
      const columns = [
        { key: 'group', label: 'Group', type: 'text', width: 1.8 },
        { key: 'groupLoanNo', label: 'Group loan', type: 'text', width: 1.2 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.2 },
        { key: 'officer', label: 'Officer', type: 'text', width: 1.3 },
        { key: 'product', label: 'Product', type: 'text', width: 0.9 },
        { key: 'members', label: 'Members', type: 'int', sum: true, width: 0.7 },
        { key: 'disbursed', label: 'Disbursed', type: 'date' },
        { key: 'maturity', label: 'Maturity', type: 'date' },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'outstanding', label: 'Outstanding', type: 'money' },
        { key: 'arrears', label: 'Arrears', type: 'money' },
        { key: 'inArrears', label: 'Members behind', type: 'int', sum: true, width: 0.8 },
        { key: 'dpd', label: 'Most days late', type: 'int', width: 0.7 },
        { key: 'par30', label: 'PAR>30', type: 'pct', width: 0.7 },
      ];
      const rows = gls.map((g) => {
        const ls = g.memberLoans.filter((l) => l.status !== 'REJECTED');
        const pOs = sum(ls.map((l) => l.principalOutstanding));
        return {
          group: `${g.group.name} (${g.group.groupNo})`,
          groupLoanNo: g.groupLoanNo,
          branch: g.branch?.name,
          officer: g.officer?.name ?? '',
          product: g.product?.code,
          members: ls.length,
          disbursed: g.disbursementDate,
          maturity: ls.map((l) => l.maturityDate).filter(Boolean).sort().at(-1) ?? null,
          principal: sum(ls.map((l) => l.principal)),
          outstanding: sum(ls.map((l) => l.totalOutstanding)),
          arrears: sum(ls.map((l) => l.arrearsAmount)),
          inArrears: ls.filter((l) => l.arrearsAmount > 0).length,
          dpd: Math.max(0, ...ls.map((l) => l.daysPastDue)),
          par30: pct(sum(ls.filter((l) => l.daysPastDue > 30).map((l) => l.principalOutstanding)), pOs),
        };
      });
      const totals = totalsFor(rows, columns);
      totals.par30 = pct(sum(gls.flatMap((g) => g.memberLoans.filter((l) => l.daysPastDue > 30).map((l) => l.principalOutstanding))), sum(gls.flatMap((g) => g.memberLoans.map((l) => l.principalOutstanding))));
      return { columns, rows, totals, summary: [{ label: 'Active group loans', value: rows.length, type: 'int' }, { label: 'Groups with members behind', value: rows.filter((r) => r.inArrears > 0).length, type: 'int' }] };
    },
  },

  'customer-statement': {
    title: 'Customer account statement',
    description: 'All of one customer\'s accounts — collateral and each loan — for a period: opening balance, every entry and the closing balance.',
    filters: ['customerId', 'from', 'to'],
    numbered: false,
    async run(user, f) {
      if (!f.customerId) throw badRequest('Choose a customer');
      const customer = await Customer.findByPk(f.customerId, { include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }] });
      if (!customer) throw badRequest('Customer not found');
      assertInScope(user, customer);
      const accounts = await Account.findAll({ where: { customerId: customer.id }, include: [{ model: SavingsProduct, as: 'savingsProduct', attributes: ['id', 'name'], required: false }], order: [['type', 'DESC'], ['id', 'ASC']] });
      const loans = new Map((await Loan.findAll({ where: { customerId: customer.id, accountId: { [Op.ne]: null } }, attributes: ['id', 'loanNo', 'accountId', 'status', 'principal'] })).map((l) => [l.accountId, l]));
      const columns = [
        { key: 'date', label: 'Entered', type: 'date' },
        { key: 'valueDate', label: 'Value date', type: 'date' },
        { key: 'type', label: 'Account / type', type: 'text', width: 2.4 },
        { key: 'narration', label: 'Details', type: 'text', width: 2.6 },
        { key: 'reference', label: 'Reference', type: 'text', width: 1.2 },
        { key: 'debit', label: 'Debit', type: 'money' },
        { key: 'credit', label: 'Credit', type: 'money' },
        { key: 'balance', label: 'Balance', type: 'money' },
      ];
      const kind = (a) => {
        const loan = loans.get(a.id);
        if (a.type === 'LOAN') return loan ? `Loan ${loan.loanNo}` : 'Loan account';
        return a.savingsProduct?.name ?? (a.type === 'SAVINGS' ? 'Collateral' : a.type.charAt(0) + a.type.slice(1).toLowerCase());
      };
      const humanType = (t) => t.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
      const rows = [];
      const summary = [];
      for (const a of accounts) {
        // In the order and by the date each entry was keyed into SikaDesk; the value date (the day the money moved, earlier
        // for a backdated entry) has its own column.
        const txns = await AccountTransaction.findAll({ where: { accountId: a.id }, order: [['id', 'ASC']] });
        const before = f.from ? txns.filter((t) => enteredDay(t) < f.from) : [];
        const lines = txns.filter((t) => (!f.from || enteredDay(t) >= f.from) && (!f.to || enteredDay(t) <= f.to));
        if (!lines.length && !before.length && a.status !== 'ACTIVE') continue;
        const opening = before.length ? before.at(-1).balanceAfter : 0;
        const closing = lines.length ? lines.at(-1).balanceAfter : opening;
        const label = `${kind(a)} · ${a.accountNo}`;
        rows.push({ _bold: true, date: f.from ?? '', type: label, narration: f.from ? 'Opening balance' : 'Account opened', balance: opening });
        for (const t of lines) rows.push({ date: enteredDay(t), valueDate: t.txnDate, type: humanType(t.type), narration: t.narration, reference: t.reference, debit: t.direction === 'DEBIT' ? t.amount : null, credit: t.direction === 'CREDIT' ? t.amount : null, balance: t.balanceAfter });
        const dr = sum(lines.filter((t) => t.direction === 'DEBIT').map((t) => t.amount));
        const cr = sum(lines.filter((t) => t.direction === 'CREDIT').map((t) => t.amount));
        rows.push({ _bold: true, date: f.to ?? today(), type: label, narration: 'Closing balance', debit: dr, credit: cr, balance: closing });
        summary.push({ label: a.type === 'LOAN' ? `${kind(a)} owed` : kind(a), value: closing, type: 'money' });
      }
      if (!rows.length) rows.push({ narration: 'No accounts or entries for this period' });
      const name = customerName(customer);
      const period = f.from || f.to ? `${f.from ? displayDate(f.from) : 'start'} to ${displayDate(f.to ?? today())}` : `to ${displayDate(today())}`;
      return {
        title: `Account statement — ${name} (${customer.customerNo})`,
        columns,
        rows,
        summary: [{ label: 'Phone', value: customer.phone ?? '', type: 'text' }, { label: 'Branch', value: customer.branch?.name ?? '', type: 'text' }, { label: 'Period', value: period, type: 'text' }, ...summary],
        filtersApplied: { customerId: null }, // the title names the customer
      };
    },
  },

  'customer-loan-payments': {
    title: 'Customer loans and payments',
    description: 'One customer\'s loans, each with the amount to repay, every payment received (and how it was split) with the balance left after it, and what is still owed.',
    filters: ['customerId'],
    numbered: false,
    async run(user, f) {
      if (!f.customerId) throw badRequest('Choose a customer');
      const customer = await Customer.findByPk(f.customerId, { include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }] });
      if (!customer) throw badRequest('Customer not found');
      assertInScope(user, customer);
      const loans = await Loan.findAll({
        where: { customerId: customer.id, status: ['ACTIVE', 'CLOSED', 'WRITTEN_OFF', 'RESTRUCTURED'] },
        include: [{ model: CreditProduct, as: 'product', attributes: ['code', 'name'] }],
        order: [['disbursementDate', 'ASC'], ['id', 'ASC']],
      });
      const loanIds = loans.map((l) => l.id);
      const payments = loanIds.length ? await Repayment.findAll({ where: { loanId: loanIds, reversed: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']] }) : [];
      const prior = loanIds.length ? await PriorPayment.findAll({ where: { loanId: loanIds, reversed: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']] }) : [];
      // The loan account's balance straight after each payment was posted.
      const balanceAfter = new Map();
      if (payments.length) {
        for (const t of await AccountTransaction.findAll({ where: { repaymentId: payments.map((p) => p.id) }, attributes: ['id', 'repaymentId', 'balanceAfter', 'accountId'], order: [['id', 'ASC']] })) {
          const loan = loans.find((l) => l.accountId === t.accountId);
          if (loan) balanceAfter.set(t.repaymentId, t.balanceAfter);
        }
      }
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'details', label: 'Details', type: 'text', width: 2.8 },
        { key: 'receipt', label: 'Receipt / ref.', type: 'text', width: 1.2 },
        { key: 'method', label: 'Method', type: 'text', width: 0.9 },
        { key: 'paid', label: 'Paid', type: 'money' },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'interest', label: 'Interest', type: 'money' },
        { key: 'other', label: 'Charges & penalty', type: 'money' },
        { key: 'balance', label: 'Balance', type: 'money' },
      ];
      const word = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replaceAll('_', ' ') : '');
      const rows = [];
      for (const l of loans) {
        const label = `Loan ${l.loanNo}${l.product ? ` · ${l.product.name}` : ''}`;
        rows.push({ _bold: true, date: l.disbursementDate, details: `${label} — ${formatMoney(l.principal)} lent, ${formatMoney(l.totalRepayable)} to repay (${word(l.status)})`, balance: l.totalRepayable });
        const lines = [
          ...prior.filter((p) => p.loanId === l.id).map((p) => ({ date: p.paymentDate, details: 'Payment in the previous system', receipt: p.reference ?? '', method: word(p.method), paid: p.amount, _id: 0 })),
          ...payments.filter((p) => p.loanId === l.id).map((p) => ({
            date: p.paymentDate,
            details: p.isRecovery ? 'Recovery after write-off' : 'Repayment',
            receipt: p.receiptNo,
            method: word(p.method),
            paid: p.amount,
            principal: p.principalPaid,
            interest: p.interestPaid,
            other: sum([p.chargesPaid, p.penaltyPaid]),
            balance: balanceAfter.get(p.id) ?? null,
            _id: p.id,
          })),
        ].sort((a, b) => String(a.date).localeCompare(String(b.date)) || a._id - b._id);
        for (const { _id, ...r } of lines) rows.push(r);
        const paid = sum(lines.map((r) => r.paid));
        const extra = l.status === 'ACTIVE' && l.arrearsAmount > 0 ? ` · ${formatMoney(l.arrearsAmount)} overdue, ${l.daysPastDue} days late` : '';
        rows.push({
          _bold: true,
          date: today(),
          details: `${label} — ${l.status === 'ACTIVE' ? 'balance now' : word(l.status)}${extra}`,
          paid,
          principal: sum(lines.map((r) => r.principal ?? 0)),
          interest: sum(lines.map((r) => r.interest ?? 0)),
          other: sum(lines.map((r) => r.other ?? 0)),
          balance: l.totalOutstanding,
        });
      }
      if (!rows.length) rows.push({ details: 'This customer has no loans that have been paid out' });
      const running = loans.filter((l) => l.status === 'ACTIVE');
      return {
        title: `Loans and payments — ${customerName(customer)} (${customer.customerNo})`,
        columns,
        rows,
        summary: [
          { label: 'Phone', value: customer.phone ?? '', type: 'text' },
          { label: 'Branch', value: customer.branch?.name ?? '', type: 'text' },
          { label: 'Loans', value: loans.length, type: 'int' },
          { label: 'Total lent', value: sum(loans.map((l) => l.principal)), type: 'money' },
          { label: 'Total paid', value: sum([...payments.map((p) => p.amount), ...prior.map((p) => p.amount)]), type: 'money' },
          { label: 'Still owed', value: sum(running.map((l) => l.totalOutstanding)), type: 'money' },
          { label: 'Overdue', value: sum(running.map((l) => l.arrearsAmount)), type: 'money' },
        ],
        filtersApplied: { customerId: null }, // the title names the customer
      };
    },
  },

  'loan-statement': {
    title: 'Loan account statement',
    description: 'Ledger of a loan account: disbursement, interest, charges, penalties, repayments and reversals.',
    filters: ['loanId'],
    async run(user, f) {
      if (!f.loanId) throw badRequest('Choose a loan');
      const loan = await Loan.findByPk(f.loanId, { include: loanInclude });
      if (!loan) throw badRequest('Loan not found');
      assertInScope(user, loan);
      const txns = loan.accountId ? await AccountTransaction.findAll({ where: { accountId: loan.accountId }, order: [['id', 'ASC']] }) : [];
      const columns = [
        { key: 'date', label: 'Entered', type: 'date' },
        { key: 'valueDate', label: 'Value date', type: 'date' },
        { key: 'type', label: 'Type', type: 'text', width: 1.3 },
        { key: 'narration', label: 'Details', type: 'text', width: 3 },
        { key: 'reference', label: 'Reference', type: 'text', width: 1.3 },
        { key: 'debit', label: 'Debit', type: 'money' },
        { key: 'credit', label: 'Credit', type: 'money' },
        { key: 'balance', label: 'Balance', type: 'money' },
      ];
      const rows = txns.map((t) => ({ date: enteredDay(t), valueDate: t.txnDate, type: t.type, narration: t.narration, reference: t.reference, debit: t.direction === 'DEBIT' ? t.amount : null, credit: t.direction === 'CREDIT' ? t.amount : null, balance: t.balanceAfter }));
      const totals = totalsFor(rows, columns);
      totals.balance = rows.length ? rows[rows.length - 1].balance : 0;
      return { title: `Loan statement — ${loan.loanNo} (${customerName(loan.customer)})`, columns, rows, totals };
    },
  },
};

Object.assign(REPORTS, SAVINGS_REPORTS, ACCOUNTING_REPORTS, FINANCE_REPORTS, EXPENSE_REPORTS, INVESTMENT_REPORTS, COMPLIANCE_REPORTS, VENDOR_REPORTS);

/** May this user run the report? `permission`: needs it; `permissions`: needs any one of them. */
const allowed = (user, r) => (!r.permission || can(user, r.permission)) && (!r.permissions || r.permissions.some((p) => can(user, p)));

/** Reports the user may run (accounting statements need `accounting.view`). */
export function listReports(user) {
  return Object.entries(REPORTS)
    .filter(([, r]) => !user || allowed(user, r))
    .map(([key, r]) => ({ key, title: r.title, description: r.description, filters: r.filters, defaultGroupBy: r.defaultGroupBy ?? 'branch', category: r.category ?? 'Lending' }));
}

export async function runReport(key, user, filters) {
  const def = REPORTS[key];
  if (!def) throw badRequest(`Unknown report: ${key}`);
  if (!allowed(user, def)) throw forbidden('You do not have access to this report');
  const result = await def.run(user, filters);
  if (def.numbered !== false) {
    // Sequential row number as the first column, on screen and in PDF/Excel exports.
    result.columns = [{ key: '_no', label: '#', type: 'int', width: 0.45 }, ...result.columns];
    result.rows = result.rows.map((r, i) => ({ _no: i + 1, ...r }));
  }
  return { key, title: result.title ?? def.title, ...result };
}
