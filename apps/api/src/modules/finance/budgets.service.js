/**
 * Budgets: twelve monthly amounts per income/expense account for a financial year (company or one branch),
 * compared with the ledger. Budget figures are "positive = normal side": income as income, expenses as cost.
 */
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { addDays } from '@mc/shared';
import { Budget, GlAccount } from '../../models/index.js';
import { accountTotals, signedBalance } from '../accounting/gl.service.js';
import { financialYearStart } from '../accounting/reports.js';

const monthStart = (yearStart, i) => {
  const [y, m] = yearStart.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + i, 1));
  return d.toISOString().slice(0, 10);
};
const monthEnd = (yearStart, i) => addDays(monthStart(yearStart, i + 1), -1);

async function checkLines(lines) {
  const accounts = new Map((await GlAccount.findAll({ where: { id: lines.map((l) => l.accountId) } })).map((a) => [a.id, a]));
  for (const l of lines) {
    const a = accounts.get(l.accountId);
    if (!a || !['INCOME', 'EXPENSE'].includes(a.type)) throw badRequest('Budget lines are for income and expense accounts');
    if (l.amounts.length !== 12) throw badRequest('Each line needs twelve monthly amounts');
  }
}

export async function saveBudget(req, id, input) {
  if (input.yearStart !== (await financialYearStart(input.yearStart))) throw badRequest('Choose the first day of a financial year');
  await checkLines(input.lines ?? []);
  if (id) {
    const b = await Budget.findByPk(id);
    if (!b) throw notFound('Budget');
    if (b.status === 'APPROVED') throw conflict('An approved budget cannot be changed; copy it to a new version', 'APPROVED');
    await b.update(input);
    await audit(req, 'budget.update', 'Budget', b.id, { name: b.name });
    return b;
  }
  const b = await Budget.create({ ...input, status: 'DRAFT', createdBy: req.user.id });
  await audit(req, 'budget.create', 'Budget', b.id, { name: b.name });
  return b;
}

export async function approveBudget(req, id) {
  const b = await Budget.findByPk(id);
  if (!b) throw notFound('Budget');
  if (b.status !== 'DRAFT') throw conflict('This budget is already approved', 'INVALID_STATUS');
  if (b.createdBy === req.user.id) throw forbidden('A budget must be approved by someone other than the person who prepared it');
  await b.update({ status: 'APPROVED', approvedBy: req.user.id, approvedAt: new Date() });
  await audit(req, 'budget.approve', 'Budget', b.id, {});
  return b;
}

/** Last year's actual income and expenses, month by month — a starting point for a new budget. */
export async function actualsAsLines(yearStart, branchId) {
  const accounts = await GlAccount.findAll({ where: { type: ['INCOME', 'EXPENSE'], active: true }, order: [['code', 'ASC']] });
  const months = await Promise.all(Array.from({ length: 12 }, (_, i) => accountTotals({ from: monthStart(yearStart, i), to: monthEnd(yearStart, i), branchId, excludeSources: ['YEAR_END'] })));
  return accounts
    .map((a) => ({ accountId: a.id, amounts: months.map((t) => { const x = t.get(a.id); return x ? signedBalance(a.type, x.debit, x.credit) : 0; }) }))
    .filter((l) => l.amounts.some(Boolean));
}

/** Budget against actual, from the start of the year to the end of `through`'s month. */
export async function budgetVsActual(id, { through }) {
  const b = await Budget.findByPk(id);
  if (!b) throw notFound('Budget');
  const lastIdx = Math.min(11, Math.max(0, (Number(through.slice(0, 4)) - Number(b.yearStart.slice(0, 4))) * 12 + Number(through.slice(5, 7)) - Number(b.yearStart.slice(5, 7))));
  const to = monthEnd(b.yearStart, lastIdx);
  const totals = await accountTotals({ from: b.yearStart, to, branchId: b.branchId ?? undefined, excludeSources: ['YEAR_END'] });
  const lines = b.lines ?? [];
  const ids = new Set(lines.map((l) => l.accountId));
  // Accounts with activity but no budget line still show, with a zero budget.
  for (const [accountId] of totals) ids.add(accountId);
  const accounts = await GlAccount.findAll({ where: { id: [...ids], type: ['INCOME', 'EXPENSE'] }, order: [['code', 'ASC']] });
  const rows = accounts.map((a) => {
    const line = lines.find((l) => l.accountId === a.id);
    const budget = line ? line.amounts.slice(0, lastIdx + 1).reduce((s, v) => s + v, 0) : 0;
    const annual = line ? line.amounts.reduce((s, v) => s + v, 0) : 0;
    const t = totals.get(a.id);
    const actual = t ? signedBalance(a.type, t.debit, t.credit) : 0;
    // Favourable: more income or less cost than budgeted.
    const variance = a.type === 'INCOME' ? actual - budget : budget - actual;
    return { accountId: a.id, code: a.code, name: a.name, type: a.type, annual, budget, actual, variance, usedPct: budget ? Math.round((actual / budget) * 1000) / 10 : null };
  });
  const sum = (type, k) => rows.filter((r) => r.type === type).reduce((s, r) => s + r[k], 0);
  const net = (k) => sum('INCOME', k) - sum('EXPENSE', k);
  return { budget: b, from: b.yearStart, to, rows, totals: { income: { budget: sum('INCOME', 'budget'), actual: sum('INCOME', 'actual') }, expense: { budget: sum('EXPENSE', 'budget'), actual: sum('EXPENSE', 'actual') }, net: { budget: net('budget'), actual: net('actual') } } };
}
