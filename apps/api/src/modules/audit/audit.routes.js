import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { isoDate } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { AuditLog, User } from '../../models/index.js';
import { audit } from '../../lib/audit.js';
import { sealAuditLog, verifyAuditChain } from '../../lib/audit-chain.js';
import { getSettings } from '../calendar/calendar.service.js';
import { reportXlsx } from '../reports/export.js';
import { REPORTS } from '../reports/reports.service.js';
import { CATEGORIES, actionsIn, describeEntries, recordMatches } from './describe.js';

const REPORT_TITLES = Object.fromEntries(Object.entries(REPORTS).map(([k, r]) => [k, r.title]));
const describe = async (rows) => {
  // A few hundred at a time: each page of names is one query, and SQL Server takes at most 2,100 values in one.
  const out = [];
  for (let i = 0; i < rows.length; i += 500) out.push(...(await describeEntries(rows.slice(i, i + 500), { reportTitles: REPORT_TITLES })));
  return out;
};

/** Filters shared by the list and the export: person, activity group, words, dates, record. */
async function whereFor(q) {
  const where = {};
  if (q.entityType) where.entityType = q.entityType;
  if (q.entityId) where.entityId = q.entityId;
  if (q.userId) where.userId = q.userId;
  if (q.category) where.action = actionsIn(q.category);
  if (q.q) {
    const like = { [Op.like]: `%${q.q}%` };
    where[Op.or] = [{ action: like }, { details: like }, { entityId: q.q }, ...(await recordMatches(q.q))];
  }
  if (q.from || q.to) where.createdAt = dayRange(q.from, q.to);
  return where;
}
const categoryParam = z.enum(CATEGORIES.map(([k]) => k)).optional();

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
  validate({ query: z.object({ ...pageQuery, entityType: z.string().max(40).optional(), entityId: z.string().max(40).optional(), userId: z.coerce.number().int().optional(), category: categoryParam, from: isoDate.optional(), to: isoDate.optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = await whereFor(q);
    const { rows, count } = await AuditLog.findAndCountAll({ where, include: [{ model: User, as: 'user', attributes: ['id', 'name', 'role'] }], order: [['id', 'DESC']], ...pageOpts(q) });
    ok(res, await describe(rows), pageMeta(q, count));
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
  validate({ query: z.object({ from: isoDate, to: isoDate, format: z.enum(['csv', 'xlsx']).default('csv'), entityType: z.string().max(40).optional(), userId: z.coerce.number().int().optional(), category: categoryParam, q: z.string().trim().max(100).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    await sealAuditLog();
    const where = await whereFor(q);
    const rows = await describe(await AuditLog.findAll({ where, include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email', 'role'] }], order: [['id', 'ASC']], limit: MAX_EXPORT }));
    await audit(req, 'audit.export', 'AuditLog', null, { from: q.from, to: q.to, format: q.format, entries: rows.length });
    const columns = [
      { key: 'id', label: 'Entry', type: 'int' },
      { key: 'at', label: 'Date and time (UTC)', type: 'text' },
      { key: 'user', label: 'User', type: 'text' },
      { key: 'summary', label: 'What happened', type: 'text', width: 4 },
      { key: 'activity', label: 'Activity', type: 'text' },
      { key: 'about', label: 'Details', type: 'text', width: 4 },
      { key: 'action', label: 'Action code', type: 'text' },
      { key: 'entityType', label: 'Record type', type: 'text' },
      { key: 'entityId', label: 'Record', type: 'text' },
      { key: 'details', label: 'Details as recorded', type: 'text', width: 4 },
      { key: 'ip', label: 'IP address', type: 'text' },
      { key: 'device', label: 'Device', type: 'text' },
      { key: 'chainNo', label: 'Chain no.', type: 'int' },
      { key: 'hash', label: 'Hash', type: 'text' },
    ];
    const data = rows.map((r) => ({
      id: r.id, at: new Date(r.createdAt).toISOString(), user: r.user ? `${r.user.name} <${r.user.email}>` : 'System', summary: r.summary, activity: r.categoryLabel, about: r.lines.map(([k, v]) => `${k}: ${v}`).join('; '), action: r.action, entityType: r.entityType, entityId: r.entityId ?? '',
      details: r.details == null ? '' : JSON.stringify(r.details), ip: r.ip ?? '', device: r.device ?? '', chainNo: r.chainNo, hash: r.hash ?? '',
    }));
    const name = `audit-log-${q.from}-to-${q.to}`;
    if (q.format === 'xlsx') {
      const settings = await getSettings();
      return reportXlsx(res, { key: name, title: 'Audit log', columns, rows: data }, { companyName: settings.companyName, filtersText: `from: ${q.from}  ·  to: ${q.to}` });
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
    res.send(`\ufeff${[columns.map((c) => csvCell(c.label)).join(','), ...data.map((d) => columns.map((c) => csvCell(d[c.key])).join(','))].join('\r\n')}\r\n`);
  }),
);

export default router;
