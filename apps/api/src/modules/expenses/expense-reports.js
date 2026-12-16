/**
 * Expense reports (Reports → Expenses): what was spent, line by line, by category month by month, and by branch.
 *
 * They cover expenses recorded on the Expenses page and payment vouchers charged to expense accounts, once in the
 * books (approved). Salaries, depreciation, provisions and supplier bills reach the income statement by other
 * routes and are not here. Branch staff see their own branch; company-wide staff any branch or all.
 */
import { Op } from 'sequelize';
import { companyWide, displayDate, sum } from '@mc/shared';
import { today } from '../../lib/time.js';
import { badRequest } from '../../lib/errors.js';
import { Branch, GlAccount, Journal, JournalLine, User } from '../../models/index.js';

const FILTERS = ['from', 'to', 'branchId', 'expenseCategoryId', 'q'];
const PERMISSIONS = ['expenses.record', 'accounting.view'];
const yearStart = () => `${today().slice(0, 4)}-01-01`;
const monthStart = () => `${today().slice(0, 7)}-01`;
const METHOD = { CASH: 'Cash', CHEQUE: 'Cheque', BANK_TRANSFER: 'Bank transfer', MOBILE_MONEY: 'Mobile money' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function period(f, defaultFrom) {
  const from = f.from ?? defaultFrom();
  const to = f.to ?? today();
  if (from > to) throw badRequest('The start date is after the end date');
  return { from, to };
}

/** Every expense line (Dr an expense account in an approved payment voucher) in the period and the user's reach. */
async function expenseLines(user, f, { from, to }) {
  const branchId = companyWide(user) ? f.branchId : user.branchId;
  const journalWhere = { sourceType: 'PAYMENT', status: 'POSTED', date: { [Op.between]: [from, to] }, ...(branchId && { branchId }) };
  if (f.q) {
    const like = { [Op.like]: `%${f.q.replace(/[%_[]/g, (m) => `[${m}]`)}%` };
    journalWhere[Op.or] = [{ narration: like }, { payee: like }, { reference: like }, { journalNo: like }];
  }
  return JournalLine.findAll({
    where: { debit: { [Op.gt]: 0 }, ...(f.expenseCategoryId && { accountId: f.expenseCategoryId }) },
    include: [
      { model: GlAccount, as: 'account', attributes: ['id', 'code', 'name'], where: { type: 'EXPENSE' } },
      {
        model: Journal,
        as: 'journal',
        where: journalWhere,
        attributes: ['id', 'journalNo', 'date', 'narration', 'payee', 'paymentMethod', 'reference', 'branchId'],
        include: [
          { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          { model: User, as: 'creator', attributes: ['name'] },
          { model: User, as: 'approver', attributes: ['name'] },
        ],
      },
    ],
    order: [[{ model: Journal, as: 'journal' }, 'date', 'ASC'], [{ model: Journal, as: 'journal' }, 'id', 'ASC'], ['id', 'ASC']],
  });
}

const branchLabel = async (user, f) => {
  const id = companyWide(user) ? f.branchId : user.branchId;
  return id ? (await Branch.findByPk(id, { attributes: ['name'] }))?.name : 'All branches';
};
const share = (part, whole) => (whole ? Math.round((part / whole) * 10000) / 100 : 0);

export const EXPENSE_REPORTS = {
  'expense-register': {
    title: 'Expense register',
    description: 'Every expense in a period, line by line: date, voucher, branch, category, what it was, who was paid, where the money came from, who recorded and approved it, and the amount.',
    category: 'Expenses',
    filters: FILTERS,
    permissions: PERMISSIONS,
    async run(user, f) {
      const p = period(f, monthStart);
      const lines = await expenseLines(user, f, p);
      // Where the money came from: the credit side of each voucher.
      const ids = [...new Set(lines.map((l) => l.journalId))];
      const source = new Map();
      if (ids.length) {
        const credits = await JournalLine.findAll({ where: { journalId: ids, credit: { [Op.gt]: 0 } }, include: [{ model: GlAccount, as: 'account', attributes: ['name'] }] });
        for (const c of credits) if (!source.has(c.journalId)) source.set(c.journalId, c.account?.name);
      }
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'voucher', label: 'Voucher', type: 'text', width: 1.1 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.2 },
        { key: 'category', label: 'Category', type: 'text', width: 1.5 },
        { key: 'details', label: 'Details', type: 'text', width: 2.6 },
        { key: 'payee', label: 'Paid to', type: 'text', width: 1.4 },
        { key: 'paidFrom', label: 'Paid from', type: 'text', width: 1.6 },
        { key: 'method', label: 'Method', type: 'text', width: 1 },
        { key: 'reference', label: 'Ref.', type: 'text', width: 1 },
        { key: 'recordedBy', label: 'Recorded by', type: 'text', width: 1.2 },
        { key: 'approvedBy', label: 'Approved by', type: 'text', width: 1.2 },
        { key: 'amount', label: 'Amount', type: 'money' },
      ];
      const rows = lines.map((l) => {
        const j = l.journal;
        return {
          date: j.date,
          voucher: j.journalNo,
          branch: j.branch?.name ?? 'Company',
          category: l.account.name,
          details: l.memo ? `${j.narration} (${l.memo})` : j.narration,
          payee: j.payee ?? '',
          paidFrom: source.get(j.id) ?? '',
          method: METHOD[j.paymentMethod] ?? '',
          reference: j.reference ?? '',
          recordedBy: j.creator?.name ?? '',
          approvedBy: j.approver?.name ?? '',
          amount: l.debit,
        };
      });
      const total = sum(rows.map((r) => r.amount));
      return {
        title: `Expense register — ${await branchLabel(user, f)}, ${displayDate(p.from)} to ${displayDate(p.to)}`,
        columns,
        rows,
        totals: { date: 'Total', amount: total },
        filtersApplied: p,
        summary: [{ label: 'Spent', value: total, type: 'money' }, { label: 'Expense lines', value: rows.length, type: 'int' }, { label: 'Vouchers', value: ids.length, type: 'int' }],
      };
    },
  },

  'expenses-by-category': {
    title: 'Expenses by category',
    description: 'What was spent on each category, month by month (months with spending), with the total and each category\'s share. Shows where the money goes and how it changes over the year.',
    category: 'Expenses',
    filters: FILTERS,
    permissions: PERMISSIONS,
    async run(user, f) {
      const p = period(f, yearStart);
      const months = [];
      for (let m = p.from.slice(0, 7); m <= p.to.slice(0, 7); m = nextMonth(m)) months.push(m);
      const byMonth = months.length <= 12; // a longer period shows totals only
      const lines = await expenseLines(user, f, p);
      const cats = new Map();
      for (const l of lines) {
        const c = cats.get(l.account.id) ?? { category: l.account.name, code: l.account.code, count: new Set(), total: 0 };
        const m = l.journal.date.slice(0, 7);
        c[m] = (c[m] ?? 0) + l.debit;
        c.total += l.debit;
        c.count.add(l.journalId);
        cats.set(l.account.id, c);
      }
      const total = sum([...cats.values()].map((c) => c.total));
      const rows = [...cats.values()]
        .sort((a, b) => b.total - a.total)
        .map(({ count, ...c }) => ({ ...c, count: count.size, share: share(c.total, total) }));
      // Months with spending only (an empty month adds a column of blanks).
      const monthCols = byMonth ? months.filter((m) => rows.some((r) => r[m])).map((m) => ({ key: m, label: `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`, type: 'money' })) : [];
      const columns = [
        { key: 'category', label: 'Category', type: 'text', width: 2 },
        { key: 'code', label: 'Account', type: 'text', width: 0.7 },
        { key: 'count', label: 'Vouchers', type: 'int', width: 0.7 },
        ...monthCols,
        { key: 'total', label: 'Total', type: 'money' },
        { key: 'share', label: 'Share', type: 'pct', width: 0.7 },
      ];
      const totals = { category: 'Total', total, share: total ? 100 : 0 };
      for (const c of monthCols) totals[c.key] = sum(rows.map((r) => r[c.key] ?? 0));
      return {
        title: `Expenses by category — ${await branchLabel(user, f)}, ${displayDate(p.from)} to ${displayDate(p.to)}`,
        columns,
        rows,
        totals,
        filtersApplied: p,
        summary: [
          { label: 'Spent', value: total, type: 'money' },
          ...(rows[0] ? [{ label: 'Biggest', value: `${rows[0].category} (${rows[0].share}%)`, type: 'text' }] : []),
          ...(!byMonth ? [{ label: 'Note', value: 'More than 12 months: totals only', type: 'text' }] : []),
        ],
      };
    },
  },

  'expenses-by-branch': {
    title: 'Expenses by branch',
    description: 'What each branch spent in a period, its share of the total, how many expenses, and the category it spent most on.',
    category: 'Expenses',
    filters: ['from', 'to', 'expenseCategoryId', 'q'],
    permissions: PERMISSIONS,
    async run(user, f) {
      const p = period(f, monthStart);
      const lines = await expenseLines(user, f, p);
      const by = new Map();
      for (const l of lines) {
        const key = l.journal.branchId ?? 0;
        const b = by.get(key) ?? { branch: l.journal.branch?.name ?? 'Company level', vouchers: new Set(), total: 0, cats: new Map() };
        b.total += l.debit;
        b.vouchers.add(l.journalId);
        b.cats.set(l.account.name, (b.cats.get(l.account.name) ?? 0) + l.debit);
        by.set(key, b);
      }
      const total = sum([...by.values()].map((b) => b.total));
      const rows = [...by.values()].sort((a, b) => b.total - a.total).map((b) => {
        const [topName, topAmount] = [...b.cats.entries()].sort((x, y) => y[1] - x[1])[0];
        return { branch: b.branch, vouchers: b.vouchers.size, total: b.total, share: share(b.total, total), top: `${topName} (${share(topAmount, b.total)}%)` };
      });
      const columns = [
        { key: 'branch', label: 'Branch', type: 'text', width: 1.6 },
        { key: 'vouchers', label: 'Expenses', type: 'int', width: 0.8 },
        { key: 'total', label: 'Spent', type: 'money' },
        { key: 'share', label: 'Share', type: 'pct', width: 0.7 },
        { key: 'top', label: 'Spent most on', type: 'text', width: 2 },
      ];
      return {
        title: `Expenses by branch — ${displayDate(p.from)} to ${displayDate(p.to)}`,
        columns,
        rows,
        totals: { branch: 'Total', vouchers: sum(rows.map((r) => r.vouchers)), total, share: total ? 100 : 0 },
        filtersApplied: p,
        summary: [{ label: 'Spent', value: total, type: 'money' }],
      };
    },
  },
};

function nextMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
