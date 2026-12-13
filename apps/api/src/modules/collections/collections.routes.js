import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { badRequest } from '../../lib/errors.js';
import { isoDate, moneyInput, optionalString } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { pageMeta, pageQuery } from '../../lib/pagination.js';
import { ACCOUNT_METHODS, accountDetail, accountHistory, dayAccounts, takeAccount } from './accounts.service.js';
import { todaysCollections } from './today.service.js';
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

// --- Daily accounts: the money each loan officer hands over, against what was recorded -------------------------
const officerParam = z.object({ officerId: z.coerce.number().int().positive() });
const pastDate = isoDate.refine((d) => d <= today(), 'Choose today or an earlier date');
const canTake = requirePermission('collections.account');

router.get('/today', canTake, validate({ query: z.object({ date: pastDate.optional(), branchId: id, officerId: id }) }), asyncHandler(async (req, res) => ok(res, await todaysCollections(req.user, req.validatedQuery))));

router.get('/accounts', canTake, validate({ query: z.object({ date: pastDate.optional(), branchId: id, officerId: id }) }), asyncHandler(async (req, res) => ok(res, await dayAccounts(req.user, req.validatedQuery))));

router.get(
  '/accounts/history',
  canTake,
  validate({ query: z.object({ ...pageQuery, branchId: id, officerId: id, from: isoDate.optional(), to: isoDate.optional(), differences: z.enum(['true']).optional() }) }),
  asyncHandler(async (req, res) => {
    const { rows, count } = await accountHistory(req.user, req.validatedQuery);
    ok(res, rows, pageMeta(req.validatedQuery, count));
  }),
);

router.get('/accounts/:officerId', canTake, validate({ params: officerParam, query: z.object({ date: pastDate.optional() }) }), asyncHandler(async (req, res) => ok(res, await accountDetail(req.user, req.params.officerId, req.validatedQuery.date))));

router.put(
  '/accounts/:officerId',
  canTake,
  validate({
    params: officerParam,
    body: z.object({
      date: pastDate,
      declared: z.object(Object.fromEntries(ACCOUNT_METHODS.map((m) => [m, moneyInput.default(0)]))),
      include: z.array(z.number().int().positive()).max(500).optional(),
      recordedSeen: z.number().int().min(0), // pesewas: the recorded total on the screen, so nobody signs off figures they haven't seen
      notes: optionalString(500),
    }),
  }),
  asyncHandler(async (req, res) => ok(res, await takeAccount(req, req.params.officerId, req.body))),
);

export default router;
