import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { idParam, optionalString } from '../../lib/schemas.js';
import { Branch, CompanyBankAccount } from '../../models/index.js';

const router = Router();
const include = [{ model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] }];
const body = z.object({
  bankName: z.string().trim().min(2).max(120),
  bankBranch: optionalString(120),
  accountName: z.string().trim().min(2).max(150),
  accountNumber: z.string().trim().min(4).max(40),
  branchId: z.coerce.number().int().positive().nullable().optional(),
  active: z.boolean().optional(),
});

// Everyone who disburses or reports needs the list; only admins maintain it.
router.get(
  '/',
  validate({ query: z.object({ active: z.enum(['true', 'false']).optional() }) }),
  asyncHandler(async (req, res) => {
    const where = req.validatedQuery.active ? { active: req.validatedQuery.active === 'true' } : {};
    ok(res, await CompanyBankAccount.findAll({ where, include, order: [['bankName', 'ASC'], ['accountNumber', 'ASC']] }));
  }),
);

router.post(
  '/',
  requirePermission('bankaccounts.manage'),
  validate({ body }),
  asyncHandler(async (req, res) => {
    const a = await CompanyBankAccount.create(req.body);
    await audit(req, 'bank_account.create', 'CompanyBankAccount', a.id, req.body);
    created(res, await CompanyBankAccount.findByPk(a.id, { include }));
  }),
);

router.put(
  '/:id',
  requirePermission('bankaccounts.manage'),
  validate({ params: idParam, body: body.partial() }),
  asyncHandler(async (req, res) => {
    const a = await CompanyBankAccount.findByPk(req.params.id);
    if (!a) throw notFound('Bank account');
    const changed = changes(a, req.body);
    await a.update(req.body);
    await audit(req, 'bank_account.update', 'CompanyBankAccount', a.id, { changes: changed });
    ok(res, await CompanyBankAccount.findByPk(a.id, { include }));
  }),
);

export default router;
