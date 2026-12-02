import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { idParam, isoDate } from '../../lib/schemas.js';
import { badRequest } from '../../lib/errors.js';
import { payInvoice, raiseInvoice, vendorStatus } from './vendor.service.js';

const router = Router();
router.use(requirePermission('vendor.billing'));

router.get('/', asyncHandler(async (_req, res) => ok(res, await vendorStatus())));
/** Raise a past month's bill now (normally done on the 1st by the worker). */
router.post('/bills', requirePermission('vendor.pay'), validate({ body: z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM') }) }), asyncHandler(async (req, res) => {
  const current = new Date().toISOString().slice(0, 7);
  if (req.body.period >= current) throw badRequest('A month is billed once it is over');
  ok(res, await raiseInvoice(req.body.period));
}));
router.post(
  '/bills/:id/pay',
  requirePermission('vendor.pay'),
  validate({ params: idParam, body: z.object({ momoReference: z.string().trim().min(4).max(80), paidDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await payInvoice(req, req.params.id, req.body))),
);

export default router;
