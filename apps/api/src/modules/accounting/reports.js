/**
 * Financial statements and ledger reports, registered with the reports module so they get the same
 * filters, screen and PDF/Excel exports as the lending reports. Only roles with `accounting.view` see them;
 * a branch manager always sees their own branch.
 */
import { Op } from 'sequelize';
import { displayDate, companyWide } from '@mc/shared';
import { badRequest } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { Branch, GlAccount, Journal, JournalLine } from '../../models/index.js';
import { accountTotals, bookSettings, signedBalance } from './gl.service.js';

const scoped = (user, f) => ({ ...f, branchId: companyWide(user) ? f.branchId : user.branchId });
const TYPE_LABEL = { ASSET: 'Assets', LIABILITY: 'Liabilities', EQUITY: 'Equity', INCOME: 'Income', EXPENSE: 'Expenses' };

export async function financialYearStart(date = today()) {
  const m = (await bookSettings()).financialYearStartMonth || 1;
  const [y, mm] = date.split('-').map(Number);
  const year = mm >= m ? y : y - 1;
  return `${year}-${String(m).padStart(2, '0')}-01`;
}

async function branchName(id) {
  return id ? (await Branch.findByPk(id, { attributes: ['name'] }))?.name : null;
}
const titled = async (base, f, suffix) => [base, await branchName(f.branchId), suffix].filter(Boolean).join(' — ');

/** Accounts with their signed balance (positive = normal side) for the given totals. */
async function balances(totals, types) {
  const accounts = await GlAccount.findAll({ where: { type: types }, order: [['code', 'ASC']] });
  return accounts
    .map((a) => {
      const t = totals.get(a.id) ?? { debit: 0, credit: 0 };
      return { account: a, debit: t.debit, credit: t.credit, balance: signedBalance(a.type, t.debit, t.credit) };
    })
    .filter((r) => r.debit || r.credit);
}

const statementColumns = [
  { key: 'code', label: 'Code', type: 'text', width: 0.8 },
  { key: 'name', label: 'Account', type: 'text', width: 3.2 },
  { key: 'amount', label: 'Amount', type: 'money' },
];
const head = (name) => ({ name, _bold: true });

/** Cash flow lines: [key, label, section]. */
const CASH_FLOW_LINES = [
  ['COLLECTED', 'Loan principal collected', 'OPERATING'],
  ['INCOME', 'Interest, fees, penalties and other income received', 'OPERATING'],
  ['LENT', 'Loans paid out', 'OPERATING'],
  ['DEPOSITS', 'Customer savings, deposits and collateral (net)', 'OPERATING'],
  ['EXPENSES', 'Expenses, salaries and taxes paid', 'OPERATING'],
  ['BRANCHES', 'Between branches (net)', 'OPERATING'],
  ['OTHER', 'Other operating cash', 'OPERATING'],
  ['ASSETS', 'Fixed assets bought and sold', 'INVESTING'],
  ['INVESTORS', 'Investors\' money and interest', 'FINANCING'],
  ['BORROWINGS', 'Borrowings', 'FINANCING'],
  ['CAPITAL', 'Capital and other equity', 'FINANCING'],
];
const DEPOSIT_KEYS = ['SAVINGS', 'SUSU_DEPOSITS', 'FIXED_DEPOSITS', 'COLLATERAL_HELD', 'OVERPAYMENTS'];
/** Which cash flow line the other side of a cash movement belongs to. `side`: the side of that account's line. */
function cashFlowLine(a, side) {
  if (!a) return 'OTHER';
  if (a.systemKey === 'LOAN_PORTFOLIO' || a.systemKey === 'DISBURSEMENT_PAYABLE' || a.systemKey === 'TOPUP_CLEARING') return side === 'credit' ? 'COLLECTED' : 'LENT';
  if (a.type === 'INCOME') return 'INCOME';
  if (DEPOSIT_KEYS.includes(a.systemKey)) return 'DEPOSITS';
  if (a.systemKey === 'INTER_BRANCH') return 'BRANCHES';
  if (a.systemKey === 'INVESTOR_FUNDS' || a.systemKey === 'INVESTMENT_INTEREST_PAYABLE') return 'INVESTORS';
  if (a.code === '2100' || String(a.code).startsWith('21')) return 'BORROWINGS';
  if (a.type === 'EQUITY') return 'CAPITAL';
  if (a.type === 'ASSET' && /^15\d\d/.test(a.code)) return 'ASSETS';
  if (a.systemKey === 'PREPAID_SOFTWARE') return 'EXPENSES'; // the software plan paid a year ahead
  if (a.type === 'EXPENSE' || a.type === 'LIABILITY') return 'EXPENSES';
  return 'OTHER';
}
const sub = (name, amount) => ({ name, amount, _bold: true });

