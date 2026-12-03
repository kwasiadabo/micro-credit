import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { badRequest } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { isoDate } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { EodRun, User } from '../../models/index.js';
import { runEod } from './eod.service.js';
import { recalcFlatLoans } from '../loans/recalc.service.js';

const router = Router();

router.get('/', requirePermission('eod.run'), asyncHandler(async (_req, res) => ok(res, await EodRun.findAll({ include: [{ model: User, as: 'user', attributes: ['id', 'name'] }], order: [['runDate', 'DESC']], limit: 60 }))));

router.post(
  '/run',
  requirePermission('eod.run'),
  validate({ body: z.object({ asOf: isoDate.optional() }) }),
  asyncHandler(async (req, res) => {
    const asOf = req.body.asOf ?? today();
    if (asOf > today()) throw badRequest('End of day cannot be run for a future date');
    const run = await runEod({ asOf, userId: req.user.id });
    await audit(req, 'eod.run', 'EodRun', run.id, { asOf });
    ok(res, run);
  }),
);

/**
 * Equal instalments for running flat loans made before instalments were split evenly (one-off maintenance).
 * GET shows what would change; POST does it. Totals owed and ledger totals don't change.
 */
router.get('/recalc-flat', requirePermission('eod.run'), asyncHandler(async (_req, res) => ok(res, await recalcFlatLoans({ apply: false, log: () => {} }))));
router.post('/recalc-flat', requirePermission('eod.run'), asyncHandler(async (req, res) => {
  const out = await recalcFlatLoans({ apply: true, log: () => {}, userId: req.user.id });
  await audit(req, 'loans.recalc_flat_instalments', 'Loan', null, { changed: out.changed.map((c) => c.loanNo), skipped: out.skipped });
  ok(res, out);
}));

export default router;
