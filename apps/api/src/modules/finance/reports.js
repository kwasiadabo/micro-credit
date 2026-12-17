/**
 * Finance reports registered with the reports module (screen + PDF + Excel): fixed asset register,
 * payables aging, tax returns (withholding, VAT and levies, PAYE, SSNIT) and Bank of Ghana prudential returns.
 *
 * The prudential figures are computed from the ledger and the loan records in the layout of the main
 * returns (portfolio classification, capital adequacy, liquidity, large exposures). They support, but do
 * not replace, the official templates submitted to the Bank of Ghana. `bog-return` is the full return of a
 * micro-credit enterprise: its Excel download has the same sheets as the MCAG workbook.
 */
import { Op, fn, col } from 'sequelize';
import { classifyDpd, displayDate, loanClasses, percentOf, companyWide, BUSINESS_SECTORS, SECTOR_LABELS } from '@mc/shared';
import { badRequest } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { Account, Bill, Branch, Customer, Employee, FixedAsset, GlAccount, Loan, PayrollRun, Payslip, Supplier, SupplierPayment } from '../../models/index.js';
import { accountTotals, signedBalance } from '../accounting/gl.service.js';
import { financeSettings } from './settings.js';
import { classificationDays, provisionRates } from '../accounting/close.service.js';
import { bookSettings } from '../accounting/gl.service.js';
import { ANNEXURES, bogReturn } from './bog-return.service.js';
import { bogWorkbook } from './bog-return.workbook.js';

const scoped = (user, f) => ({ ...f, branchId: companyWide(user) ? f.branchId : user.branchId });
const sumBy = (rows, k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const name = (p) => [p.firstName, p.lastName].filter(Boolean).join(' ');
const range = (from, to) => ({ ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) });
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);


async function payrollRun(f) {
  if (!f.payrollRunId) throw badRequest('Choose a payroll month');
  const run = await PayrollRun.findByPk(f.payrollRunId);
  if (!run) throw badRequest('Payroll not found');
  const slips = await Payslip.findAll({ where: { runId: run.id }, include: [{ model: Employee, as: 'employee' }], order: [['id', 'ASC']] });
  return { run, slips };
}

/** Equity, assets and the key balances on a date, from the ledger. */
async function balanceSheetFigures(asOf, branchId) {
  const totals = await accountTotals({ to: asOf, branchId });
  const accounts = await GlAccount.findAll();
  const by = (pred) => accounts.filter(pred).reduce((a, x) => { const t = totals.get(x.id); return a + (t ? signedBalance(x.type, t.debit, t.credit) : 0); }, 0);
  const income = by((a) => a.type === 'INCOME');
  const expense = by((a) => a.type === 'EXPENSE');
  return {
    equity: by((a) => a.type === 'EQUITY') + income - expense,
    totalAssets: by((a) => a.type === 'ASSET'),
    cash: by((a) => a.isCash),
    loans: by((a) => a.systemKey === 'LOAN_PORTFOLIO'),
    allowance: -by((a) => a.systemKey === 'LOAN_LOSS_ALLOWANCE'),
    fixedAssets: by((a) => a.type === 'ASSET' && /^15/.test(a.code)),
    savings: by((a) => a.systemKey === 'SAVINGS'),
    collateral: by((a) => a.systemKey === 'COLLATERAL_HELD'),
    borrowings: by((a) => a.code === '2100'),
    liabilities: by((a) => a.type === 'LIABILITY'),
  };
}

