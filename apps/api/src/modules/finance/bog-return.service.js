/**
 * The figures of the Bank of Ghana return for micro-credit enterprises (the MCAG workbook) for a period: the income
 * statement and balance sheet from the ledger, the loans paid out and still owed, and the supporting schedules.
 * `bog-return.workbook.js` lays them out in the return's own sheets.
 *
 * Every ledger account lands on exactly one line of the return, so its totals agree with the trial balance: known
 * accounts by their posting key, accounts the company added by their name, and anything else on the "Others" line.
 * Balances are as at the end of the period, also when it is in the past. All money is in minor units.
 */
import { Op } from 'sequelize';
import { can, companyWide, loanPosition, periodYearFraction, sum } from '@mc/shared';
import { badRequest } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { Branch, CompanyBankAccount, Customer, Employee, FixedAsset, GlAccount, Investment, Investor, Journal, JournalLine, Loan, LoanSchedule, Repayment, RepaymentAllocation } from '../../models/index.js';
import { accountTotals, bookSettings, signedBalance } from '../accounting/gl.service.js';
import { financialYearStart } from '../accounting/reports.js';
import { toEngine } from '../loans/loans.service.js';
import { financeSettings } from './settings.js';

/** The numbered lines of the income statement's annexures, in the order of the return. */
export const ANNEXURES = {
  A: ['Individual', 'Group', 'Private Enterprises', 'Others'],
  B: ['Interest bearing accounts and deposits with banks/fin institutions', 'Interest on Fixed deposits with banks/Fin. Insti', 'Interest on Treasury and BOG bills', 'Others'],
  C: ['Interest on Borrowings', 'Transaction fees on Borrowings', 'Others'],
  D: ['Processing Fees', 'Administrative Fees', 'Commitment Fees', 'Penalties', 'Others'],
  E: [
    'Medical Expenses', 'Meeting Expenses', 'Traveling Expenses', 'Audit Fees', 'Legal Fees', 'Printing and Stationery', 'Repairs and Maintenance', 'Rent, Rates and Taxes',
    'Postage, Telephone and Telegraph', 'Insurance', 'Light and Water', 'Entertainment', 'Advertising and Publicity', 'Subscriptions/Periodicals', 'Penalties', 'Anniversary Expenses',
    'Donation and Charitable Contributions', 'Staff Training and Development', 'Cleaning & Sanitation', 'Security Expenses', 'Fuel, Maintenance and Transport Subsidy',
    'Registration and Renewals', 'Motor Vehicle Running Expense', 'Bank Charges', 'Others',
  ],
  F: ['Salaries, Wages and Allowances', 'Directors Remuneration', 'SSNIT & Tier 2', 'PAYE', 'Provident Fund/Tier 3', 'Others'],
};

/** The return's own classes and minimum provision rates. Loans over a year late are counted in the last class. */
export const CLASSES = [
  { label: 'CURRENT', max: 0, rate: 0.01 },
  { label: '1 - 30 Days', max: 30, rate: 0.05 },
  { label: '31 - 60 Days', max: 60, rate: 0.2 },
  { label: '61 - 90 Days', max: 90, rate: 0.4 },
  { label: '91 - 120 Days', max: 120, rate: 0.6 },
  { label: '121 - 150 Days', max: 150, rate: 0.8 },
  { label: '151 - 365 Days', max: Infinity, rate: 1 },
];

