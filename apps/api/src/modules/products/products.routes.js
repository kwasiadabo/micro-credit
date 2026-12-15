import { Router } from 'express';
import { z } from 'zod';
import {
  GRACE_LIMITS, GRACE_UNITS, CHARGE_CALC_TYPES, CHARGE_TIMINGS, COMPONENTS, FREQUENCIES, INTEREST_METHODS, PENALTY_MODES, RATE_BASES, PROCESSING_FEE, companyFeeChargeProblem, isProcessingFee } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { idParam, moneyInput, optionalString, rateInput } from '../../lib/schemas.js';
import { chargeCodes, codeFor } from '../../lib/codes.js';
import { sequelize, CreditProduct, ProductCharge } from '../../models/index.js';

const router = Router();
const include = [{ model: ProductCharge, as: 'charges', required: false, where: { active: true } }];

const chargeBody = z
  .object({
    code: z.string().trim().toUpperCase().max(20).optional().nullable(), // blank = made from the charge name
    name: z.string().trim().min(2).max(120),
    calcType: z.enum(CHARGE_CALC_TYPES),
    amount: moneyInput.optional().default(0),
    ratePct: rateInput.optional().nullable(),
    timing: z.enum(CHARGE_TIMINGS),
  })
  .refine((c) => (c.calcType === 'FIXED' ? c.amount > 0 : Number(c.ratePct) > 0), {
    message: 'Fixed charges need an amount; percentage charges need a rate',
  })
  // Registration and software support fees come from the company settings, never from a product.
  .superRefine((c, ctx) => {
    const problem = companyFeeChargeProblem(c.name);
    if (problem) ctx.addIssue({ code: 'custom', path: ['name'], message: problem });
    if (isProcessingFee(c) && c.timing !== PROCESSING_FEE.timing) ctx.addIssue({ code: 'custom', path: ['timing'], message: 'The processing fee is deducted from the amount disbursed' });
  });

const productBody = z.object({
  code: z.string().trim().toUpperCase().max(20).optional().nullable(), // blank = made from the product name
  name: z.string().trim().min(2).max(120),
  description: optionalString(2000),
  currency: z.string().length(3).default('GHS'),
  minPrincipal: moneyInput,
  maxPrincipal: moneyInput,
  minInstalments: z.coerce.number().int().min(1).max(1000),
  maxInstalments: z.coerce.number().int().min(1).max(1000),
  frequencies: z.array(z.enum(FREQUENCIES)).min(1),
  interestMethod: z.enum(INTEREST_METHODS).default('FLAT'),
  ratePct: rateInput,
  rateBasis: z.enum(RATE_BASES),
  graceDays: z.coerce.number().int().min(0).max(365).default(0), // grace LENGTH, in graceUnit
  graceUnit: z.enum(GRACE_UNITS).default('DAYS'),
  penaltyMode: z.enum(PENALTY_MODES).default('NONE'),
  penaltyAmount: moneyInput.optional().default(0),
  penaltyRatePct: rateInput.optional().nullable(),
  penaltyGraceDays: z.coerce.number().int().min(0).max(365).default(0),
  penaltyCapPct: rateInput.optional().nullable(),
  defaultDpdThreshold: z.coerce.number().int().min(1).max(3650).default(30),
  allocationOrder: z.array(z.enum(COMPONENTS)).length(4).refine((a) => new Set(a).size === 4, 'Each component exactly once').default(['PENALTY', 'CHARGES', 'INTEREST', 'PRINCIPAL']),
  requireGuarantor: z.boolean().default(false),
  active: z.boolean().default(true),
  collateralPct: z.coerce.number().min(0).max(100).default(0), // cash collateral, % of the principal paid before approval; 0 = none
  charges: z
    .array(chargeBody)
    .max(20)
    .default([])
    .refine((cs) => cs.filter(isProcessingFee).length <= 1, 'A product has one processing fee at most'),
});

/** Fees taken out of the disbursement must leave the customer something, even on the smallest loan allowed. */
function checkDeductions(p) {
  const deducted = (p.charges ?? []).filter((c) => c.timing === 'UPFRONT_DEDUCTED');
  const pct = deducted.filter((c) => c.calcType === 'PERCENT').reduce((a, c) => a + Number(c.ratePct ?? 0), 0);
  const fixed = deducted.filter((c) => c.calcType === 'FIXED').reduce((a, c) => a + Number(c.amount ?? 0), 0);
  if (pct >= 100) throw badRequest('Fees deducted from the disbursement add up to 100% or more of the principal');
  if (p.minPrincipal != null && fixed + Math.round((Number(p.minPrincipal) * pct) / 100) >= Number(p.minPrincipal)) {
    throw badRequest('Fees deducted from the disbursement would take the whole of the smallest loan allowed: lower the fees or raise the minimum principal');
  }
}

