import { Router } from 'express';
import multer from 'multer';
import { Op } from 'sequelize';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { badRequest } from '../../lib/errors.js';
import { Account, Customer, Loan } from '../../models/index.js';
import { bookSettings } from '../accounting/gl.service.js';
import { TEMPLATES, parseFile, runImport, templateWorkbook } from './migration.service.js';

const router = Router();
router.use(requirePermission('data.import'));
const kind = z.object({ kind: z.enum(Object.keys(TEMPLATES)) });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

router.get('/status', asyncHandler(async (_req, res) => {
  const s = await bookSettings();
  ok(res, {
    booksOpenedDate: s.booksOpenedDate,
    customers: await Customer.count({ where: { externalRef: { [Op.ne]: null } } }),
    loans: await Loan.count({ where: { migratedAt: { [Op.ne]: null } } }),
    savings: await Account.count({ where: { type: 'SAVINGS' }, include: [{ model: Customer, as: 'customer', attributes: [], where: { externalRef: { [Op.ne]: null } } }] }),
    templates: Object.fromEntries(Object.entries(TEMPLATES).map(([k, t]) => [k, { title: t.title, columns: t.columns.map(([key, heading, required, , help]) => ({ key, heading, required, help })) }])),
  });
}));

router.get('/templates/:kind', validate({ params: kind }), asyncHandler(async (req, res) => {
  const buf = await templateWorkbook(req.params.kind);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="import-${req.params.kind}-template.xlsx"`);
  res.send(Buffer.from(buf));
}));

/** mode=check (default): nothing is saved. mode=import: saved only if every row passes. */
router.post('/:kind', validate({ params: kind, query: z.object({ mode: z.enum(['check', 'import']).default('check') }) }), upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest('Choose the filled-in template (Excel or CSV)');
  const rows = await parseFile(req.params.kind, req.file);
  ok(res, await runImport(req, req.params.kind, rows, { commit: req.validatedQuery.mode === 'import' }));
}));

export default router;