// Where an account goes: by posting key, else the first name that matches, else the last entry.
const BY_KEY = {
  INTEREST_INCOME: 'interest', RECOVERIES: 'recovered', GAIN_ON_DISPOSAL: 'nonOperatingIncome', PROCESSING_FEE_INCOME: 'D1', CHARGES_INCOME: 'D2', PENALTY_INCOME: 'D4',
  SUSU_COMMISSION: 'D5', OTHER_INCOME: 'D5',
  SALARIES: 'F1', SSNIT_EXPENSE: 'F3', DEPRECIATION: 'depreciation', PROVISION_EXPENSE: 'provision', INVESTMENT_INTEREST: 'C1', SAVINGS_INTEREST: 'C3', BANK_CHARGES: 'E24',
  LOSS_ON_DISPOSAL: 'nonOperatingExpense', CASH_VARIANCE: 'E25', SOFTWARE_LATE_CHARGES: 'E25',
  LOAN_PORTFOLIO: 'loans', LOAN_LOSS_ALLOWANCE: 'allowance', ACCUM_DEPRECIATION: 'accumulatedDepreciation', CASH: 'vault', MOMO: 'mtn', BANK: 'bank', RECEIPTS_CLEARING: 'bank',
  COLLATERAL_HELD: 'securityDeposit', INVESTOR_FUNDS: 'investorFunds', INVESTMENT_INTEREST_PAYABLE: 'interestPayable',
  RETAINED_EARNINGS: 'surplus', OPENING_BALANCE: 'surplus',
};
const BY_NAME = {
  INCOME: [
    [/disposal|sale of asset/i, 'nonOperatingIncome'], [/recover/i, 'recovered'], [/treasury|t-?bill|bog bill/i, 'B3'], [/fixed deposit|placement/i, 'B2'], [/invest/i, 'B4'],
    [/interest.*(bank|deposit|account)|bank interest/i, 'B1'], [/process/i, 'D1'], [/admin/i, 'D2'], [/commitment/i, 'D3'], [/penalt/i, 'D4'], [/./, 'D5'],
  ],
  EXPENSE: [
    [/disposal/i, 'nonOperatingExpense'], [/depreciat|amorti[sz]/i, 'depreciation'], [/provision|impairment|bad debt/i, 'provision'], [/(income|corporat\w*) tax|growth.*levy/i, 'tax'],
    [/(borrow|loan|facility|arrangement).*fee|fee.*borrow/i, 'C2'], [/interest/i, 'C1'],
    [/director/i, 'F2'], [/provident|tier ?3/i, 'F5'], [/ssnit|social security|tier ?2|pension/i, 'F3'], [/salar|wage|allowance|bonus|overtime/i, 'F1'], [/welfare|commission/i, 'F6'],
    [/medical|health/i, 'E1'], [/meeting/i, 'E2'], [/fuel/i, 'E21'], [/motor|vehicle/i, 'E23'], [/travel/i, 'E3'], [/audit/i, 'E4'], [/legal/i, 'E5'], [/print|station[ae]r/i, 'E6'],
    [/repair|maintenance/i, 'E7'], [/\brent\b|\brates\b/i, 'E8'], [/post(age|al)|telephone|communicat|internet|airtime/i, 'E9'], [/insurance/i, 'E10'], [/light|water|utilit|electric/i, 'E11'],
    [/entertain/i, 'E12'], [/advert|publicity|marketing/i, 'E13'], [/subscription|periodical/i, 'E14'], [/penalt|\bfines?\b/i, 'E15'], [/anniversary/i, 'E16'], [/donation|charit/i, 'E17'],
    [/training/i, 'E18'], [/clean|sanitation/i, 'E19'], [/security/i, 'E20'], [/registration|renewal|licen[cs]/i, 'E22'], [/bank charge/i, 'E24'], [/./, 'E25'],
  ],
  ASSET: [[/long.?term.*(invest|bond)|\bbonds?\b/i, 'longInvestment'], [/invest|treasury|t-?bill|placement|fixed deposit/i, 'shortInvestment'], [/./, 'receivable']],
  LIABILITY: [[/interest payable|accrued interest/i, 'interestPayable'], [/long.?term.*(borrow|loan)/i, 'longBorrowing'], [/borrow|overdraft|\bloans? (from|payable)/i, 'shortBorrowing'], [/./, 'payable']],
  EQUITY: [[/drawing/i, 'drawings'], [/reserve/i, 'reserves'], [/capital/i, 'capital'], [/./, 'surplus']],
};

