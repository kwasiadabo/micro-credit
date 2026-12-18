import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { badRequest } from '../../lib/errors.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { pageMeta, pageQuery } from '../../lib/pagination.js';
import { ACCOUNT_METHODS, accountDetail, accountHistory, blockingDay, dayAccounts, missedAccounts, takeAccount, unaccountedDays } from './accounts.service.js';
import { RECOVERY_METHODS, listShortages, recordRecovery, setFromPay, shortageDetail, waiveShortage } from './shortages.service.js';
import { REFUND_METHODS, decideKeep, listOverages, overageDetail, refundOverage, requestKeep } from './overages.service.js';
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

// Days loan officers took money that nobody has taken an account for (the dashboard warning and Missed days).
router.get('/accounts/missing', canTake, validate({ query: z.object({ branchId: id, officerId: id }) }), asyncHandler(async (req, res) => ok(res, await missedAccounts(req.user, req.validatedQuery))));

// A loan officer's own position: days still to account for, and whether they are stopped from collecting.
router.get('/accounts/mine', asyncHandler(async (req, res) => {
  const open = await unaccountedDays({ officerIds: [req.user.id], to: today() });
  ok(res, { open: open.map(({ phone, ...r }) => r), blockedBy: await blockingDay(req.user) });
}));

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

// --- Shortage register: short daily accounts are money the officer owes ------------------------------------------
router.get(
  '/shortages',
  canTake,
  validate({ query: z.object({ ...pageQuery, branchId: id, officerId: id, status: z.enum(['OWED', 'OPEN', 'IN_PAYROLL', 'CLEARED', 'WAIVED']).optional(), from: isoDate.optional(), to: isoDate.optional() }) }),
  asyncHandler(async (req, res) => {
    const { rows, count, ...rest } = await listShortages(req.user, req.validatedQuery);
    ok(res, { rows, ...rest }, pageMeta(req.validatedQuery, count));
  }),
);
router.get('/shortages/:id', canTake, validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await shortageDetail(req.user, req.params.id))));
router.post(
  '/shortages/:id/recover',
  canTake,
  validate({ params: idParam, body: z.object({ amount: positiveMoney, method: z.enum(RECOVERY_METHODS), date: pastDate.optional(), reference: optionalString(100), bankAccountId: z.number().int().positive().optional().nullable(), notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => ok(res, await recordRecovery(req, req.params.id, req.body))),
);
router.post('/shortages/:id/waive', canTake, validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5, 'Give the reason').max(500) }) }), asyncHandler(async (req, res) => ok(res, await waiveShortage(req, req.params.id, req.body))));
router.put('/shortages/:id/from-pay', canTake, validate({ params: idParam, body: z.object({ fromPay: z.boolean() }) }), asyncHandler(async (req, res) => ok(res, await setFromPay(req, req.params.id, req.body))));

// --- Overage register: more handed over than recorded, until accounted for, refunded or kept --------------------
router.get(
  '/overages',
  canTake,
  validate({ query: z.object({ ...pageQuery, branchId: id, officerId: id, status: z.enum(['UNRESOLVED', 'OPEN', 'KEEP_PENDING', 'CLEARED', 'REFUNDED', 'KEPT']).optional(), from: isoDate.optional(), to: isoDate.optional() }) }),
  asyncHandler(async (req, res) => {
    const { rows, count, ...rest } = await listOverages(req.user, req.validatedQuery);
    ok(res, { rows, ...rest }, pageMeta(req.validatedQuery, count));
  }),
);
router.get('/overages/:id', canTake, validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await overageDetail(req.user, req.params.id))));
router.post(
  '/overages/:id/refund',
  canTake,
  validate({ params: idParam, body: z.object({ amount: positiveMoney, method: z.enum(REFUND_METHODS), date: pastDate.optional(), reference: optionalString(100), bankAccountId: z.number().int().positive().optional().nullable(), notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => ok(res, await refundOverage(req, req.params.id, req.body))),
);
router.post('/overages/:id/keep', canTake, validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5, 'Give the reason').max(500) }) }), asyncHandler(async (req, res) => ok(res, await requestKeep(req, req.params.id, req.body))));
router.post('/overages/:id/keep/decide', canTake, validate({ params: idParam, body: z.object({ approve: z.boolean(), notes: optionalString(500) }) }), asyncHandler(async (req, res) => ok(res, await decideKeep(req, req.params.id, req.body))));

export default router;
