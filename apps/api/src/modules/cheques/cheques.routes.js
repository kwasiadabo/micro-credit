import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { CHEQUE_STATUSES } from '@mc/shared';
import { requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { idParam, isoDate, optionalString } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { Branch, CompanyBankAccount, Customer, DisbursementCheque, Loan, User } from '../../models/index.js';
import { cancelCheque, clearCheques } from './cheques.service.js';

const router = Router();

export const replacementBody = z.object({
  bankAccountId: z.coerce.number().int().positive().optional().nullable(),
  number: z.string().trim().min(1, 'Cheque number is required').max(30),
  date: isoDate.optional(),
  payeeName: optionalString(150),
  // Which cancelled cheque this replaces, when a loan was paid with several (default: the last one not yet replaced).
  replacesChequeId: z.coerce.number().int().positive().optional().nullable(),
});

router.get(
  '/',
  validate({
    query: z.object({
      ...pageQuery,
      status: z.enum(CHEQUE_STATUSES).optional(),
      bankAccountId: z.coerce.number().int().positive().optional(),
      from: isoDate.optional(),
      to: isoDate.optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.status) where.status = q.status;
    if (q.bankAccountId) where.bankAccountId = q.bankAccountId;
    if (q.from || q.to) where.chequeDate = { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) };
    if (q.q) {
      const like = { [Op.like]: `%${q.q}%` };
      where[Op.or] = [{ chequeNumber: like }, { payeeName: like }, { '$loan.loanNo$': like }];
    }
    const { rows, count } = await DisbursementCheque.findAndCountAll({
      where,
      include: [
        {
          model: Loan,
          as: 'loan',
          attributes: ['id', 'loanNo', 'branchId', 'officerId', 'customerId'],
          where: scopeWhere(req.user),
          required: true,
          include: [
            { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName'] },
            { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          ],
        },
        { model: CompanyBankAccount, as: 'bankAccount' },
        { model: User, as: 'issuer', attributes: ['id', 'name'] },
        { model: User, as: 'statusUser', attributes: ['id', 'name'] },
        { model: DisbursementCheque, as: 'replaces', attributes: ['id', 'chequeNumber'] },
      ],
      order: [['chequeDate', 'DESC'], ['id', 'DESC']],
      subQuery: false,
      ...pageOpts(q),
    });
    // Totals per status for the register header (same filters, ignoring the status filter).
    const totals = {};
    for (const s of CHEQUE_STATUSES) totals[s] = { count: 0, amount: 0 };
    const all = await DisbursementCheque.findAll({
      where: { ...where, status: { [Op.in]: CHEQUE_STATUSES } },
      attributes: ['status', 'amount'],
      include: [{ model: Loan, as: 'loan', attributes: [], where: scopeWhere(req.user), required: true }],
    });
    for (const c of all) {
      totals[c.status].count += 1;
      totals[c.status].amount += c.amount;
    }
    ok(res, rows, { ...pageMeta(q, count), totals });
  }),
);

router.post(
  '/clear',
  requirePermission('cheques.clear'),
  validate({ body: z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(200), clearedDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await clearCheques(req, req.body.ids, req.body))),
);

router.post(
  '/:id/clear',
  requirePermission('cheques.clear'),
  validate({ params: idParam, body: z.object({ clearedDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, (await clearCheques(req, [req.params.id], req.body))[0])),
);

router.post(
  '/:id/cancel',
  requirePermission('cheques.cancel'),
  validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(255), cancelledDate: isoDate.optional(), replacement: replacementBody.optional().nullable() }) }),
  asyncHandler(async (req, res) => ok(res, await cancelCheque(req, req.params.id, req.body))),
);

export default router;