/** The line of the return a ledger account belongs to. */
export function returnLine(a) {
  if (BY_KEY[a.systemKey]) return BY_KEY[a.systemKey];
  if (a.type === 'ASSET') {
    if (a.isCash) return /petty/i.test(a.name) ? 'petty' : /telecel|vodafone/i.test(a.name) ? 'telecel' : /momo|mobile money|wallet|e-?cash/i.test(a.name) ? 'electronicOther' : /bank/i.test(a.name) ? 'bank' : 'cashOther';
    if (/^15/.test(a.code)) return 'fixedAssets';
  }
  return BY_NAME[a.type].find(([re]) => re.test(a.name))[1];
}

const personName = (p) => [p.firstName, p.otherNames, p.lastName].filter(Boolean).join(' ');
const localPhone = (p) => (p ? String(p).replace(/^\+?233/, '0') : '');

/** The loan's interest rate expressed per month, as a fraction (0.09 = 9%). */
export function monthlyRate(l, daysInYear = 365) {
  const rate = Number(l.ratePct) / 100;
  const { num, den } = periodYearFraction(l.frequency, daysInYear);
  const months = (Number(num) / Number(den)) * 12; // length of one instalment period
  const perMonth = { PER_MONTH: rate, PER_ANNUM: rate / 12, PER_PERIOD: rate / months, PER_LOAN: rate / (months * l.instalments) }[l.rateBasis];
  return Math.round(perMonth * 1e6) / 1e6;
}

const loanRow = (l, daysInYear) => ({ client: personName(l.customer), principal: l.principal, disbursed: l.disbursementDate, maturity: l.maturityDate, instalments: l.instalments, rate: monthlyRate(l, daysInYear), charge: l.interestMethod === 'FLAT' ? 'FLAT' : 'REDUCING BAL.' });
const customer = { model: Customer, as: 'customer', attributes: ['firstName', 'otherNames', 'lastName'] };
const LOAN_ORDER = [['disbursementDate', 'ASC'], ['id', 'ASC']];

/** Queries `ids` a thousand at a time (a long list is more than SQL Server takes in one go). */
async function inBatches(ids, find) {
  const out = [];
  for (let i = 0; i < ids.length; i += 1000) out.push(...(await find(ids.slice(i, i + 1000))));
  return out;
}

/** Loans still owed at the end of `asOf`, with the principal left and the days late on that day. */
async function loansOwed(asOf, branchId, daysInYear) {
  const now = asOf >= today();
  const running = now ? { status: 'ACTIVE' } : { [Op.or]: [{ status: 'ACTIVE' }, { status: ['CLOSED', 'RESTRUCTURED'], closedDate: { [Op.gt]: asOf } }, { status: 'WRITTEN_OFF', writtenOffDate: { [Op.gt]: asOf } }] };
  const loans = await Loan.findAll({ where: { ...running, disbursementDate: { [Op.lte]: asOf }, ...(branchId && { branchId }) }, include: [customer], order: LOAN_ORDER });
  if (now) return loans.map((l) => ({ ...loanRow(l, daysInYear), balance: l.principalOutstanding, daysLate: l.daysPastDue })).filter((l) => l.balance > 0);

  // A past date: today's schedule with the payments made since then taken back off.
  const ids = loans.map((l) => l.id);
  const schedules = await inBatches(ids, (loanId) => LoanSchedule.findAll({ where: { loanId } }));
  const later = await inBatches(ids, (loanId) => Repayment.findAll({ attributes: ['id'], where: { loanId, reversed: false, isRecovery: false, paymentDate: { [Op.gt]: asOf } }, raw: true }));
  const allocations = await inBatches(later.map((r) => r.id), (repaymentId) => RepaymentAllocation.findAll({ where: { repaymentId } }));
  const paidLater = new Map();
  for (const a of allocations) {
    const p = paidLater.get(a.scheduleId) ?? paidLater.set(a.scheduleId, {}).get(a.scheduleId);
    const k = `${a.component.toLowerCase()}Paid`;
    p[k] = (p[k] ?? 0) + a.amount;
  }
  const byLoan = new Map();
  for (const s of schedules) {
    const row = toEngine(s);
    for (const [k, v] of Object.entries(paidLater.get(s.id) ?? {})) row[k] -= v;
    (byLoan.get(s.loanId) ?? byLoan.set(s.loanId, []).get(s.loanId)).push(row);
  }
  return loans
    .map((l) => {
      const pos = loanPosition(byLoan.get(l.id) ?? [], asOf);
      return { ...loanRow(l, daysInYear), balance: pos.outstanding.principal, daysLate: pos.daysPastDue };
    })
    .filter((l) => l.balance > 0);
}