export const FINANCE_REPORTS = {
  'fixed-asset-register': {
    title: 'Fixed asset register',
    description: 'Every asset with its cost, accumulated depreciation and book value; disposed assets with their proceeds.',
    filters: ['branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    async run(user, f0) {
      const f = scoped(user, f0);
      const assets = await FixedAsset.findAll({ where: f.branchId ? { branchId: f.branchId } : {}, include: [{ model: Branch, as: 'branch', attributes: ['name'] }], order: [['assetNo', 'ASC']] });
      const rows = assets.map((a) => ({ assetNo: a.assetNo, name: a.name, category: a.category, branch: a.branch?.name ?? 'Company', acquired: a.acquisitionDate, cost: a.cost, depreciation: a.accumulatedDepreciation, book: a.status === 'ACTIVE' ? a.cost - a.accumulatedDepreciation : 0, method: a.method === 'STRAIGHT_LINE' ? `Straight line, ${a.usefulLifeMonths} months` : `Reducing ${Number(a.ratePct)}% a year`, status: a.status === 'ACTIVE' ? 'In use' : `Disposed ${displayDate(a.disposalDate)}` }));
      const columns = [
        { key: 'assetNo', label: 'Asset', type: 'text', width: 0.9 },
        { key: 'name', label: 'Description', type: 'text', width: 2.2 },
        { key: 'category', label: 'Category', type: 'text', width: 1 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.2 },
        { key: 'acquired', label: 'Acquired', type: 'date' },
        { key: 'cost', label: 'Cost', type: 'money' },
        { key: 'depreciation', label: 'Accum. dep.', type: 'money' },
        { key: 'book', label: 'Book value', type: 'money' },
        { key: 'method', label: 'Method', type: 'text', width: 1.6 },
        { key: 'status', label: 'Status', type: 'text', width: 1.2 },
      ];
      return { columns, rows, totals: { assetNo: 'Total', cost: sumBy(rows, 'cost'), depreciation: sumBy(rows, 'depreciation'), book: sumBy(rows, 'book') } };
    },
  },

  'ap-aging': {
    title: 'Amounts owed to suppliers (aging)',
    description: 'Unpaid supplier bills by how long they are overdue.',
    filters: ['date', 'branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    async run(user, f0) {
      const f = scoped(user, f0);
      const asOf = f.date ?? today();
      const bills = await Bill.findAll({ where: { status: 'OPEN', billDate: { [Op.lte]: asOf }, ...(f.branchId && { branchId: f.branchId }) }, include: [{ model: Supplier, as: 'supplier', attributes: ['name'] }] });
      const by = new Map();
      for (const b of bills) {
        const due = b.total - b.paid;
        const late = days(b.dueDate, asOf);
        const k = late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'd90p';
        const r = by.get(b.supplierId) ?? by.set(b.supplierId, { supplier: b.supplier.name, bills: 0, current: 0, d30: 0, d60: 0, d90: 0, d90p: 0, total: 0 }).get(b.supplierId);
        r[k] += due; r.total += due; r.bills += 1;
      }
      const rows = [...by.values()].sort((a, b) => b.total - a.total);
      const columns = [
        { key: 'supplier', label: 'Supplier', type: 'text', width: 2.2 },
        { key: 'bills', label: 'Bills', type: 'int', sum: true },
        { key: 'current', label: 'Not yet due', type: 'money' },
        { key: 'd30', label: '1–30 days', type: 'money' },
        { key: 'd60', label: '31–60 days', type: 'money' },
        { key: 'd90', label: '61–90 days', type: 'money' },
        { key: 'd90p', label: 'Over 90', type: 'money' },
        { key: 'total', label: 'Total owed', type: 'money' },
      ];
      const totals = { supplier: 'Total', bills: sumBy(rows, 'bills') };
      for (const c of columns.filter((c) => c.type === 'money')) totals[c.key] = sumBy(rows, c.key);
      return { columns, rows, totals, filtersApplied: { date: asOf } };
    },
  },

  'wht-return': {
    title: 'Withholding tax return',
    description: 'Tax withheld from supplier payments in a period, by supplier, for the monthly GRA return.',
    filters: ['from', 'to'],
    permission: 'accounting.view',
    category: 'Tax & payroll',
    async run(_user, f) {
      const to = f.to ?? today();
      const from = f.from ?? `${to.slice(0, 7)}-01`;
      const pays = await SupplierPayment.findAll({ where: { date: range(from, to), withholding: { [Op.gt]: 0 } }, include: [{ model: Supplier, as: 'supplier' }], order: [['date', 'ASC']] });
      const rows = pays.map((p) => ({ date: p.date, paymentNo: p.paymentNo, supplier: p.supplier.name, tin: p.supplier.tin ?? '', category: p.supplier.whtCategory.replace('_', ' ').toLowerCase(), base: Math.round((p.withholding * 100) / Number(p.whtRate)), rate: Number(p.whtRate), withheld: p.withholding }));
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'paymentNo', label: 'Payment', type: 'text', width: 0.9 },
        { key: 'supplier', label: 'Supplier', type: 'text', width: 2 },
        { key: 'tin', label: 'TIN', type: 'text', width: 1.2 },
        { key: 'category', label: 'Nature', type: 'text', width: 1 },
        { key: 'base', label: 'Amount (excl. VAT)', type: 'money' },
        { key: 'rate', label: 'Rate %', type: 'pct' },
        { key: 'withheld', label: 'Tax withheld', type: 'money' },
      ];
      return { columns, rows, totals: { date: 'Total', base: sumBy(rows, 'base'), withheld: sumBy(rows, 'withheld') }, filtersApplied: { from, to } };
    },
  },

  'vat-levies': {
    title: 'VAT and levies on purchases',
    description: 'VAT, NHIL and GETFund charged on supplier bills in a period. Lending is VAT-exempt, so these are a cost unless the company is VAT-registered.',
    filters: ['from', 'to'],
    permission: 'accounting.view',
    category: 'Tax & payroll',
    async run(_user, f) {
      const to = f.to ?? today();
      const from = f.from ?? `${to.slice(0, 7)}-01`;
      const bills = await Bill.findAll({ where: { billDate: range(from, to), status: ['OPEN', 'PAID'], taxTotal: { [Op.gt]: 0 } }, include: [{ model: Supplier, as: 'supplier' }], order: [['billDate', 'ASC']] });
      const codes = [...new Set(bills.flatMap((b) => b.taxes.map((t) => t.code)))];
      const rows = bills.map((b) => ({ date: b.billDate, billNo: b.billNo, supplier: b.supplier.name, tin: b.supplier.tin ?? '', invoice: b.invoiceNo ?? '', subtotal: b.subtotal, ...Object.fromEntries(b.taxes.map((t) => [t.code, t.amount])), total: b.total }));
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'billNo', label: 'Bill', type: 'text', width: 0.9 },
        { key: 'supplier', label: 'Supplier', type: 'text', width: 1.8 },
        { key: 'tin', label: 'TIN', type: 'text', width: 1.1 },
        { key: 'invoice', label: 'Invoice', type: 'text', width: 1 },
        { key: 'subtotal', label: 'Value', type: 'money' },
        ...codes.map((c) => ({ key: c, label: bills.flatMap((b) => b.taxes).find((t) => t.code === c).name, type: 'money' })),
        { key: 'total', label: 'Total', type: 'money' },
      ];
      const totals = { date: 'Total' };
      for (const c of columns.filter((c) => c.type === 'money')) totals[c.key] = sumBy(rows, c.key);
      return { columns, rows, totals, filtersApplied: { from, to } };
    },
  },

  'paye-return': {
    title: 'PAYE schedule',
    description: 'Each employee\'s pay and income tax for a payroll month, for the monthly GRA PAYE return.',
    filters: ['payrollRunId'],
    permission: 'payroll.view',
    category: 'Tax & payroll',
    async run(_user, f) {
      const { run, slips } = await payrollRun(f);
      const rows = slips.map((s) => ({ staffNo: s.employee.staffNo, name: name(s.employee), tin: s.employee.ghanaCard ?? '', position: s.employee.position ?? '', basic: s.basic, allowances: s.gross - s.basic, gross: s.gross, ssnit: s.ssnitEmployee, taxable: s.taxable, paye: s.paye }));
      const columns = [
        { key: 'staffNo', label: 'Staff no.', type: 'text', width: 0.8 },
        { key: 'name', label: 'Name', type: 'text', width: 1.8 },
        { key: 'tin', label: 'Ghana Card / TIN', type: 'text', width: 1.4 },
        { key: 'position', label: 'Position', type: 'text', width: 1.2 },
        { key: 'basic', label: 'Basic', type: 'money' },
        { key: 'allowances', label: 'Allowances', type: 'money' },
        { key: 'gross', label: 'Gross', type: 'money' },
        { key: 'ssnit', label: 'SSNIT 5.5%', type: 'money' },
        { key: 'taxable', label: 'Chargeable', type: 'money' },
        { key: 'paye', label: 'PAYE', type: 'money' },
      ];
      const totals = { staffNo: 'Total' };
      for (const c of columns.filter((c) => c.type === 'money')) totals[c.key] = sumBy(rows, c.key);
      return { title: `PAYE schedule — ${run.period}`, columns, rows, totals };
    },
  },

  'ssnit-return': {
    title: 'SSNIT contribution schedule',
    description: 'Social security contributions for a payroll month: tier 1 to SSNIT and tier 2 to the trustee.',
    filters: ['payrollRunId'],
    permission: 'payroll.view',
    category: 'Tax & payroll',
    async run(_user, f) {
      const { run, slips } = await payrollRun(f);
      const rows = slips.filter((s) => s.ssnitEmployee || s.ssnitEmployer).map((s) => ({ ssnitNo: s.employee.ssnitNo ?? '', name: name(s.employee), card: s.employee.ghanaCard ?? '', basic: s.basic, employee: s.ssnitEmployee, employer: s.ssnitEmployer, total: s.ssnitEmployee + s.ssnitEmployer, tier1: s.tier1, tier2: s.tier2 }));
      const columns = [
        { key: 'ssnitNo', label: 'SSNIT no.', type: 'text', width: 1.2 },
        { key: 'name', label: 'Name', type: 'text', width: 1.8 },
        { key: 'card', label: 'Ghana Card', type: 'text', width: 1.4 },
        { key: 'basic', label: 'Basic salary', type: 'money' },
        { key: 'employee', label: 'Employee 5.5%', type: 'money' },
        { key: 'employer', label: 'Employer 13%', type: 'money' },
        { key: 'total', label: 'Total 18.5%', type: 'money' },
        { key: 'tier1', label: 'Tier 1 (SSNIT)', type: 'money' },
        { key: 'tier2', label: 'Tier 2', type: 'money' },
      ];
      const totals = { ssnitNo: 'Total' };
      for (const c of columns.filter((c) => c.type === 'money')) totals[c.key] = sumBy(rows, c.key);
      return { title: `SSNIT contributions — ${run.period}`, columns, rows, totals };
    },
  },

  'bog-return': {
    title: 'BoG: full return (Excel workbook)',
    description: 'The complete return of a micro-credit enterprise for a period. The Excel download has every sheet of the MCAG workbook, with its formulas, and opens in Google Sheets too.',
    filters: ['from', 'to', 'branchId'],
    permission: 'accounting.view',
    category: 'Bank of Ghana',
    numbered: false,
    async run(user, f) {
      const d = await bogReturn(user, f);
      const { income: i, sheet: b } = d;
      const head = (item) => ({ item, _bold: true });
      const from = (...keys) => keys.flatMap((k) => d.lines[k]?.accounts ?? []).map((x) => `${x.account.code} ${x.account.name}`).join(', ');
      const annexure = (k) => ANNEXURES[k].map((label, n) => ({ code: `${k}${n + 1}`, item: label, amount: d.annex[k][n], source: from(k === 'A' ? 'interest' : `${k}${n + 1}`) })).filter((r) => r.amount);
      const listed = (code, rows) => rows.map((r) => ({ code, item: r.name, amount: r.amount ?? r.balance }));
      const rows = [
        head('Income statement'),
        ...annexure('A'), ...annexure('B'), ...annexure('D'),
        { code: '1.6.0', item: 'Total operating revenue', amount: i.revenue, _bold: true },
        ...annexure('C'),
        { code: '1.12.0', item: 'Total financial expense', amount: i.financial, _bold: true },
        { code: '1.14.0', item: 'Provision for loan impairment', amount: i.provision, source: from('provision') },
        { code: '1.15.0', item: 'Value of loans recovered', amount: i.recovered, source: from('recovered') },
        ...annexure('F'),
        { code: '1.16.0', item: 'Personnel expense', amount: i.personnel, _bold: true },
        { code: '1.17.0', item: 'Depreciation and amortization', amount: i.depreciation, source: from('depreciation') },
        ...annexure('E'),
        { code: '1.18.0', item: 'Other administrative expense', amount: i.administrative, _bold: true },
        { code: '1.21.0', item: 'Non-operating revenue', amount: i.nonOperatingIncome, source: from('nonOperatingIncome') },
        { code: '1.22.0', item: 'Non-operating expense', amount: i.nonOperatingExpense, source: from('nonOperatingExpense') },
        { code: '1.24.0', item: 'Tax', amount: i.tax, source: from('tax') },
        { code: '1.25.0', item: 'Net income after tax', amount: i.profit, _bold: true },
        head('Balance sheet'),
        { code: '1.1.0', item: 'Cash on hand and due from bank', amount: b.cash, source: from('vault', 'petty', 'cashOther', 'mtn', 'telecel', 'electronicOther', 'bank') },
        ...listed('1.2.0', b.shortInvestments), ...listed('1.4.0', b.longInvestments),
        { code: '1.5.1', item: `Gross loan portfolio (${d.owed.length} loans)`, amount: d.gross, source: from('loans') },
        { code: '1.5.2', item: 'Impairment loss allowance', amount: -b.allowance, source: from('allowance') },
        ...listed('1.6.0', b.receivables),
        { code: '1.8.0', item: 'Net fixed assets', amount: b.assetCost - b.accumulatedDepreciation, source: from('fixedAssets', 'accumulatedDepreciation') },
        { item: 'Total assets', amount: b.totalAssets, _bold: true },
        { code: '2.1.0', item: 'Security deposit', amount: b.securityDeposit, source: from('securityDeposit') },
        { code: '2.2.0', item: 'Short term borrowing', amount: b.shortBorrowings, source: from('shortBorrowing', 'investorFunds') },
        { code: '2.3.0', item: 'Long term borrowing', amount: b.longBorrowings, source: from('longBorrowing', 'investorFunds') },
        { code: '2.4.0', item: 'Interest payable on funding liabilities', amount: b.interestPayable, source: from('interestPayable') },
        ...listed('2.5.0', b.payables),
        { code: '2.7.0', item: 'Total liabilities', amount: b.liabilities, _bold: true },
        { code: '2.8.0', item: 'Paid-up capital', amount: b.capital, source: from('capital') },
        { code: '2.8.1', item: 'Drawings', amount: b.drawings, source: from('drawings') },
        { code: '2.11.1', item: 'Income surplus', amount: b.surplus, source: from('surplus') },
        { code: '2.11.2', item: 'Current period profit or loss', amount: i.profit },
        { code: '2.12.0', item: 'Other reserves', amount: b.reserves, source: from('reserves') },
        { code: '2.14.0', item: 'Total liabilities and equity', amount: b.liabilities + b.equity, _bold: true },
      ];
      const p = d.profile;
      const missing = [['location', 'office location'], ['town', 'town'], ['region', 'region'], ['digitalAddress', 'digital address'], ['membershipNo', 'membership number'], ['phone', 'contact number'], ['email', 'email'], ['proprietor', 'proprietor']].filter(([k]) => !p[k]).map(([, label]) => label);
      if (d.seesStaff && !d.staff.some((s) => s.management)) missing.push('key management staff');
      if (!p.committee.length) missing.push('advisory committee');
      const gap = d.ledgerLoans - d.gross;
      const columns = [
        { key: 'code', label: 'Item', type: 'text', width: 0.7 },
        { key: 'item', label: 'Description', type: 'text', width: 3 },
        { key: 'amount', label: 'Amount', type: 'money' },
        { key: 'source', label: 'From the ledger accounts', type: 'text', width: 3 },
      ];
      return {
        title: ['Bank of Ghana return', d.branch, `${displayDate(d.from)} to ${displayDate(d.to)}`].filter(Boolean).join(' — '),
        columns,
        rows,
        filtersApplied: { from: d.from, to: d.to },
        summary: [
          { label: 'Balanced', value: b.totalAssets === b.liabilities + b.equity ? 'Yes' : 'NO', type: 'text' },
          ...(gap ? [{ label: 'Loan portfolio in the ledger less the loans listed', value: gap, type: 'money' }] : []),
          ...(d.booksOpenedDate ? [] : [{ label: 'Books', value: 'Not open yet, so only the loans are filled in', type: 'text' }]),
          { label: 'Loans paid out', value: d.disbursed.length, type: 'int' },
          ...(missing.length ? [{ label: 'Not set (BoG return profiles, Company)', value: missing.join(', '), type: 'text' }] : []),
          ...(d.seesStaff ? [] : [{ label: 'Staff list', value: 'Left blank: needs payroll access', type: 'text' }]),
        ],
        filename: `bog-return-${d.from}-to-${d.to}`,
        workbook: () => bogWorkbook(d), // used by the Excel download instead of the plain table
      };
    },
  },

  'bog-loan-classification': {
    title: 'BoG: loan classification and provisioning',
    description: 'The portfolio in the Bank of Ghana classes (current, OLEM, substandard, doubtful, loss) with the provision required and held.',
    filters: ['branchId'],
    permission: 'accounting.view',
    category: 'Bank of Ghana',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const settings = await bookSettings();
      const rates = provisionRates(settings);
      const starts = classificationDays(settings);
      // Each loan's class from its days past due and the class bands (Accounting settings).
      const byKey = new Map();
      for (const l of await Loan.findAll({ attributes: ['daysPastDue', 'principalOutstanding'], where: { status: 'ACTIVE', ...(f.branchId && { branchId: f.branchId }) }, raw: true })) {
        const g = byKey.get(classifyDpd(l.daysPastDue ?? 0, starts)) ?? { n: 0, principal: 0 };
        g.n += 1;
        g.principal += Number(l.principalOutstanding ?? 0);
        byKey.set(classifyDpd(l.daysPastDue ?? 0, starts), g);
      }
      const groups = [...byKey.values()];
      const total = groups.reduce((a, g) => a + Number(g.principal ?? 0), 0);
      const rows = loanClasses(starts).map((c) => {
        const g = byKey.get(c.key);
        const principal = Number(g?.principal ?? 0);
        return { class: c.label, loans: Number(g?.n ?? 0), principal, share: total ? Math.round((principal / total) * 10000) / 100 : 0, rate: rates[c.key], required: percentOf(principal, String(rates[c.key])) };
      });
      const allowance = await GlAccount.findOne({ where: { systemKey: 'LOAN_LOSS_ALLOWANCE' } });
      const t = allowance ? (await accountTotals({ to: today(), branchId: f.branchId, accountId: allowance.id })).get(allowance.id) : null;
      const held = t ? t.credit - t.debit : 0;
      const columns = [
        { key: 'class', label: 'Classification', type: 'text', width: 2 },
        { key: 'loans', label: 'Loans', type: 'int', sum: true },
        { key: 'principal', label: 'Principal outstanding', type: 'money' },
        { key: 'share', label: '% of portfolio', type: 'pct' },
        { key: 'rate', label: 'Provision rate %', type: 'pct' },
        { key: 'required', label: 'Provision required', type: 'money' },
      ];
      return { columns, rows, totals: { class: 'Total', loans: sumBy(rows, 'loans'), principal: total, share: 100, required: sumBy(rows, 'required') }, summary: [{ label: 'Allowance held in the books', value: held, type: 'money' }, { label: 'Shortfall', value: Math.max(0, sumBy(rows, 'required') - held), type: 'money' }] };
    },
  },

  'bog-prudential': {
    title: 'BoG: prudential summary',
    description: 'Capital adequacy, liquidity, portfolio quality and deposits on a date, against the minimums in the finance settings.',
    filters: ['date'],
    permission: 'accounting.view',
    category: 'Bank of Ghana',
    numbered: false,
    async run(_user, f) {
      const asOf = f.date ?? today();
      const b = await balanceSheetFigures(asOf);
      const { prudential } = await financeSettings();
      // Risk weights: cash and bank 0%, everything else (net loans, fixed assets, receivables) 100%.
      const rwa = b.totalAssets - b.cash;
      const car = rwa > 0 ? Math.round((b.equity / rwa) * 10000) / 100 : null;
      const shortTerm = b.savings + b.collateral;
      const liquidity = shortTerm > 0 ? Math.round((b.cash / shortTerm) * 10000) / 100 : null;
      const active = await Loan.findAll({ where: { status: 'ACTIVE' }, attributes: ['principalOutstanding', 'daysPastDue'] });
      const gross = active.reduce((a, l) => a + l.principalOutstanding, 0);
      const par30 = active.filter((l) => l.daysPastDue > 30).reduce((a, l) => a + l.principalOutstanding, 0);
      const depositors = await Account.count({ where: { type: 'SAVINGS', balance: { [Op.gt]: 0 } } });
      const pct = (v) => (v == null ? '—' : `${v.toFixed(2)}%`);
      const rows = [
        { item: 'Capital', _bold: true },
        { item: 'Shareholders\' funds (equity incl. current profit)', value: b.equity },
        { item: 'Total assets', value: b.totalAssets },
        { item: 'Risk-weighted assets (cash and bank at 0%, other assets at 100%)', value: rwa },
        { item: 'Capital adequacy ratio', text: pct(car), check: car == null ? '' : car >= prudential.minCapitalAdequacyPct ? `Meets ${prudential.minCapitalAdequacyPct}%` : `BELOW ${prudential.minCapitalAdequacyPct}%` },
        { item: 'Liquidity', _bold: true },
        { item: 'Liquid assets (cash, bank, mobile money)', value: b.cash },
        { item: 'Customer savings and cash collateral', value: shortTerm },
        { item: 'Liquidity ratio', text: pct(liquidity), check: liquidity == null ? '' : liquidity >= prudential.minLiquidityPct ? `Meets ${prudential.minLiquidityPct}%` : `BELOW ${prudential.minLiquidityPct}%` },
        { item: 'Loan portfolio', _bold: true },
        { item: 'Gross loans outstanding (principal)', value: gross },
        { item: 'Active loans', text: String(active.length) },
        { item: 'Portfolio at risk over 30 days', value: par30, text: pct(gross ? Math.round((par30 / gross) * 10000) / 100 : 0) },
        { item: 'Allowance for loan losses', value: b.allowance },
        { item: 'Deposits and funding', _bold: true },
        { item: 'Customer savings (excluding collateral)', value: b.savings },
        { item: 'Cash collateral held', value: b.collateral },
        { item: 'Savers with a balance', text: String(depositors) },
        { item: 'Borrowings', value: b.borrowings },
        { item: 'Fixed assets (net book value)', value: b.fixedAssets },
      ];
      const columns = [
        { key: 'item', label: 'Item', type: 'text', width: 4 },
        { key: 'value', label: 'Amount', type: 'money' },
        { key: 'text', label: 'Ratio / count', type: 'text', width: 1 },
        { key: 'check', label: 'Against minimum', type: 'text', width: 1.3 },
      ];
      return { title: `Prudential summary — as at ${displayDate(asOf)}`, columns, rows, filtersApplied: { date: asOf } };
    },
  },

  'bog-large-exposures': {
    title: 'BoG: large exposures and top borrowers',
    description: 'The 20 largest borrowers, flagging any above the single-obligor share of shareholders\' funds set in the finance settings.',
    filters: [],
    permission: 'accounting.view',
    category: 'Bank of Ghana',
    async run() {
      const { prudential } = await financeSettings();
      const { equity } = await balanceSheetFigures(today());
      const limit = percentOf(Math.max(0, equity), String(prudential.largeExposurePct));
      const loans = await Loan.findAll({ where: { status: 'ACTIVE' }, attributes: ['customerId', 'principalOutstanding', 'daysPastDue'], include: [{ model: Customer, as: 'customer', attributes: ['customerNo', 'firstName', 'lastName', 'occupation'] }] });
      const by = new Map();
      for (const l of loans) {
        const r = by.get(l.customerId) ?? by.set(l.customerId, { customerNo: l.customer.customerNo, name: name(l.customer), occupation: l.customer.occupation ?? '', loans: 0, principal: 0, dpd: 0 }).get(l.customerId);
        r.loans += 1; r.principal += l.principalOutstanding; r.dpd = Math.max(r.dpd, l.daysPastDue);
      }
      const rows = [...by.values()].sort((a, b) => b.principal - a.principal).slice(0, 20).map((r) => ({ ...r, ofEquity: equity > 0 ? Math.round((r.principal / equity) * 10000) / 100 : null, flag: limit > 0 && r.principal > limit ? 'Large exposure' : '' }));
      const columns = [
        { key: 'customerNo', label: 'Customer', type: 'text', width: 1 },
        { key: 'name', label: 'Name', type: 'text', width: 1.8 },
        { key: 'occupation', label: 'Sector / occupation', type: 'text', width: 1.4 },
        { key: 'loans', label: 'Loans', type: 'int', sum: true },
        { key: 'principal', label: 'Principal outstanding', type: 'money' },
        { key: 'dpd', label: 'Days past due', type: 'int' },
        { key: 'ofEquity', label: '% of equity', type: 'pct' },
        { key: 'flag', label: '', type: 'text', width: 1 },
      ];
      return { columns, rows, totals: { customerNo: 'Top 20', loans: sumBy(rows, 'loans'), principal: sumBy(rows, 'principal') }, summary: [{ label: 'Shareholders\' funds', value: equity, type: 'money' }, { label: `Single-obligor limit (${prudential.largeExposurePct}%)`, value: limit, type: 'money' }] };
    },
  },

  'sector-concentration': {
    title: 'Loans by sector (concentration)',
    description: 'The loan portfolio by economic sector: borrowers, principal outstanding, share of the portfolio and loans in arrears, flagging any sector above the concentration limit in the finance settings.',
    filters: ['branchId'],
    permission: 'accounting.view',
    category: 'Bank of Ghana',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const { prudential } = await financeSettings();
      const limitPct = Number(prudential.sectorConcentrationPct ?? 25);
      const loans = await Loan.findAll({
        where: { status: 'ACTIVE', ...(f.branchId && { branchId: f.branchId }) },
        attributes: ['customerId', 'sector', 'principalOutstanding', 'daysPastDue', 'principal', 'disbursementDate'],
        include: [{ model: Customer, as: 'customer', attributes: ['sector'] }],
      });
      const by = new Map([...BUSINESS_SECTORS, null].map((k) => [k, { sector: k ? SECTOR_LABELS[k] : 'Not recorded', loans: 0, borrowers: new Set(), principal: 0, par30: 0, disbursed: 0 }]));
      for (const l of loans) {
        const r = by.get(l.sector ?? l.customer?.sector ?? null) ?? by.get(null);
        r.loans += 1; r.borrowers.add(l.customerId); r.principal += l.principalOutstanding; r.disbursed += l.principal;
        if (l.daysPastDue > 30) r.par30 += l.principalOutstanding;
      }
      const total = sumBy([...by.values()], 'principal');
      const share = (n, d) => (d > 0 ? Math.round((n / d) * 10000) / 100 : 0);
      const rows = [...by.values()]
        .filter((r) => r.loans)
        .sort((a, b) => b.principal - a.principal)
        .map((r) => ({ ...r, borrowers: r.borrowers.size, ofPortfolio: share(r.principal, total), parPct: share(r.par30, r.principal), flag: share(r.principal, total) > limitPct ? 'Above the limit' : '' }));
      const columns = [
        { key: 'sector', label: 'Sector', type: 'text', width: 2.4 },
        { key: 'borrowers', label: 'Borrowers', type: 'int', sum: true },
        { key: 'loans', label: 'Loans', type: 'int', sum: true },
        { key: 'disbursed', label: 'Amount lent', type: 'money' },
        { key: 'principal', label: 'Principal outstanding', type: 'money' },
        { key: 'ofPortfolio', label: '% of portfolio', type: 'pct' },
        { key: 'par30', label: 'Over 30 days past due', type: 'money' },
        { key: 'parPct', label: 'PAR 30 %', type: 'pct' },
        { key: 'flag', label: '', type: 'text', width: 1 },
      ];
      const largest = rows[0];
      return {
        columns,
        rows,
        totals: { sector: 'Total', borrowers: sumBy(rows, 'borrowers'), loans: sumBy(rows, 'loans'), disbursed: sumBy(rows, 'disbursed'), principal: total, ofPortfolio: total ? 100 : 0, par30: sumBy(rows, 'par30'), parPct: share(sumBy(rows, 'par30'), total) },
        summary: [
          { label: 'Concentration limit', value: `${limitPct}% of the portfolio`, type: 'text' },
          { label: 'Largest sector', value: largest ? `${largest.sector} (${largest.ofPortfolio}%)` : '—', type: 'text' },
          { label: 'Sectors above the limit', value: rows.filter((r) => r.flag).length, type: 'int' },
          { label: 'Loans with no sector', value: by.get(null).loans, type: 'int' },
        ],
      };
    },
  },
};