export const ACCOUNTING_REPORTS = {
  'trial-balance': {
    title: 'Trial balance',
    description: 'Every ledger account\'s balance on a date. Total debits must equal total credits.',
    filters: ['date', 'branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const asOf = f.date ?? today();
      const rows = (await balances(await accountTotals({ to: asOf, branchId: f.branchId }), ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'])).map((r) => {
        const net = r.debit - r.credit;
        return { code: r.account.code, name: r.account.name, type: TYPE_LABEL[r.account.type], debit: net > 0 ? net : null, credit: net < 0 ? -net : null };
      }).filter((r) => r.debit || r.credit); // accounts that came back to zero are left out
      const columns = [
        { key: 'code', label: 'Code', type: 'text', width: 0.8 },
        { key: 'name', label: 'Account', type: 'text', width: 3 },
        { key: 'type', label: 'Type', type: 'text', width: 1 },
        { key: 'debit', label: 'Debit', type: 'money' },
        { key: 'credit', label: 'Credit', type: 'money' },
      ];
      const totals = { code: 'Total', debit: rows.reduce((a, r) => a + (r.debit ?? 0), 0), credit: rows.reduce((a, r) => a + (r.credit ?? 0), 0) };
      return { title: await titled('Trial balance', f, `as at ${displayDate(asOf)}`), columns, rows, totals, filtersApplied: { date: asOf }, summary: [{ label: 'Balanced', value: totals.debit === totals.credit ? 'Yes' : 'NO', type: 'text' }] };
    },
  },

  'income-statement': {
    title: 'Income statement (profit and loss)',
    description: 'Income and expenses for a period and the resulting profit or loss. Loan income is counted when collected.',
    filters: ['from', 'to', 'branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const to = f.to ?? today();
      const from = f.from ?? (await financialYearStart(to));
      if (from > to) throw badRequest('"From" must be on or before "to"');
      // The year-end closing entry zeroes income and expenses; leave it out so the year's figures still show.
      const totals = await accountTotals({ from, to, branchId: f.branchId, excludeSources: ['YEAR_END'] });
      const income = await balances(totals, ['INCOME']);
      const expense = await balances(totals, ['EXPENSE']);
      const ti = income.reduce((a, r) => a + r.balance, 0);
      const te = expense.reduce((a, r) => a + r.balance, 0);
      const rows = [
        head('Income'),
        ...income.map((r) => ({ code: r.account.code, name: r.account.name, amount: r.balance })),
        sub('Total income', ti),
        head('Expenses'),
        ...expense.map((r) => ({ code: r.account.code, name: r.account.name, amount: r.balance })),
        sub('Total expenses', te),
        sub(ti - te >= 0 ? 'Net profit' : 'Net loss', ti - te),
      ];
      return { title: await titled('Income statement', f, `${displayDate(from)} to ${displayDate(to)}`), columns: statementColumns, rows, filtersApplied: { from, to }, summary: [{ label: 'Income', value: ti, type: 'money' }, { label: 'Expenses', value: te, type: 'money' }, { label: 'Net profit', value: ti - te, type: 'money' }] };
    },
  },

  'balance-sheet': {
    title: 'Balance sheet',
    description: 'Assets, liabilities and equity on a date, including the profit not yet closed to retained earnings.',
    filters: ['date', 'branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const asOf = f.date ?? today();
      const totals = await accountTotals({ to: asOf, branchId: f.branchId });
      const [assets, liabilities, equity, income, expense] = await Promise.all(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'].map((t) => balances(totals, [t])));
      const sumOf = (rs) => rs.reduce((a, r) => a + r.balance, 0);
      const profit = sumOf(income) - sumOf(expense);
      const line = (r) => ({ code: r.account.code, name: r.account.name, amount: r.balance });
      const ta = sumOf(assets);
      const tl = sumOf(liabilities);
      const te = sumOf(equity) + profit;
      const rows = [
        head('Assets'), ...assets.map(line), sub('Total assets', ta),
        head('Liabilities'), ...liabilities.map(line), sub('Total liabilities', tl),
        head('Equity'), ...equity.map(line), { name: 'Profit / (loss) not yet closed to retained earnings', amount: profit }, sub('Total equity', te),
        sub('Total liabilities and equity', tl + te),
      ];
      return {
        title: await titled('Balance sheet', f, `as at ${displayDate(asOf)}`),
        columns: statementColumns,
        rows,
        filtersApplied: { date: asOf },
        summary: [{ label: 'Total assets', value: ta, type: 'money' }, { label: 'Liabilities + equity', value: tl + te, type: 'money' }, { label: 'Balanced', value: ta === tl + te ? 'Yes' : 'NO', type: 'text' }],
      };
    },
  },

  'cash-flow': {
    title: 'Cash flow statement',
    description: 'Cash received and paid out in a period by activity (direct method): operating (lending, savings, income, expenses), investing (fixed assets) and financing (investors, borrowings, capital).',
    filters: ['from', 'to', 'branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const to = f.to ?? today();
      const from = f.from ?? (await financialYearStart(to));
      if (from > to) throw badRequest('"From" must be on or before "to"');
      const accounts = new Map((await GlAccount.findAll({ attributes: ['id', 'code', 'type', 'systemKey', 'isCash'] })).map((a) => [a.id, a]));
      const isCash = (id) => !!accounts.get(id)?.isCash;
      const cashIn = (totals) => [...totals].filter(([id]) => isCash(id)).reduce((t, [, v]) => t + v.debit - v.credit, 0);
      // Opening balances are where cash starts, not a flow.
      const start = cashIn(await accountTotals({ before: from, branchId: f.branchId }));
      const opening = await JournalLine.findAll({ attributes: ['accountId', 'debit', 'credit'], where: { ...(f.branchId && { branchId: f.branchId }) }, include: [{ model: Journal, as: 'journal', attributes: [], where: { status: 'POSTED', sourceType: 'OPENING', date: { [Op.gte]: from, [Op.lte]: to } } }], raw: true });
      const openingCash = opening.filter((l) => isCash(l.accountId)).reduce((t, l) => t + Number(l.debit) - Number(l.credit), 0);
      const lines = await JournalLine.findAll({
        attributes: ['journalId', 'accountId', 'debit', 'credit'],
        where: { ...(f.branchId && { branchId: f.branchId }) },
        include: [{ model: Journal, as: 'journal', attributes: [], where: { status: 'POSTED', date: { [Op.gte]: from, [Op.lte]: to }, sourceType: { [Op.notIn]: ['OPENING', 'YEAR_END'] } } }],
        raw: true,
      });
      const byJournal = new Map();
      for (const l of lines) (byJournal.get(l.journalId) ?? byJournal.set(l.journalId, []).get(l.journalId)).push(l);
      const flows = Object.fromEntries(CASH_FLOW_LINES.map(([k]) => [k, 0]));
      for (const js of byJournal.values()) {
        if (!js.some((l) => isCash(l.accountId))) continue; // no cash moved
        for (const l of js) {
          if (isCash(l.accountId)) continue; // cash to cash (banking, transfers) nets out
          const a = accounts.get(l.accountId);
          const debit = Number(l.debit);
          const credit = Number(l.credit);
          if (debit) flows[cashFlowLine(a, 'debit')] -= debit;
          if (credit) flows[cashFlowLine(a, 'credit')] += credit;
        }
      }
      const rows = [];
      const totals = {};
      for (const [section, label] of [['OPERATING', 'Operating activities'], ['INVESTING', 'Investing activities'], ['FINANCING', 'Financing activities']]) {
        rows.push(head(label));
        const mine = CASH_FLOW_LINES.filter(([, , s]) => s === section);
        for (const [k, name] of mine) if (Math.round(flows[k] * 100)) rows.push({ name, amount: Math.round(flows[k] * 100) / 100 });
        totals[section] = mine.reduce((t, [k]) => t + flows[k], 0);
        rows.push(sub(`Net cash from ${label.toLowerCase()}`, totals[section]));
      }
      const r2 = (n) => Math.round(n * 100) / 100;
      for (const k of Object.keys(totals)) totals[k] = r2(totals[k]);
      const net = r2(totals.OPERATING + totals.INVESTING + totals.FINANCING);
      const opened = r2(start + openingCash);
      const end = r2(cashIn(await accountTotals({ to, branchId: f.branchId })));
      rows.push(sub('Net change in cash', net), { name: 'Cash and bank at the start', amount: opened }, sub('Cash and bank at the end', r2(opened + net)));
      return {
        title: await titled('Cash flow statement', f, `${displayDate(from)} to ${displayDate(to)}`),
        columns: statementColumns.filter((c) => c.key !== 'code'),
        rows,
        filtersApplied: { from, to },
        summary: [
          { label: 'Operating', value: totals.OPERATING, type: 'money' },
          { label: 'Investing', value: totals.INVESTING, type: 'money' },
          { label: 'Financing', value: totals.FINANCING, type: 'money' },
          { label: 'Agrees with the cash and bank balances', value: r2(opened + net) === end ? 'Yes' : `No: the ledger shows ${(end / 100).toFixed(2)}`, type: 'text' },
        ],
      };
    },
  },

  'general-ledger': {
    title: 'General ledger (account statement)',
    description: 'Every entry on one ledger account for a period, with the running balance. Use it as the cash book for a cash or bank account.',
    filters: ['glAccountId', 'from', 'to', 'branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      if (!f.glAccountId) throw badRequest('Choose a ledger account');
      const account = await GlAccount.findByPk(f.glAccountId);
      if (!account) throw badRequest('Ledger account not found');
      const to = f.to ?? today();
      const from = f.from ?? (await financialYearStart(to));
      const before = (await accountTotals({ before: from, branchId: f.branchId, accountId: account.id })).get(account.id) ?? { debit: 0, credit: 0 };
      const opening = signedBalance(account.type, before.debit, before.credit);
      const lines = await JournalLine.findAll({
        where: { accountId: account.id, ...(f.branchId && { branchId: f.branchId }) },
        include: [{ model: Journal, as: 'journal', where: { status: 'POSTED', date: { [Op.gte]: from, [Op.lte]: to } }, attributes: ['id', 'journalNo', 'date', 'narration', 'reference', 'sourceType'] }],
        order: [[{ model: Journal, as: 'journal' }, 'date', 'ASC'], ['id', 'ASC']],
      });
      let bal = opening;
      const rows = [
        { date: from, narration: 'Opening balance', balance: opening, _bold: true },
        ...lines.map((l) => {
          bal += signedBalance(account.type, l.debit, l.credit);
          return { date: l.journal.date, journalNo: l.journal.journalNo, narration: [l.journal.narration, l.memo].filter(Boolean).join(' — '), reference: l.journal.reference, debit: l.debit || null, credit: l.credit || null, balance: bal };
        }),
      ];
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'journalNo', label: 'Journal', type: 'text', width: 1 },
        { key: 'narration', label: 'Details', type: 'text', width: 3.4 },
        { key: 'reference', label: 'Ref.', type: 'text', width: 1 },
        { key: 'debit', label: 'Debit', type: 'money' },
        { key: 'credit', label: 'Credit', type: 'money' },
        { key: 'balance', label: 'Balance', type: 'money' },
      ];
      const totals = { date: 'Closing', debit: lines.reduce((a, l) => a + l.debit, 0), credit: lines.reduce((a, l) => a + l.credit, 0), balance: bal };
      return { title: await titled(`Ledger — ${account.code} ${account.name}`, f, `${displayDate(from)} to ${displayDate(to)}`), columns, rows, totals, filtersApplied: { from, to } };
    },
  },

  'day-book': {
    title: 'Day book (journal register)',
    description: 'All journal entries in a period, line by line: automatic postings from loans and savings, vouchers and manual journals.',
    filters: ['from', 'to', 'branchId'],
    permission: 'accounting.view',
    category: 'Accounting',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const to = f.to ?? today();
      const from = f.from ?? to;
      const lines = await JournalLine.findAll({
        where: f.branchId ? { branchId: f.branchId } : {},
        include: [
          { model: Journal, as: 'journal', where: { status: 'POSTED', date: { [Op.gte]: from, [Op.lte]: to } }, attributes: ['id', 'journalNo', 'date', 'narration', 'sourceType'] },
          { model: GlAccount, as: 'account', attributes: ['code', 'name'] },
        ],
        order: [[{ model: Journal, as: 'journal' }, 'date', 'ASC'], ['journalId', 'ASC'], ['id', 'ASC']],
        limit: 5000,
      });
      const rows = lines.map((l) => ({ date: l.journal.date, journalNo: l.journal.journalNo, source: l.journal.sourceType.replaceAll('_', ' ').toLowerCase(), narration: l.journal.narration, account: `${l.account.code} ${l.account.name}`, debit: l.debit || null, credit: l.credit || null }));
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'journalNo', label: 'Journal', type: 'text', width: 1 },
        { key: 'source', label: 'Source', type: 'text', width: 1.1 },
        { key: 'narration', label: 'Details', type: 'text', width: 3 },
        { key: 'account', label: 'Account', type: 'text', width: 2.4 },
        { key: 'debit', label: 'Debit', type: 'money' },
        { key: 'credit', label: 'Credit', type: 'money' },
      ];
      const totals = { date: 'Total', debit: rows.reduce((a, r) => a + (r.debit ?? 0), 0), credit: rows.reduce((a, r) => a + (r.credit ?? 0), 0) };
      return { title: await titled('Day book', f, `${displayDate(from)} to ${displayDate(to)}`), columns, rows, totals, filtersApplied: { from, to } };
    },
  },
};
