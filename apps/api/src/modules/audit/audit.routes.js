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
  validate({ query: z.object({ ...pageQuery, entityType: z.string().max(40).optional(), entityId: z.string().max(40).optional(), userId: z.coerce.number().int().optional(), from: isoDate.optional(), to: isoDate.optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.entityType) where.entityType = q.entityType;
    if (q.entityId) where.entityId = q.entityId;
    if (q.userId) where.userId = q.userId;
    if (q.q) where.action = { [Op.like]: `%${q.q}%` };
    if (q.from || q.to) where.createdAt = dayRange(q.from, q.to);
    const { rows, count } = await AuditLog.findAndCountAll({ where, include: [{ model: User, as: 'user', attributes: ['id', 'name'] }], order: [['id', 'DESC']], ...pageOpts(q) });
    ok(res, rows, pageMeta(q, count));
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
  validate({ query: z.object({ from: isoDate, to: isoDate, format: z.enum(['csv', 'xlsx']).default('csv'), entityType: z.string().max(40).optional(), userId: z.coerce.number().int().optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    await sealAuditLog();
    const where = { createdAt: dayRange(q.from, q.to), ...(q.entityType && { entityType: q.entityType }), ...(q.userId && { userId: q.userId }) };
    const rows = await AuditLog.findAll({ where, include: [{ model: User, as: 'user', attributes: ['name', 'email'] }], order: [['id', 'ASC']], limit: MAX_EXPORT });
    await audit(req, 'audit.export', 'AuditLog', null, { from: q.from, to: q.to, format: q.format, entries: rows.length });
    const columns = [
      { key: 'id', label: 'Entry', type: 'int' },
      { key: 'at', label: 'Date and time (UTC)', type: 'text' },
      { key: 'user', label: 'User', type: 'text' },
      { key: 'action', label: 'Action', type: 'text' },
      { key: 'entityType', label: 'Record type', type: 'text' },
      { key: 'entityId', label: 'Record', type: 'text' },
      { key: 'details', label: 'Details', type: 'text', width: 4 },
      { key: 'ip', label: 'IP address', type: 'text' },
      { key: 'device', label: 'Device', type: 'text' },
      { key: 'chainNo', label: 'Chain no.', type: 'int' },
      { key: 'hash', label: 'Hash', type: 'text' },
    ];
    const data = rows.map((r) => ({
      id: r.id, at: r.createdAt.toISOString(), user: r.user ? `${r.user.name} <${r.user.email}>` : 'System', action: r.action, entityType: r.entityType, entityId: r.entityId ?? '',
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
