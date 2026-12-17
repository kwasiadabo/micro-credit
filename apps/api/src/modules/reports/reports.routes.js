import { Router } from 'express';
import { z } from 'zod';
import { CHEQUE_STATUSES, displayDate } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { isoDate } from '../../lib/schemas.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';
import { listReports, runReport } from './reports.service.js';
import { reportPdf, reportXlsx } from './export.js';

const router = Router();
const id = z.coerce.number().int().positive().optional();

const filters = z.object({
  format: z.enum(['json', 'pdf', 'xlsx']).default('json'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  branchId: id,
  officerId: id,
  productId: id,
  loanId: id,
  customerId: id,
  bankAccountId: id,
  glAccountId: id,
  expenseCategoryId: id,
  payrollRunId: id,
  chequeStatus: z.enum(CHEQUE_STATUSES).optional(),
  minDpd: z.coerce.number().int().min(0).optional(),
  maxDpd: z.coerce.number().int().min(0).optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
  groupBy: z.enum(['branch', 'product', 'officer']).optional(), // each report has its own default
  date: isoDate.optional(),
  bucket: z.enum(['PAR_1_30', 'PAR_31_60', 'PAR_61_90', 'PAR_90_PLUS', 'PAR_91_180', 'PAR_180_PLUS']).optional(),
  customerStatus: z.enum(['ACTIVE', 'INACTIVE', 'BLACKLISTED']).optional(),
  kycStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
  collateralState: z.enum(['AWAITING', 'HELD', 'APPLIED', 'RELEASED']).optional(),
  q: z.string().trim().max(100).optional(),
  investorId: id,
  accountType: z.enum(['SAVINGS', 'SUSU']).optional(),
  investmentProductId: id,
  investmentStatus: z.enum(['PENDING', 'ACTIVE', 'PAYOUT_DUE', 'CLOSED', 'REJECTED']).optional(),
});

router.use(requirePermission('reports.view'));
router.get('/', (req, res) => ok(res, listReports(req.user)));

router.get(
  '/:key',
  validate({ query: filters }),
  asyncHandler(async (req, res) => {
    const { format, ...f } = req.validatedQuery;
    const report = await runReport(req.params.key, req.user, f);
    if (format === 'json') return ok(res, report);
    const settings = await getSettings();
    const filtersText = Object.entries({ ...f, ...report.filtersApplied })
      .filter(([, v]) => v != null)
      .map(([k, v]) => `${k}: ${/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? displayDate(v) : v}`)
      .join('  ·  ');
    if (format === 'pdf') return reportPdf(res, report, { companyName: settings.companyName, filtersText, logo: await pdfLogo('compact') });
    return reportXlsx(res, report, { companyName: settings.companyName, filtersText });
  }),
);

export default router;
