import { Router } from 'express';
import { z } from 'zod';
import { CASE_CATEGORIES, CASE_CHANNELS, CASE_KINDS } from '@mc/shared';
import { requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { idParam, isoDate, optionalString } from '../../lib/schemas.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';
import { reportPdf, reportXlsx } from '../reports/export.js';
import { casesReport, closeOrReopen, getCase, listCases, openCase, resolveCase, updateCase } from './cases.service.js';

const router = Router();
const id = z.coerce.number().int().positive();
const category = z.enum([...new Set(Object.values(CASE_CATEGORIES).flat())]);
const extra = z.object({
  bureau: optionalString(60),
  bureauReference: optionalString(80),
  bureauUpdatedAt: isoDate.optional().nullable(),
  corrected: z.boolean().optional(),
  recordsAffected: z.coerce.number().int().min(0).max(10_000_000).optional().nullable(),
  reportedToDpcAt: isoDate.optional().nullable(),
  peopleNotifiedAt: isoDate.optional().nullable(),
}).optional();
const anyCase = requireAnyPermission(['cases.record', 'cases.manage', 'compliance.view']);

router.get(
  '/',
  anyCase,
  validate({ query: z.object({ kind: z.enum(CASE_KINDS).optional(), status: z.enum(['ACTIVE', 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(), q: z.string().trim().max(100).optional(), overdue: z.enum(['true', 'false']).optional(), customerId: id.optional(), mine: z.enum(['true', 'false']).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    ok(res, await listCases(req, { ...q, overdueOnly: q.overdue === 'true', assignedToMe: q.mine === 'true' }));
  }),
);

router.get(
  '/report',
  requireAnyPermission(['cases.manage', 'compliance.view']),
  validate({ query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'), kind: z.enum(CASE_KINDS).optional(), format: z.enum(['json', 'pdf', 'xlsx']).default('json') }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const report = await casesReport(req, q);
    if (q.format === 'json') return ok(res, report);
    const s = await getSettings();
    if (q.format === 'pdf') return reportPdf(res, report, { companyName: s.companyName, filtersText: `Month ${q.month}`, logo: await pdfLogo('compact') });
    return reportXlsx(res, report, { companyName: s.companyName, filtersText: `Month ${q.month}` });
  }),
);

router.post(
  '/',
  requirePermission('cases.record'),
  validate({
    body: z.object({
      kind: z.enum(CASE_KINDS),
      category,
      channel: z.enum(CASE_CHANNELS),
      subject: z.string().trim().min(3).max(200),
      details: z.string().trim().min(10, 'Describe it: at least 10 characters').max(2000),
      customerId: id.optional().nullable(),
      loanId: id.optional().nullable(),
      receivedDate: isoDate.optional(),
      assignedTo: id.optional().nullable(),
      extra,
    }),
  }),
  asyncHandler(async (req, res) => created(res, await openCase(req, req.body))),
);

router.get('/:id', anyCase, validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await getCase(req, req.params.id))));

router.put(
  '/:id',
  anyCase,
  validate({ params: idParam, body: z.object({ assignedTo: id.optional(), category: category.optional(), dueDate: isoDate.optional(), extra, note: optionalString(2000) }) }),
  asyncHandler(async (req, res) => ok(res, await updateCase(req, req.params.id, req.body))),
);

router.post(
  '/:id/resolve',
  anyCase,
  validate({ params: idParam, body: z.object({ resolution: z.string().trim().min(10, 'Say what was done: at least 10 characters').max(2000), customerInformedAt: isoDate.optional().nullable(), customerInformedHow: z.enum(CASE_CHANNELS).optional().nullable(), extra }) }),
  asyncHandler(async (req, res) => ok(res, await resolveCase(req, req.params.id, req.body))),
);

router.post(
  '/:id/close',
  anyCase,
  validate({ params: idParam, body: z.object({ note: optionalString(2000) }) }),
  asyncHandler(async (req, res) => ok(res, await closeOrReopen(req, req.params.id, { action: 'CLOSE', note: req.body.note }))),
);
router.post(
  '/:id/reopen',
  anyCase,
  validate({ params: idParam, body: z.object({ note: z.string().trim().min(5).max(2000) }) }),
  asyncHandler(async (req, res) => ok(res, await closeOrReopen(req, req.params.id, { action: 'REOPEN', note: req.body.note }))),
);

export default router;
