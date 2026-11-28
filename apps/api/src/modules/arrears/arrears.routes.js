import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { arrearsList } from './arrears.service.js';

const router = Router();
const id = z.coerce.number().int().positive().optional();

router.get(
  '/',
  requirePermission('reports.view'),
  validate({
    query: z.object({
      branchId: id,
      officerId: id,
      productId: id,
      minDpd: z.coerce.number().int().min(0).optional(),
      maxDpd: z.coerce.number().int().min(0).optional(),
      bucket: z.enum(['PAR_1_30', 'PAR_31_60', 'PAR_61_90', 'PAR_90_PLUS']).optional(),
    }),
  }),
  asyncHandler(async (req, res) => ok(res, await arrearsList(req.user, req.validatedQuery))),
);

export default router;
