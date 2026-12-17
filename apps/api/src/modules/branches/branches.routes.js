import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { conflict, notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { idParam, optionalString } from '../../lib/schemas.js';
import { codeFor } from '../../lib/codes.js';
import { Branch } from '../../models/index.js';

const router = Router();
const body = z.object({
  code: z.string().trim().toUpperCase().max(20).optional().nullable(), // blank = made from the name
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
    const code = await codeFor(Branch, req.body, { max: 10 });
    if (await Branch.findOne({ where: { code } })) throw conflict(`Branch code ${code} is already used`, 'DUPLICATE_CODE');
    const branch = await Branch.create({ ...req.body, code });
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
    if (!req.body.code) delete req.body.code;
    const changed = changes(branch, req.body);
    await branch.update(req.body);
    await audit(req, 'branch.update', 'Branch', branch.id, { changes: changed });
    ok(res, branch);
  }),
);

export default router;
