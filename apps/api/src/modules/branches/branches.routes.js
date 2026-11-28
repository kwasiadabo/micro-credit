import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { idParam, optionalString } from '../../lib/schemas.js';
import { Branch } from '../../models/index.js';

const router = Router();
const body = z.object({
  code: z.string().trim().toUpperCase().min(1).max(20),
  name: z.string().trim().min(2).max(120),
  address: optionalString(255),
  phone: optionalString(40),
  active: z.boolean().optional(),
});

router.get('/', asyncHandler(async (_req, res) => ok(res, await Branch.findAll({ order: [['name', 'ASC']] }))));

router.post(
  '/',
  requirePermission('branches.manage'),
  validate({ body }),
  asyncHandler(async (req, res) => {
    const branch = await Branch.create(req.body);
    await audit(req, 'branch.create', 'Branch', branch.id, req.body);
    created(res, branch);
  }),
);

router.put(
  '/:id',
  requirePermission('branches.manage'),
  validate({ params: idParam, body: body.partial() }),
  asyncHandler(async (req, res) => {
    const branch = await Branch.findByPk(req.params.id);
    if (!branch) throw notFound('Branch');
    await branch.update(req.body);
    await audit(req, 'branch.update', 'Branch', branch.id, req.body);
    ok(res, branch);
  }),
);

export default router;
