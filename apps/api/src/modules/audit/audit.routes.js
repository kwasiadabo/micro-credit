import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { isoDate } from '../../lib/schemas.js';
import { notFound } from '../../lib/errors.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { AuditLog, Customer, Role, User, sequelize } from '../../models/index.js';
import { audit } from '../../lib/audit.js';
import { sealAuditLog, verifyAuditChain } from '../../lib/audit-chain.js';
import { getSettings } from '../calendar/calendar.service.js';
import { auditWorkbook } from './audit.export.js';
import { REPORTS } from '../reports/reports.service.js';
import { CATEGORIES, actionsIn, activityName, categoryOf, describeEntries, recordMatches } from './describe.js';
import { affectedBy, customerConditions } from './affected.js';
import { findSuspicious, outOfHoursCondition } from './suspicious.js';

const REPORT_TITLES = Object.fromEntries(Object.entries(REPORTS).map(([k, r]) => [k, r.title]));
const clip = (s, n = 140) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s ?? '');
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/** Texts say where they went and what they said, in the sentence itself. */
function withTexts(r, a) {
  const m = a.messages[0];
  let { summary } = r;
  if (r.action === 'sms.send' && m) summary += `${m.phone ? ` on ${m.phone}` : ''}${m.message ? `: “${clip(m.message)}”` : ''}`;
  const broadcastText = a.broadcast?.message ?? m?.message;
  if (r.action === 'sms.broadcast' && broadcastText) summary += `: “${clip(broadcastText)}”`;
  if (r.action === 'sms.test' && (m?.phone || a.testPhone)) summary += ` to ${m?.phone ?? a.testPhone}`;
  if ((r.action === 'sms.release' || r.action === 'sms.remove') && a.messageCount) summary += ` (${plural(a.messageCount, 'text')})`;
  return summary.replace(/\b1 people\b/, '1 person');
}

/**
 * Entries in plain words, with the customers they affected and the texts they sent. A few hundred at a time:
 * each page of names is one query, and SQL Server takes at most 2,100 values in one.
 */
const describe = async (rows, { full = false } = {}) => {
  const out = [];
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const [described, affected] = await Promise.all([describeEntries(part, { reportTitles: REPORT_TITLES }), affectedBy(part.map((r) => (r.toJSON ? r.toJSON() : r)), { full })]);
    for (const r of described) {
      const a = affected.get(r.id);
      out.push({ ...r, ...a, summary: withTexts(r, a) });
    }
  }
  return out;
};

/** Filters shared by the list and the export: person, activity group, words, dates, record. */
async function whereFor(q) {
  const where = {};
  if (q.entityType) where.entityType = q.entityType;
  if (q.entityId) where.entityId = q.entityId;
  if (q.userId) where.userId = q.userId;
  if (q.ids) where.id = q.ids.split(',').map(Number);
  if (q.category) where.action = actionsIn(q.category);
  const and = [];
  if (q.q) {
    const like = { [Op.like]: `%${q.q}%` };
    and.push({ [Op.or]: [{ action: like }, { details: like }, { entityId: q.q }, ...(await recordMatches(q.q))] });
  }
  if (q.customerId) and.push({ [Op.or]: await customerConditions(q.customerId) });
  if (q.outOfHours) and.push(await outOfHoursCondition(q.from, q.to));
  if (and.length) where[Op.and] = and;
  if (q.from || q.to) where.createdAt = dayRange(q.from, q.to);
  return where;
}
const categoryParam = z.enum(CATEGORIES.map(([k]) => k)).optional();
const filterQuery = {
  entityType: z.string().max(40).optional(),
  entityId: z.string().max(40).optional(),
  userId: z.coerce.number().int().optional(),
  customerId: z.coerce.number().int().positive().optional(),
  outOfHours: z.coerce.number().int().min(1).max(1).optional(),
  ids: z.string().regex(/^\d{1,12}(,\d{1,12}){0,199}$/).optional(),
  category: categoryParam,
  q: z.string().trim().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
};
const withUser = (attributes = ['id', 'name', 'role']) => [{ model: User, as: 'user', attributes }];

const MAX_EXPORT = 100_000;
const dayRange = (from, to) => ({ ...(from && { [Op.gte]: new Date(`${from}T00:00:00Z`) }), ...(to && { [Op.lt]: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000) }) });
const csvCell = (v) => {
  const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s;
};