/** Interest on group loans collected in the period (the rest of the interest income is from individuals). */
async function groupInterest(from, to, branchId) {
  const rows = await Repayment.findAll({
    attributes: ['interestPaid'],
    where: { reversed: false, paymentDate: { [Op.between]: [from, to] } },
    include: [{ model: Loan, as: 'loan', attributes: [], required: true, where: { groupLoanId: { [Op.ne]: null }, ...(branchId && { branchId }) } }],
    raw: true,
  });
  return rows.reduce((a, r) => a + Number(r.interestPaid ?? 0), 0);
}

/** The asset register on a date; a difference from the ledger's cost accounts is shown as its own line. */
async function assetRegister(asOf, branchId, ledgerCost) {
  const assets = await FixedAsset.findAll({ where: { acquisitionDate: { [Op.lte]: asOf }, ...(branchId && { branchId }), [Op.or]: [{ status: 'ACTIVE' }, { disposalDate: { [Op.gt]: asOf } }] }, order: [['assetNo', 'ASC']] });
  const charged = new Map(); // depreciation booked after the date, by asset number (the first word of the memo)
  if (asOf < today()) {
    const lines = await JournalLine.findAll({
      attributes: ['credit', 'memo'],
      where: { credit: { [Op.gt]: 0 } },
      include: [{ model: Journal, as: 'journal', attributes: [], required: true, where: { status: 'POSTED', sourceType: 'DEPRECIATION', date: { [Op.gt]: asOf } } }],
    });
    for (const l of lines) { const no = l.memo?.split(' ')[0]; charged.set(no, (charged.get(no) ?? 0) + l.credit); }
  }
  const rows = assets.map((a) => ({
    name: a.name, quantity: 1, category: a.category, acquired: a.acquisitionDate, cost: a.cost,
    rate: a.method === 'REDUCING_BALANCE' ? Number(a.ratePct) / 100 : Math.round((12 / a.usefulLifeMonths) * 10000) / 10000,
    depreciation: Math.max(0, a.accumulatedDepreciation - (charged.get(a.assetNo) ?? 0)),
  }));
  const difference = ledgerCost - sum(rows.map((r) => r.cost));
  if (difference) rows.push({ name: difference > 0 ? 'Assets in the books, not itemised in the register' : 'Assets in the register, not in the books', cost: difference });
  return rows;
}

/** Money placed by investors, each as a borrowing (the return lists lenders by name). */
async function investorLenders(asOf, branchId) {
  const rows = await Investment.findAll({
    where: { status: ['ACTIVE', 'PAYOUT_DUE', 'CLOSED'], receivedDate: { [Op.lte]: asOf }, [Op.or]: [{ closedDate: null }, { closedDate: { [Op.gt]: asOf } }], ...(branchId && { branchId }) },
    include: [{ model: Investor, as: 'investor', attributes: ['name'] }],
    order: [['startDate', 'ASC'], ['id', 'ASC']],
  });
  return rows.map((i) => ({ name: i.investor.name, borrowed: i.amount, balance: i.amount, agreed: i.startDate, expires: i.maturityDate, rate: Number(i.ratePct) / 100, long: i.termMonths > 12 }));
}

