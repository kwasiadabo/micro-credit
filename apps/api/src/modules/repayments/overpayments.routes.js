/** Overpayments held for customers: list, record, refund, move to savings. */
import { Router } from 'express';
import { z } from 'zod';
import { PAYMENT_METHODS } from '@mc/shared';
import { requireAnyPermission, requirePermission, assertInScope } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { idParam, isoDate, optionalString, positiveMoney } from '../../lib/schemas.js';
import { sequelize, Customer } from '../../models/index.js';
import { holdOverpayment, listOverpayments, overpaymentToSavings, refundOverpayment } from './overpayments.service.js';

const router = Router();
const id = z.coerce.number().int().positive();
const RECEIVED = PAYMENT_METHODS.filter((m) => ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE'].includes(m));

router.get(
  '/',
  requireAnyPermission(['repayments.post', 'refunds.manage']),
  validate({ query: z.object({ status: z.enum(['HELD', 'REFUNDED', 'TO_SAVINGS']).optional(), customerId: id.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await listOverpayments(req, req.validatedQuery))),
);

/** Record money a customer paid beyond what they owed, found later (e.g. a bank transfer matched afterwards). */
router.post(
  '/',
  requirePermission('repayments.post'),
  validate({ body: z.object({ customerId: id, amount: positiveMoney, method: z.enum(RECEIVED), bankAccountId: id.optional().nullable(), reference: optionalString(100), receivedDate: isoDate.optional(), notes: z.string().trim().min(5, 'Say where the money came from').max(500) }) }),
  asyncHandler(async (req, res) => {
    const o = await sequelize.transaction(async (transaction) => {
      const customer = await Customer.findByPk(req.body.customerId, { transaction });
      if (!customer) throw notFound('Customer');
      assertInScope(req.user, customer, { officerField: null });
      return holdOverpayment(req, { ...req.body, customer, source: 'OTHER' }, transaction);
    });
    created(res, o);
  }),
);

router.post(
  '/:id/refund',
  requirePermission('refunds.manage'),
  validate({ params: idParam, body: z.object({ method: z.enum(RECEIVED), bankAccountId: id.optional().nullable(), reference: optionalString(100), notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => ok(res, await refundOverpayment(req, req.params.id, req.body))),
);
router.post(
  '/:id/to-savings',
  requirePermission('refunds.manage'),
  validate({ params: idParam, body: z.object({ notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => ok(res, await overpaymentToSavings(req, req.params.id, req.body))),
);

export default router;