const router = Router();
router.get(
  '/',
  requirePermission('audit.view'),
  validate({ query: z.object({ ...pageQuery, ...filterQuery }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = await whereFor(q);
    const { rows, count } = await AuditLog.findAndCountAll({ where, include: withUser(), order: [['id', 'DESC']], ...pageOpts(q) });
    const customer = q.customerId ? await Customer.findByPk(q.customerId, { attributes: ['id', 'customerNo', 'firstName', 'lastName'] }) : null;
    ok(res, await describe(rows), { ...pageMeta(q, count), ...(customer && { customer: { id: customer.id, name: [customer.firstName, customer.lastName].filter(Boolean).join(' '), customerNo: customer.customerNo } }) });
  }),
);

/**
 * The entries that match the filters, counted: by person (and their activity groups), by activity, by group and
 * by day. Counted in the database, so a year of entries is as quick as a day.
 */
export async function auditSummary(where) {
  const [byUserAction, byDay] = await Promise.all([
    AuditLog.findAll({ where, attributes: ['userId', 'action', 'entityType', [sequelize.fn('COUNT', sequelize.col('id')), 'n']], group: ['userId', 'action', 'entityType'], raw: true }),
    AuditLog.findAll({ where, attributes: [[sequelize.literal('CAST([AuditLog].[createdAt] AS date)'), 'day'], [sequelize.fn('COUNT', sequelize.col('id')), 'n'], [sequelize.literal('COUNT(DISTINCT [AuditLog].[userId])'), 'people']], group: [sequelize.literal('CAST([AuditLog].[createdAt] AS date)')], order: [[sequelize.literal('CAST([AuditLog].[createdAt] AS date)'), 'ASC']], raw: true }),
  ]);
  const ids = [...new Set(byUserAction.map((r) => r.userId).filter(Boolean))];
  const [userList, roles] = await Promise.all([ids.length ? User.findAll({ where: { id: ids }, attributes: ['id', 'name', 'role', 'active'] }) : [], Role.findAll({ attributes: ['code', 'name'] })]);
  const users = new Map(userList.map((u) => [u.id, u]));
  const roleName = new Map(roles.map((r) => [r.code, r.name]));
  const label = Object.fromEntries(CATEGORIES);
  const person = new Map();
  const activity = new Map();
  const group = new Map();
  let total = 0;
  for (const r of byUserAction) {
    const n = Number(r.n);
    total += n;
    const cat = categoryOf(r.action);
    const key = r.userId ?? 0;
    const u = users.get(r.userId);
    const p = person.get(key) ?? { userId: r.userId ?? null, who: u ? `${u.name}${u.active ? '' : ' (left)'}` : r.userId ? `User #${r.userId}` : r.action === 'auth.login_failed' ? 'Someone (failed sign-in)' : 'SikaDesk (automatic)', role: u ? roleName.get(u.role) ?? u.role : null, entries: 0, byCategory: {} };
    p.entries += n;
    p.byCategory[cat] = (p.byCategory[cat] ?? 0) + n;
    person.set(key, p);
    const a = activity.get(r.action) ?? { action: r.action, category: cat, categoryLabel: label[cat] ?? 'Other', entries: 0, people: new Set(), types: new Map() };
    a.entries += n;
    if (r.userId) a.people.add(r.userId);
    a.types.set(r.entityType, (a.types.get(r.entityType) ?? 0) + n);
    activity.set(r.action, a);
    const g = group.get(cat) ?? { category: cat, label: label[cat] ?? 'Other', entries: 0, people: new Set() };
    g.entries += n;
    if (r.userId) g.people.add(r.userId);
    group.set(cat, g);
  }
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    entries: total,
    people: [...person.values()].filter((p) => p.userId).length,
    byPerson: [...person.values()].sort((a, b) => b.entries - a.entries),
    byActivity: [...activity.values()].map(({ people: ps, types, ...a }) => ({ ...a, name: activityName(a.action, top(types)), people: ps.size })).sort((a, b) => b.entries - a.entries),
    byCategory: CATEGORIES.map(([k]) => group.get(k)).filter(Boolean).map(({ people: ps, ...g }) => ({ ...g, people: ps.size })),
    byDay: byDay.map((d) => ({ day: (d.day instanceof Date ? d.day.toISOString() : String(d.day)).slice(0, 10), entries: Number(d.n), people: Number(d.people) })),
    categories: CATEGORIES.map(([value, lbl]) => ({ value, label: lbl })),
  };
}

