/**
 * Tools the "Ask SikaDesk" assistant may call. Each one is a read-only wrapper around the app's own report
 * functions, run with the signed-in user's permissions (scopeWhere), so the assistant sees exactly what
 * that user could see on the Reports screens — never more, and it can never change data.
 *
 * Results are trimmed before they go to the model:
 *   - money in pesewas becomes GHS (2 dp) so figures can't be misread by a factor of 100,
 *   - phone numbers, guarantors and locations are removed (not needed for analytics),
 *   - long lists are cut to `limit` rows; totals always cover every row.
 */
import { z } from 'zod';
import { Op } from 'sequelize';
import { addDays, addMonths, PAR_BUCKETS, companyWide } from '@mc/shared';
import { today } from '../../lib/time.js';
import { scopeWhere } from '../../middleware/auth.js';
import { Branch, CreditProduct, Customer, Loan, LoanSchedule, Repayment, User } from '../../models/index.js';
import { REPORTS, runReport } from '../reports/reports.service.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { overview } from '../dashboard/overview.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const idField = z.number().int().positive();
const ghs = (minor) => (minor == null ? minor : Math.round(Number(minor)) / 100);
const PRIVATE_COLUMNS = new Set(['phone', 'guarantor', 'location']);

// Reports that need one specific loan are left out: the assistant answers portfolio-level questions.
const REPORT_KEYS = Object.keys(REPORTS).filter((k) => !REPORTS[k].filters.includes('loanId') && !REPORTS[k].filters.includes('glAccountId') && !REPORTS[k].filters.includes('payrollRunId') && REPORTS[k].permission !== 'payroll.view');

/** Report result → compact, GHS-denominated rows for the model. */
function compactReport(report, limit) {
  const cols = report.columns.filter((c) => !PRIVATE_COLUMNS.has(c.key) && c.key !== '_no');
  const money = new Set(cols.filter((c) => c.type === 'money').map((c) => c.key));
  const pick = (row) => Object.fromEntries(cols.filter((c) => row[c.key] !== undefined && row[c.key] !== '' && row[c.key] !== null).map((c) => [c.key, money.has(c.key) ? ghs(row[c.key]) : row[c.key]]));
  return {
    report: report.key,
    title: report.title,
    columns: cols.map((c) => ({ key: c.key, label: c.label, type: c.type === 'money' ? 'GHS' : c.type })),
    rowCount: report.rows.length,
    rowsShown: Math.min(limit, report.rows.length),
    rows: report.rows.slice(0, limit).map(pick),
    totals: report.totals ? pick(report.totals) : undefined,
    summary: report.summary?.map((s) => ({ label: s.label, value: s.type === 'money' ? ghs(s.value) : s.value, ...(s.type === 'money' && { unit: 'GHS' }) })),
  };
}

const OVERVIEW_MONEY = new Set(['amount', 'net', 'avg', 'prevAmount', 'expected', 'collectedOnDue', 'shortfall', 'arrearsRecovered', 'cash', 'prevCash', 'portfolio', 'disbursed', 'arrears', 'collected', 'principal', 'penalty', 'outstanding']);
function moneyToGhs(value, key) {
  if (Array.isArray(value)) return value.map((v) => moneyToGhs(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'loanId').map(([k, v]) => [k, moneyToGhs(v, k)]));
  return OVERVIEW_MONEY.has(key) && typeof value === 'number' ? ghs(value) : value;
}

/** Time buckets for trend questions. Weeks start on Monday. */
function bucketOf(iso, interval) {
  if (interval === 'month') return iso.slice(0, 7);
  if (interval === 'week') {
    const dow = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
    return addDays(iso, -dow);
  }
  return iso;
}
function bucketsBetween(from, to, interval) {
  const out = [];
  let d = interval === 'month' ? `${from.slice(0, 8)}01` : bucketOf(from, interval);
  while (d <= to) {
    out.push(bucketOf(d, interval));
    d = interval === 'month' ? addMonths(d, 1) : addDays(d, interval === 'week' ? 7 : 1);
  }
  return out;
}

