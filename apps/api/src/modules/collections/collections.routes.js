import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { badRequest } from '../../lib/errors.js';
import { isoDate } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { collectionSheet } from './collections.service.js';

const router = Router();
const id = z.coerce.number().int().positive().optional();

router.get(
  '/',
  requirePermission('reports.view'),
  validate({ query: z.object({ date: isoDate.optional(), branchId: id, officerId: id, productId: id }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    if (q.date && q.date > today()) throw badRequest('Choose today or an earlier date; use the Upcoming dues report for future days');
    ok(res, await collectionSheet(req.user, q));
  }),
);

export default router;