/** Patterns worth a closer look in a period (last 30 days unless From and To are given). Suggestions, not proof. */
router.get(
  '/suspicious',
  requirePermission('audit.view'),
  validate({ query: z.object({ from: isoDate.optional(), to: isoDate.optional(), userId: z.coerce.number().int().optional() }).refine((q) => !q.from || !q.to || (new Date(q.to) - new Date(q.from)) / 86_400_000 <= 366, { message: 'Choose at most a year' }) }),
  asyncHandler(async (req, res) => {
    ok(res, await findSuspicious(req.validatedQuery));
  }),
);

router.get(
  '/summary',
  requirePermission('audit.view'),
  validate({ query: z.object(filterQuery) }),
  asyncHandler(async (req, res) => {
    ok(res, await auditSummary(await whereFor(req.validatedQuery)));
  }),
);

/** What the filters offer: the activity groups, and everyone who appears in the log. */
router.get(
  '/filters',
  requirePermission('audit.view'),
  asyncHandler(async (_req, res) => {
    const ids = (await AuditLog.findAll({ attributes: ['userId'], where: { userId: { [Op.ne]: null } }, group: ['userId'], raw: true })).map((r) => r.userId);
    const people = ids.length ? await User.findAll({ where: { id: ids }, attributes: ['id', 'name', 'active'], order: [['name', 'ASC']] }) : [];
    ok(res, { categories: CATEGORIES.map(([value, label]) => ({ value, label })), people: people.map((u) => ({ value: u.id, label: u.active ? u.name : `${u.name} (left)` })) });
  }),
);

/** Seal what is waiting, then recompute the whole chain: has any sealed entry been changed or removed? */
router.get(
  '/verify',
  requirePermission('audit.view'),
  asyncHandler(async (req, res) => {
    const sealedNow = await sealAuditLog();
    const result = await verifyAuditChain();
    await audit(req, 'audit.verify', 'AuditLog', null, { ok: result.ok, entries: result.entries, brokenAt: result.brokenAt?.chainNo });
    ok(res, { ...result, sealedNow, checkedAt: new Date() });
  }),
);

/** The audit trail for a period as CSV or Excel, with each entry's chain number and hash. */
router.get(
  '/export',
  requirePermission('audit.view'),
  validate({ query: z.object({ ...filterQuery, from: isoDate, to: isoDate, format: z.enum(['csv', 'xlsx']).default('csv') }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    await sealAuditLog();
    const where = await whereFor(q);
    const rows = await describe(await AuditLog.findAll({ where, include: withUser(['id', 'name', 'email', 'role']), order: [['id', 'ASC']], limit: MAX_EXPORT }), { full: true });
    await audit(req, 'audit.export', 'AuditLog', null, { from: q.from, to: q.to, format: q.format, entries: rows.length });
    const settings = await getSettings();
    const book = auditWorkbook(rows, await auditSummary(where), { companyName: settings.companyName, filters: await filtersText(q) });
    const name = `audit-log-${q.from}-to-${q.to}`;
    if (q.format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
      await book.xlsx(res);
      return res.end();
    }
    const { columns, data } = book.entries;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
    res.send(`\ufeff${[columns.map((c) => csvCell(c.label)).join(','), ...data.map((d) => columns.map((c) => csvCell(c.csv ? c.csv(d[c.key]) : d[c.key])).join(','))].join('\r\n')}\r\n`);
  }),
);

/** The filters in words, for the top of the export. */
async function filtersText(q) {
  const parts = [`From ${q.from} to ${q.to}`];
  if (q.userId) parts.push(`Person: ${(await User.findByPk(q.userId, { attributes: ['name'] }))?.name ?? `#${q.userId}`}`);
  if (q.customerId) {
    const c = await Customer.findByPk(q.customerId, { attributes: ['customerNo', 'firstName', 'lastName'] });
    parts.push(`Customer: ${c ? `${[c.firstName, c.lastName].filter(Boolean).join(' ')} (${c.customerNo})` : `#${q.customerId}`}`);
  }
  if (q.category) parts.push(`Activity: ${Object.fromEntries(CATEGORIES)[q.category]}`);
  if (q.q) parts.push(`Search: ${q.q}`);
  return parts.join('  ·  ');
}

/** One entry in full: every customer it affected and every text it sent. */
router.get(
  '/:id(\\d+)',
  requirePermission('audit.view'),
  asyncHandler(async (req, res) => {
    const row = await AuditLog.findByPk(req.params.id, { include: withUser() });
    if (!row) throw notFound('Audit entry');
    ok(res, (await describe([row], { full: true }))[0]);
  }),
);

export default router;