async function trend(user, { measure, from, to, interval, splitBy, branchId, officerId, productId }) {
  if (from > to) throw new Error('"from" must be on or before "to"');
  const keys = bucketsBetween(from, to, interval);
  if (keys.length > 120) throw new Error(`That is ${keys.length} ${interval}s; use a longer interval or a shorter range (max 120 points)`);
  const scope = { ...scopeWhere(user) };
  if (branchId && !scope.branchId) scope.branchId = branchId;
  if (officerId && !scope.officerId) scope.officerId = officerId;
  if (productId && measure !== 'new_customers') scope.productId = productId;
  const loanInc = [
    { model: Branch, as: 'branch', attributes: ['name'] },
    { model: CreditProduct, as: 'product', attributes: ['code', 'name'] },
    { model: User, as: 'officer', attributes: ['name'] },
  ];
  const range = { [Op.between]: [from, to] };
  let items; // [{ date, amount, loan }]
  if (measure === 'disbursements') {
    const loans = await Loan.findAll({ where: { ...scope, disbursementDate: range }, attributes: ['disbursementDate', 'principal'], include: loanInc });
    items = loans.map((l) => ({ date: l.disbursementDate, amount: l.principal, loan: l }));
  } else if (measure === 'collections') {
    const reps = await Repayment.findAll({ where: { reversed: false, paymentDate: range }, attributes: ['paymentDate', 'amount'], include: [{ model: Loan, as: 'loan', where: scope, attributes: ['id'], include: loanInc, required: true }] });
    items = reps.map((r) => ({ date: r.paymentDate, amount: r.amount, loan: r.loan }));
  } else if (measure === 'amount_due') {
    const due = await LoanSchedule.findAll({ where: { dueDate: range }, attributes: ['dueDate', 'principalDue', 'interestDue', 'chargesDue'], include: [{ model: Loan, as: 'loan', where: { ...scope, status: { [Op.in]: ['ACTIVE', 'CLOSED', 'WRITTEN_OFF'] } }, attributes: ['id'], include: loanInc, required: true }] });
    items = due.map((s) => ({ date: s.dueDate, amount: s.principalDue + s.interestDue + s.chargesDue, loan: s.loan }));
  } else {
    const { productId: _p, ...custScope } = scope;
    const custs = await Customer.findAll({
      where: { ...custScope, createdAt: { [Op.gte]: new Date(`${from}T00:00:00Z`), [Op.lt]: new Date(`${addDays(to, 1)}T00:00:00Z`) } },
      attributes: ['createdAt'],
      include: [{ model: Branch, as: 'branch', attributes: ['name'] }, { model: User, as: 'officer', attributes: ['name'] }],
    });
    items = custs.map((c) => ({ date: c.createdAt.toISOString().slice(0, 10), amount: 0, loan: c }));
  }
  const groupName = (l) => (splitBy === 'branch' ? l.branch?.name ?? '—' : splitBy === 'officer' ? l.officer?.name ?? 'Unassigned' : splitBy === 'product' ? l.product?.code ?? '—' : 'All');
  const series = new Map();
  for (const it of items) {
    const g = groupName(it.loan);
    if (!series.has(g)) series.set(g, new Map(keys.map((k) => [k, { count: 0, amount: 0 }])));
    const cell = series.get(g).get(bucketOf(it.date, interval));
    if (cell) {
      cell.count += 1;
      cell.amount += it.amount;
    }
  }
  const money = measure !== 'new_customers';
  return {
    measure,
    unit: money ? 'GHS' : 'customers',
    interval,
    note: interval === 'week' ? 'Each period is labelled with its Monday.' : undefined,
    periods: keys,
    series: [...series.entries()].map(([name, cells]) => ({
      name,
      ...(money && { amount: keys.map((k) => ghs(cells.get(k).amount)), totalAmount: ghs([...cells.values()].reduce((a, c) => a + c.amount, 0)) }),
      count: keys.map((k) => cells.get(k).count),
      totalCount: [...cells.values()].reduce((a, c) => a + c.count, 0),
    })),
  };
}

async function referenceData(user) {
  const scope = scopeWhere(user);
  const branchWhere = scope.branchId ? { id: scope.branchId } : {};
  const officerWhere = { role: await portfolioRoleCodes(), ...(scope.branchId && { branchId: scope.branchId }), ...(scope.officerId && { id: scope.officerId }) };
  const [branches, products, officers] = await Promise.all([
    Branch.findAll({ where: branchWhere, attributes: ['id', 'code', 'name', 'active'], order: [['name', 'ASC']] }),
    CreditProduct.findAll({ attributes: ['id', 'code', 'name', 'active'], order: [['name', 'ASC']] }),
    User.findAll({ where: officerWhere, attributes: ['id', 'name', 'branchId', 'active'], order: [['name', 'ASC']] }),
  ]);
  return {
    today: today(),
    yourAccess: companyWide(user) ? 'whole company' : `branch ${branches[0]?.name ?? user.branchId} only`,
    branches: branches.map((b) => b.get({ plain: true })),
    products: products.map((p) => p.get({ plain: true })),
    loanOfficers: officers.map((o) => o.get({ plain: true })),
    parBuckets: PAR_BUCKETS.map((b) => ({ key: b.key, label: b.label })),
  };
}

