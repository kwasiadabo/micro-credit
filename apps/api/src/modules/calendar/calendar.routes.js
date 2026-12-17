import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { generateDueDates, isBusinessDay, nextBusinessDay } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { idParam, isoDate, moneyInput, optionalString } from '../../lib/schemas.js';
import { Holiday } from '../../models/index.js';
import { getSettings, loadCalendar } from './calendar.service.js';

const router = Router();

router.get('/settings', asyncHandler(async (_req, res) => {
  const s = (await getSettings()).get({ plain: true });
  delete s.softwareSupportFee; // no longer used: the software vendor bills a monthly price band
  ok(res, s);
}));

router.put(
  '/settings',
  requirePermission('calendar.manage'),
  validate({
    body: z.object({
      companyName: z.string().trim().min(2).max(150).optional(),
      weekendDays: z.array(z.number().int().min(0).max(6)).max(6).optional(),
      shiftRule: z.enum(['NEXT', 'PREVIOUS']).optional(),
      daysInYear: z.union([z.literal(360), z.literal(365)]).optional(),
      address: optionalString(255),
      phone: optionalString(40),
      email: optionalString(150),
      // Paid by every applicant before approval. Collateral %: per product.
      registrationFee: moneyInput.optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const data = { ...req.body };
    if (data.weekendDays) data.weekendDays = [...new Set(data.weekendDays)].sort().join(',');
    const changed = changes(settings, data);
    await settings.update(data);
    await audit(req, 'settings.update', 'Setting', 1, { changes: changed });
    ok(res, settings);
  }),
);

router.get(
  '/holidays',
  validate({ query: z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() }) }),
  asyncHandler(async (req, res) => {
    const { year } = req.validatedQuery;
    const where = year ? { [Op.or]: [{ recurring: true }, { date: { [Op.between]: [`${year}-01-01`, `${year}-12-31`] } }] } : {};
    ok(res, await Holiday.findAll({ where, order: [['date', 'ASC']] }));
  }),
);

const holidayBody = z.object({ date: isoDate, name: z.string().trim().min(2).max(120), recurring: z.boolean().default(false), greet: z.boolean().optional(), greeting: z.string().trim().max(480).optional().nullable().transform((v) => v || null) });

router.post(
  '/holidays',
  requirePermission('calendar.manage'),
  validate({ body: holidayBody }),
  asyncHandler(async (req, res) => {
    const h = await Holiday.create(req.body);
    await audit(req, 'holiday.create', 'Holiday', h.id, req.body);
    created(res, h);
  }),
);

router.put(
  '/holidays/:id',
  requirePermission('calendar.manage'),
  validate({ params: idParam, body: holidayBody.partial() }),
  asyncHandler(async (req, res) => {
    const h = await Holiday.findByPk(req.params.id);
    if (!h) throw notFound('Holiday');
    const changed = changes(h, req.body);
    await h.update(req.body);
    await audit(req, 'holiday.update', 'Holiday', h.id, { changes: changed });
    ok(res, h);
  }),
);

router.delete(
  '/holidays/:id',
  requirePermission('calendar.manage'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const h = await Holiday.findByPk(req.params.id);
    if (!h) throw notFound('Holiday');
    await h.destroy();
    await audit(req, 'holiday.delete', 'Holiday', h.id, { date: h.date, name: h.name });
    ok(res, { deleted: true });
  }),
);

/** Quick check used by the UI: is a date a business day, and what would a schedule look like. */
router.get(
  '/check',
  validate({ query: z.object({ date: isoDate, frequency: z.enum(['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY']).optional(), count: z.coerce.number().int().min(1).max(60).default(1) }) }),
  asyncHandler(async (req, res) => {
    const cal = await loadCalendar();
    const { date, frequency, count } = req.validatedQuery;
    ok(res, {
      date,
      isBusinessDay: isBusinessDay(date, cal),
      nextBusinessDay: nextBusinessDay(date, cal),
      dates: frequency ? generateDueDates(date, frequency, count, cal) : undefined,
    });
  }),
);

export default router;