function toRow(body) {
  const { charges, frequencies, allocationOrder, ...rest } = body;
  const row = { ...rest };
  if (frequencies) row.frequencies = frequencies.join(',');
  if (allocationOrder) row.allocationOrder = allocationOrder.join(',');
  return row;
}

function checkLimits(p) {
  if (p.minPrincipal > p.maxPrincipal) throw badRequest('Minimum principal cannot exceed maximum principal');
  if (p.minInstalments > p.maxInstalments) throw badRequest('Minimum instalments cannot exceed maximum instalments');
  const unit = p.graceUnit ?? 'DAYS';
  if ((p.graceDays ?? 0) > GRACE_LIMITS[unit]) throw badRequest(`Grace period can be at most ${GRACE_LIMITS[unit]} ${unit.toLowerCase()}`);
  if (p.penaltyMode === 'FIXED_ONCE' && !(p.penaltyAmount > 0)) throw badRequest('Fixed penalty needs an amount');
  if (p.penaltyMode?.startsWith('PERCENT') && !(Number(p.penaltyRatePct) > 0)) throw badRequest('Percentage penalty needs a rate');
  if (p.interestMethod && p.interestMethod !== 'FLAT' && p.rateBasis === 'PER_LOAN') throw badRequest('Reducing-balance interest needs a rate per year, month or period, not one rate for the whole loan');
}

async function replaceCharges(productId, charges, transaction) {
  // Charges are soft-deactivated (not deleted) so historic loans keep pointing at real rows.
  await ProductCharge.update({ active: false }, { where: { productId }, transaction });
  for (const c of chargeCodes(charges)) await ProductCharge.create({ ...c, productId, active: true }, { transaction });
}

router.get(
  '/',
  validate({ query: z.object({ active: z.enum(['true', 'false']).optional() }) }),
  asyncHandler(async (req, res) => {
    const where = req.validatedQuery.active ? { active: req.validatedQuery.active === 'true' } : {};
    ok(res, await CreditProduct.findAll({ where, include, order: [['name', 'ASC']] }));
  }),
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const p = await CreditProduct.findByPk(req.params.id, { include });
    if (!p) throw notFound('Credit product');
    ok(res, p);
  }),
);

router.post(
  '/',
  requirePermission('products.manage'),
  validate({ body: productBody }),
  asyncHandler(async (req, res) => {
    checkLimits(req.body);
    checkDeductions(req.body);
    const product = await sequelize.transaction(async (transaction) => {
      const code = await codeFor(CreditProduct, req.body, { max: 12, transaction });
      if (await CreditProduct.findOne({ where: { code }, transaction })) throw conflict(`Product code ${code} is already used`, 'DUPLICATE_CODE');
      const p = await CreditProduct.create(toRow({ ...req.body, code }), { transaction });
      await replaceCharges(p.id, req.body.charges, transaction);
      await audit(req, 'product.create', 'CreditProduct', p.id, req.body, transaction);
      return p;
    });
    created(res, await CreditProduct.findByPk(product.id, { include }));
  }),
);

router.put(
  '/:id',
  requirePermission('products.manage'),
  validate({ params: idParam, body: productBody.partial() }),
  asyncHandler(async (req, res) => {
    const p = await CreditProduct.findByPk(req.params.id);
    if (!p) throw notFound('Credit product');
    // Product changes only affect new loans: each loan stores a snapshot of its terms at application.
    if (!req.body.code) delete req.body.code; // blank keeps the current code
    checkLimits({ ...p.get({ plain: true }), ...req.body });
    if (req.body.charges) checkDeductions({ minPrincipal: req.body.minPrincipal ?? p.minPrincipal, charges: req.body.charges });
    await sequelize.transaction(async (transaction) => {
      await p.update(toRow(req.body), { transaction });
      if (req.body.charges) await replaceCharges(p.id, req.body.charges, transaction);
      await audit(req, 'product.update', 'CreditProduct', p.id, req.body, transaction);
    });
    ok(res, await CreditProduct.findByPk(p.id, { include }));
  }),
);

export default router;