// --- Display tools: what Claude wants the CEO to see, rendered by the chat page ------------------------
const format = z.enum(['text', 'GHS', 'int', 'percent', 'date']);
const chartInput = z.object({
  kind: z.enum(['bar', 'line']).describe('line for change over time; bar for comparing branches, officers or products'),
  title: z.string().max(120),
  unit: z.enum(['GHS', 'count', 'percent']),
  categories: z.array(z.string().max(60)).min(1).max(60).describe('x-axis labels, e.g. months or branch names'),
  series: z.array(z.object({ name: z.string().max(60), values: z.array(z.number().nullable()) })).min(1).max(4),
});
const tableInput = z.object({
  title: z.string().max(120),
  columns: z.array(z.object({ label: z.string().max(40), format })).min(1).max(10),
  rows: z.array(z.array(z.union([z.string(), z.number(), z.null()]))).max(100),
});
const metricsInput = z.object({
  items: z
    .array(z.object({ label: z.string().max(40), value: z.number(), format, change: z.number().nullable().optional().describe('% change against the comparison period, if known'), note: z.string().max(60).optional() }))
    .min(1)
    .max(6),
});

const reportInput = z.object({
  report: z.enum(REPORT_KEYS),
  from: isoDate.optional(),
  to: isoDate.optional(),
  date: isoDate.optional().describe('collection-sheet only: the day (default today)'),
  branchId: idField.optional(),
  officerId: idField.optional(),
  productId: idField.optional(),
  groupBy: z.enum(['branch', 'product', 'officer']).optional(),
  minDpd: z.number().int().min(0).optional(),
  maxDpd: z.number().int().min(0).optional(),
  days: z.number().int().min(1).max(365).optional(),
  bucket: z.enum(['PAR_1_30', 'PAR_31_60', 'PAR_61_90', 'PAR_90_PLUS', 'PAR_91_180', 'PAR_180_PLUS']).optional(),
  chequeStatus: z.enum(['ISSUED', 'CLEARED', 'CANCELLED']).optional(),
  limit: z.number().int().min(1).max(100).optional().describe('max rows returned (default 30); totals always cover all rows'),
});

const reportCatalogue = REPORT_KEYS.map((k) => `- ${k}: ${REPORTS[k].description} Filters: ${REPORTS[k].filters.join(', ')}.`).join('\n');

/** name → { description, input (zod), run(user, input, ctx) } */
export const TOOLS = {
  get_reference_data: {
    description: 'Branches, credit products and loan officers (with their ids), today\'s date and the user\'s access level. Call this first when a question names a branch, product or officer, to get the id the other tools need.',
    input: z.object({}),
    run: (user) => referenceData(user),
  },
  get_overview: {
    description:
      'Management overview for a named period, with a like-for-like comparison: loans disbursed (by product and branch), collections (expected, collected, rate, on-time rate, daily or monthly series), officer performance, arrears by PAR bucket, defaulters and the largest arrears. The quickest way to answer broad "how are we doing" questions. Periods: month = this month to date; last-month; quarter = to date; year = to date.',
    input: z.object({ period: z.enum(['month', 'last-month', 'quarter', 'year']).default('month'), branchId: idField.optional() }),
    run: async (user, input) => moneyToGhs(await overview(user, input)),
  },
  run_report: {
    description: `Run one of the app's standard reports (the same figures as the Reports screen) and get its rows and totals. Money is in GHS. Available reports:\n${reportCatalogue}`,
    input: reportInput,
    run: async (user, { report, limit = 30, ...filters }) => compactReport(await runReport(report, user, filters), limit),
  },
  get_trend: {
    description:
      'Time series for questions about change over time: disbursements (principal), collections (cash received), amount_due (instalments falling due) or new_customers, per day, week or month between two dates, optionally one line per branch, product or officer.',
    input: z.object({
      measure: z.enum(['disbursements', 'collections', 'amount_due', 'new_customers']),
      from: isoDate,
      to: isoDate,
      interval: z.enum(['day', 'week', 'month']),
      splitBy: z.enum(['branch', 'product', 'officer']).optional(),
      branchId: idField.optional(),
      officerId: idField.optional(),
      productId: idField.optional(),
    }),
    run: (user, input) => trend(user, input),
  },
  present_chart: {
    display: 'chart',
    description: 'Show the user a chart under your answer. Use for trends (line) and comparisons across branches, officers or products (bar). Only chart figures you got from the data tools.',
    input: chartInput.refine((c) => c.series.every((s) => s.values.length === c.categories.length), 'Each series needs one value per category'),
  },
  present_table: {
    display: 'table',
    description: 'Show the user a table under your answer, e.g. a ranked list of officers or loans. Rows are arrays in column order. Only use figures from the data tools.',
    input: tableInput.refine((t) => t.rows.every((r) => r.length === t.columns.length), 'Each row needs one value per column'),
  },
  present_metrics: {
    display: 'metrics',
    description: 'Show up to 6 headline figures as tiles above your answer (e.g. disbursed, collected, collection rate, PAR30).',
    input: metricsInput,
  },
};

/** Tool definitions for the Messages API (JSON Schema generated from the zod schemas). */
export function toolDefinitions() {
  return Object.entries(TOOLS).map(([name, t]) => {
    const { $schema, ...schema } = z.toJSONSchema(t.input, { io: 'input', unrepresentable: 'any' });
    return { name, description: t.description, input_schema: { type: 'object', ...schema }, eager_input_streaming: true };
  });
}