const MANAGEMENT = /manager|director|chief|head|proprietor|managing|\b(ceo|coo|cfo)\b/i;

/** Everything the return needs for `from`–`to`. Staff and investors are named only for users who may see them. */
export async function bogReturn(user, filters) {
  const to = filters.to ?? today();
  if (to > today()) throw badRequest('"To" cannot be in the future');
  const from = filters.from ?? (await financialYearStart(to));
  if (from > to) throw badRequest('"From" must be on or before "to"');
  const branchId = companyWide(user) ? filters.branchId : user.branchId;

  const settings = await bookSettings();
  const { bog } = await financeSettings();
  const accounts = await GlAccount.findAll({ order: [['code', 'ASC']] });
  // The year-end entry zeroes income and expenses; leave it out so the year's figures still show.
  const [period, position] = await Promise.all([accountTotals({ from, to, branchId, excludeSources: ['YEAR_END'] }), accountTotals({ to, branchId })]);
  const lines = {}; // line → { amount, accounts: [{ account, amount }] }
  let equity = 0;
  for (const a of accounts) {
    const flow = a.type === 'INCOME' || a.type === 'EXPENSE';
    const t = (flow ? period : position).get(a.id);
    const at = position.get(a.id);
    if (at && a.type === 'EQUITY') equity += signedBalance(a.type, at.debit, at.credit);
    if (at && flow) equity += at.credit - at.debit;
    const amount = t ? signedBalance(a.type, t.debit, t.credit) : 0;
    if (!amount) continue;
    const key = returnLine(a);
    const line = (lines[key] ??= { amount: 0, accounts: [] });
    line.amount += amount;
    line.accounts.push({ account: a, amount });
  }
  const at = (key) => lines[key]?.amount ?? 0;
  const of = (key) => lines[key]?.accounts ?? [];
  const named = (...keys) => keys.flatMap((k) => of(k)).map((x) => ({ name: x.account.name, amount: x.amount }));

  const group = Math.min(await groupInterest(from, to, branchId), Math.max(0, at('interest')));
  const annex = Object.fromEntries(Object.entries(ANNEXURES).map(([k, names]) => [k, names.map((_, i) => at(`${k}${i + 1}`))]));
  annex.A = [at('interest') - group, group, 0, 0];
  const total = (k) => sum(annex[k]);
  const income = { interest: total('A'), investments: total('B'), other: total('D'), financial: total('C'), provision: at('provision'), recovered: at('recovered'), personnel: total('F'), depreciation: at('depreciation'), administrative: total('E'), nonOperatingIncome: at('nonOperatingIncome'), nonOperatingExpense: at('nonOperatingExpense'), tax: at('tax') };
  income.revenue = income.interest + income.investments + income.other;
  income.operatingExpense = income.personnel + income.depreciation + income.administrative;
  income.operating = income.revenue - income.financial - income.provision + income.recovered - income.operatingExpense;
  income.beforeTax = income.operating + income.nonOperatingIncome - income.nonOperatingExpense;
  income.profit = income.beforeTax - income.tax;

  const daysInYear = settings.daysInYear || 365;
  const owed = await loansOwed(to, branchId, daysInYear);
  const disbursed = (await Loan.findAll({ where: { disbursementDate: { [Op.between]: [from, to] }, disbursementMethod: { [Op.or]: [null, { [Op.ne]: 'RESTRUCTURE' }] }, ...(branchId && { branchId }) }, include: [customer], order: LOAN_ORDER })).map((l) => loanRow(l, daysInYear));
  const gross = sum(owed.map((l) => l.balance));
  const classes = CLASSES.map((c, i) => ({ ...c, amount: sum(owed.filter((l) => l.daysLate <= c.max && (i === 0 || l.daysLate > CLASSES[i - 1].max)).map((l) => l.balance)) }));

  const banks = new Map((await CompanyBankAccount.findAll()).map((b) => [b.id, b]));
  const assets = await assetRegister(to, branchId, at('fixedAssets'));
  const lenders = can(user, 'investments.view') ? await investorLenders(to, branchId) : [];
  const untraced = at('investorFunds') - sum(lenders.map((l) => l.balance));
  if (untraced) lenders.push({ name: 'Investor funds (not itemised)', balance: untraced, long: false });
  const borrowed = (key, long) => of(key).map((x) => ({ name: x.account.name, balance: x.amount, long }));
  const borrowings = [...borrowed('shortBorrowing', false), ...borrowed('longBorrowing', true), ...lenders];
  const seesStaff = can(user, 'payroll.view');
  const staff = !seesStaff ? [] : (await Employee.findAll({ where: { ...(branchId && { branchId }), [Op.and]: [{ [Op.or]: [{ startDate: null }, { startDate: { [Op.lte]: to } }] }, { [Op.or]: [{ active: true, endDate: null }, { endDate: { [Op.gt]: to } }] }] }, order: [['staffNo', 'ASC']] }))
    .map((e) => ({ name: personName(e), designation: e.position ?? '', appointed: e.startDate, phone: localPhone(e.phone), card: e.ghanaCard ?? '', management: MANAGEMENT.test(e.position ?? '') }));

  const capital = at('capital');
  const drawings = at('drawings');
  const reserves = at('reserves');
  const sheet = {
    vault: at('vault'), petty: at('petty'), cashOther: at('cashOther'), mtn: at('mtn'), telecel: at('telecel'), electronicOther: at('electronicOther'),
    banks: of('bank').map((x) => { const b = banks.get(x.account.bankAccountId); return { name: b ? b.bankName : x.account.name, type: b ? 'CURRENT ACCOUNT' : '', amount: x.amount }; }),
    shortInvestments: named('shortInvestment'), longInvestments: named('longInvestment'),
    receivables: named('receivable'), payables: named('payable'),
    accumulatedDepreciation: -at('accumulatedDepreciation'), allowance: -at('allowance'),
    securityDeposit: at('securityDeposit'), interestPayable: at('interestPayable'),
    // Whatever equity is not capital, drawings, reserves or this period's result was earned before it.
    capital, drawings, reserves, surplus: equity - capital - drawings - reserves - income.profit,
  };
  const amounts = (rows) => sum(rows.map((r) => r.amount));
  sheet.cash = sheet.vault + sheet.petty + sheet.cashOther + sheet.mtn + sheet.telecel + sheet.electronicOther + amounts(sheet.banks);
  sheet.assetCost = sum(assets.map((a) => a.cost));
  sheet.totalAssets = sheet.cash + amounts(sheet.shortInvestments) + amounts(sheet.longInvestments) + gross - sheet.allowance + amounts(sheet.receivables) + sheet.assetCost - sheet.accumulatedDepreciation;
  sheet.shortBorrowings = sum(borrowings.filter((b) => !b.long).map((b) => b.balance));
  sheet.longBorrowings = sum(borrowings.filter((b) => b.long).map((b) => b.balance));
  sheet.liabilities = sheet.securityDeposit + sheet.shortBorrowings + sheet.longBorrowings + sheet.interestPayable + amounts(sheet.payables);
  sheet.equity = equity;

  const branch = branchId ? await Branch.findByPk(branchId) : null;
  return {
    from, to, branch: branch?.name ?? null, booksOpenedDate: settings.booksOpenedDate,
    profile: { ...bog, name: settings.companyName, location: branch?.address || settings.address || '', phone: localPhone(branch?.phone || settings.phone), email: settings.email ?? '' },
    lines, annex, income, sheet, owed, disbursed, gross, classes, assets, borrowings, staff, seesStaff,
    ledgerLoans: at('loans'),
  };
}
