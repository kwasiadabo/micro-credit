import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { FEATURES, OFFERED_SAVINGS_KINDS } from '@mc/shared';
import { requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { assertInScope } from '../../middleware/auth.js';
import { Branch, Customer, FixedDeposit, SavingsProduct, SavingsRun, User } from '../../models/index.js';
import { closeFixedDeposit, closingQuote, collectSusu, interestPreview, openFixedDeposit, runInterest, saveProduct, susuCommission, susuSheet } from './savings.service.js';

const router = Router();
const id = z.coerce.number().int().positive();
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

// --- Products ----------------------------------------------------------------------------------------
router.get('/products', asyncHandler(async (_req, res) => ok(res, await SavingsProduct.findAll({ where: { kind: OFFERED_SAVINGS_KINDS }, order: [['kind', 'ASC'], ['name', 'ASC']] }))));
const productBody = z.object({
  code: z.string().trim().toUpperCase().max(20).optional().nullable(), // blank = made from the name
  name: z.string().trim().min(2).max(120),
  kind: z.enum(OFFERED_SAVINGS_KINDS),
  ratePct: z.coerce.number().min(0).max(100).default(0),
  minBalance: moneyInput.default(0),
  terms: optionalString(60),
  breakPenaltyPct: z.coerce.number().min(0).max(100).default(50),
  susuCommissionDays: z.coerce.number().int().min(0).max(5).default(1),
  susuCycleDays: z.coerce.number().int().min(7).max(62).default(31),
  description: optionalString(2000),
  active: z.boolean().default(true),
});
router.post('/products', requirePermission('savings.products'), validate({ body: productBody }), asyncHandler(async (req, res) => created(res, await saveProduct(req, null, req.body))));
router.put('/products/:id', requirePermission('savings.products'), validate({ params: idParam, body: productBody.partial() }), asyncHandler(async (req, res) => ok(res, await saveProduct(req, req.params.id, req.body))));

// --- Interest on savings -----------------------------------------------------------------------------
router.get('/interest/preview', requirePermission('savings.runs'), validate({ query: z.object({ period }) }), asyncHandler(async (req, res) => ok(res, await interestPreview(req.validatedQuery.period))));
router.post('/interest', requirePermission('savings.runs'), validate({ body: z.object({ period }) }), asyncHandler(async (req, res) => created(res, await runInterest(req, req.body.period))));
router.get('/runs', requirePermission('savings.runs'), asyncHandler(async (_req, res) => ok(res, await SavingsRun.findAll({ include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }], order: [['id', 'DESC']], limit: 100 }))));

// --- Fixed deposits ----------------------------------------------------------------------------------
router.get(
  '/fixed-deposits',
  validate({ query: z.object({ status: z.enum(['ACTIVE', 'PAID', 'BROKEN']).optional(), customerId: id.optional(), maturingWithin: z.coerce.number().int().min(0).max(365).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.status) where.status = q.status;
    if (q.customerId) where.customerId = q.customerId;
    if (q.maturingWithin != null) where.maturityDate = { [Op.lte]: new Date(Date.parse(`${today()}T00:00:00Z`) + q.maturingWithin * 86_400_000).toISOString().slice(0, 10) };
    ok(res, await FixedDeposit.findAll({
      where,
      include: [{ model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'branchId', 'officerId'], where: scopeWhere(req.user), required: true }, { model: SavingsProduct, as: 'product', attributes: ['id', 'name', 'breakPenaltyPct'] }, { model: Branch, as: 'branch', attributes: ['id', 'name'] }],
      order: [['status', 'ASC'], ['maturityDate', 'ASC']],
      limit: 500,
    }));
  }),
);
router.post(
  '/fixed-deposits',
  requirePermission('deposits.manage'),
  // Switched off (FEATURES.fixedDeposits): taking deposits is not allowed for a micro-credit company.
  (_req, _res, next) => next(FEATURES.fixedDeposits ? undefined : badRequest('Fixed deposits are no longer offered')),
  validate({ body: z.object({ customerId: id, productId: id, amount: positiveMoney, termMonths: z.coerce.number().int().min(1).max(120), fundedFrom: z.enum(['CASH', 'SAVINGS', 'BANK_TRANSFER', 'MOBILE_MONEY']), bankAccountId: id.optional().nullable() }) }),
  asyncHandler(async (req, res) => created(res, await openFixedDeposit(req, req.body))),
);
router.get('/fixed-deposits/:id/quote', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const fd = await FixedDeposit.findByPk(req.params.id, { include: [{ model: Customer, as: 'customer', attributes: ['id', 'branchId', 'officerId'] }] });
  if (!fd) throw notFound('Fixed deposit');
  assertInScope(req.user, fd.customer);
  ok(res, await closingQuote(fd));
}));
router.post(
  '/fixed-deposits/:id/close',
  requirePermission('deposits.manage'),
  validate({ params: idParam, body: z.object({ paidTo: z.enum(['SAVINGS', 'CASH']).default('SAVINGS'), rollover: z.boolean().default(false), termMonths: z.coerce.number().int().min(1).max(120).optional() }) }),
  asyncHandler(async (req, res) => {
    if (req.body.rollover && !FEATURES.fixedDeposits) throw badRequest('Fixed deposits are no longer offered: pay this one out instead of rolling it over');
    ok(res, await closeFixedDeposit(req, req.params.id, req.body));
  }),
);

// --- Susu --------------------------------------------------------------------------------------------
// Refused while susu is switched off (FEATURES.susu).
router.use('/susu', (_req, _res, next) => next(FEATURES.susu ? undefined : badRequest('Susu is not offered at the moment')));
router.get('/susu/sheet', requirePermission('susu.collect'), validate({ query: z.object({ agentId: id.optional() }) }), asyncHandler(async (req, res) => ok(res, await susuSheet(req, req.validatedQuery))));
router.post(
  '/susu/collect',
  requirePermission('susu.collect'),
  validate({ body: z.object({ date: isoDate.default(() => today()), clientRef: optionalString(60), items: z.array(z.object({ accountId: id, amount: positiveMoney })).min(1).max(300) }) }),
  asyncHandler(async (req, res) => {
    if (req.body.date > today()) req.body.date = today();
    created(res, await collectSusu(req, req.body));
  }),
);
router.post('/susu/commission', requirePermission('savings.runs'), asyncHandler(async (req, res) => ok(res, (await susuCommission(today(), req.user.id)) ?? { alreadyRun: true })));

export default router;
