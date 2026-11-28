import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { isoDate } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { AuditLog, User } from '../../models/index.js';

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
    if (q.from || q.to) where.createdAt = { ...(q.from && { [Op.gte]: new Date(`${q.from}T00:00:00Z`) }), ...(q.to && { [Op.lt]: new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86_400_000) }) };
    const { rows, count } = await AuditLog.findAndCountAll({ where, include: [{ model: User, as: 'user', attributes: ['id', 'name'] }], order: [['id', 'DESC']], ...pageOpts(q) });
    ok(res, rows, pageMeta(q, count));
  }),
);
export default router;
