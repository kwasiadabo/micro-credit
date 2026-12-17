/** Reversals, restructures and write-offs waiting for a second person: list, approve, reject, withdraw. */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { idParam, optionalString } from '../../lib/schemas.js';
import { approveRequest, closeRequest, listRequests } from './requests.service.js';

const router = Router();
const id = z.coerce.number().int().positive();

router.get(
  '/',
  validate({ query: z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL']).default('PENDING'), loanId: id.optional(), groupLoanId: id.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await listRequests(req, req.validatedQuery))),
);
router.post('/:id/approve', validate({ params: idParam, body: z.object({ notes: optionalString(500) }) }), asyncHandler(async (req, res) => ok(res, await approveRequest(req, req.params.id, req.body))));
router.post('/:id/reject', validate({ params: idParam, body: z.object({ notes: z.string().trim().min(3).max(500) }) }), asyncHandler(async (req, res) => ok(res, await closeRequest(req, req.params.id, req.body))));
router.post('/:id/cancel', validate({ params: idParam, body: z.object({ notes: optionalString(500) }) }), asyncHandler(async (req, res) => ok(res, await closeRequest(req, req.params.id, { ...req.body, cancel: true }))));

export default router;
