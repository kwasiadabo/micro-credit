import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { BUREAU_DATE_FORMATS, BUREAU_RESULTS, BUREAUS, COLLATERAL_TYPES, CONSENT_KINDS, CONSENT_METHODS, MONITORING_RULES, SCORE_FACTORS, can } from '@mc/shared';
import { assertInScope, requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { Customer, Loan, SuspiciousReport, User } from '../../models/index.js';
import { reportPdf, reportXlsx } from '../reports/export.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';
import { loadLoanDetail } from '../loans/loans.routes.js';
import { complianceSettings, updateComplianceSettings } from './settings.js';
import { listSummary, removeList, reviewMatch, screenCustomer, uploadList, WATCHLIST_TEMPLATE } from './screening.service.js';
import { bureauFile, cashTransactionReport, creditChecks, decideSuspicion, guarantorExposure, raiseSuspicion, recordCreditCheck, toCsv, verifyId } from './compliance.service.js';
import { relatedPartyExposure } from './related.service.js';
import { anonymiseCustomer, retentionDue } from './retention.service.js';
import { listAlerts, reviewAlert, runMonitoring } from './monitoring.service.js';
import { recordAcknowledgement, recordSubmission, submissionsOverview } from './bureau-log.service.js';
import { approveEdd, customerConsents, kycDue, kycReviews, recordConsents, reviewKyc } from './kyc.service.js';
import { addCollateral, closeCollateral, listCollateral, loanCoverage, updateCollateral, listCashCollateral } from './collateral.service.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const id = z.coerce.number().int().positive();
const format = z.enum(['json', 'pdf', 'xlsx']).default('json');

async function sendReport(res, report, fmt, filtersText) {
  if (fmt === 'json') return ok(res, report);
  const s = await getSettings();
  if (fmt === 'pdf') return reportPdf(res, report, { companyName: s.companyName, filtersText, logo: await pdfLogo('compact') });
  return reportXlsx(res, report, { companyName: s.companyName, filtersText });
}

// --- Settings ----------------------------------------------------------------------------------------
router.get('/settings', asyncHandler(async (_req, res) => ok(res, await complianceSettings())));
router.put(
  '/settings',
  requirePermission('compliance.manage'),
  validate({
    body: z.object({
      maxDtiPct: z.coerce.number().min(5).max(100).optional(),
      creditCheckFrom: moneyInput.nullable().optional(),
      ctrThreshold: positiveMoney.optional(),
      twoFactorRoles: z.array(z.string().trim().toUpperCase().max(20)).max(50).optional(),
      screenOnSave: z.boolean().optional(),
      idleTimeoutMinutes: z.coerce.number().int().min(0).max(480).optional(),
      inactiveDisableDays: z.coerce.number().int().min(0).max(730).optional(),
      kycBeforeLoan: z.boolean().optional(),
      consentBeforeLoan: z.boolean().optional(),
      relatedPartyHeadOffice: z.boolean().optional(),
      acceptanceBeforePayout: z.boolean().optional(),
      retentionYears: z.coerce.number().int().min(5, 'Records are kept at least 5 years (Anti-Money Laundering Act)').max(30).optional(),
      monitoring: z.object({
        windowDays: z.coerce.number().int().min(1).max(31),
        largeRepaymentPct: z.coerce.number().min(1).max(100),
        largeRepaymentFrom: moneyInput,
        earlyPayoffPct: z.coerce.number().min(1).max(100),
        reversalsPerStaff: z.coerce.number().int().min(1).max(100),
        sharedPhone: z.coerce.number().int().min(2).max(50),
        sharedAddress: z.coerce.number().int().min(2).max(50),
      }).optional(),
      caseDays: z.object({ COMPLAINT: z.coerce.number().int().min(1).max(90), BUREAU_DISPUTE: z.coerce.number().int().min(1).max(90), DATA_REQUEST: z.coerce.number().int().min(1).max(90), DATA_BREACH: z.coerce.number().int().min(1).max(30) }).optional(),
      kycReviewMonths: z.object({ LOW: z.coerce.number().int().min(1).max(120), MEDIUM: z.coerce.number().int().min(1).max(120), HIGH: z.coerce.number().int().min(1).max(120) }).optional(),
      scorecard: z
        .object({
          weights: z.object(Object.fromEntries(SCORE_FACTORS.map((k) => [k, z.coerce.number().int().min(0).max(100)]))),
          grades: z.object({ A: z.coerce.number().int().min(1).max(100), B: z.coerce.number().int().min(1).max(100), C: z.coerce.number().int().min(0).max(100) }),
          minGrade: z.enum(['A', 'B', 'C']).nullable(),
        })
        .refine((c) => Object.values(c.weights).reduce((t, w) => t + w, 0) === 100, { message: 'The scorecard points must add up to 100', path: ['weights'] })
        .refine((c) => c.grades.A > c.grades.B && c.grades.B > c.grades.C, { message: 'Grade A needs a higher score than B, and B than C', path: ['grades'] })
        .optional(),
      maxExposure: positiveMoney.nullable().optional(),
      recommendationBeforeApproval: z.boolean().optional(),
    }),
  }),
  asyncHandler(async (req, res) => ok(res, await updateComplianceSettings(req, req.body))),
);

// --- Customers: ID verification, screening, credit checks ---------------------------------------------
router.post(
  '/customers/:id/verify-id',
  requirePermission('customers.verify'),
  validate({ params: idParam, body: z.object({ method: z.enum(['IN_PERSON', 'NIA_ONLINE', 'NIA_VERIFIER']), result: z.enum(['MATCH', 'MISMATCH']), reference: optionalString(80), nameOnId: optionalString(150), notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => ok(res, await verifyId(req, req.params.id, req.body))),
);

// --- Ongoing due diligence: periodic KYC reviews, ID expiry, consents -----------------------------------
router.get('/kyc-due', requirePermission('customers.verify'), validate({ query: z.object({ within: z.coerce.number().int().min(0).max(365).default(30), branchId: id.optional() }) }), asyncHandler(async (req, res) => ok(res, await kycDue(req, req.validatedQuery))));
router.get('/customers/:id/kyc-reviews', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await kycReviews(req, req.params.id))));
router.post(
  '/customers/:id/kyc-review',
  requirePermission('customers.verify'),
  validate({ params: idParam, body: z.object({ outcome: z.enum(['CONFIRMED', 'UPDATED', 'REJECTED']), riskRating: z.enum(['LOW', 'MEDIUM', 'HIGH']), idExpiryDate: isoDate.optional().nullable(), notes: z.string().trim().min(5, 'Say what was checked').max(1000) }) }),
  asyncHandler(async (req, res) => created(res, await reviewKyc(req, req.params.id, req.body))),
);
/** Enhanced due diligence for a high-risk or PEP customer: approved by a compliance manager. */
router.post(
  '/customers/:id/edd',
  requirePermission('compliance.manage'),
  validate({ params: idParam, body: z.object({ sourceOfWealth: optionalString(500), sourceOfFunds: optionalString(200), notes: z.string().trim().min(10, 'Say what was checked (10 characters or more)').max(1000) }) }),
  asyncHandler(async (req, res) => ok(res, await approveEdd(req, req.params.id, req.body))),
);
router.get('/customers/:id/consents', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await customerConsents(req, req.params.id))));
router.post(
  '/customers/:id/consents',
  requirePermission('customers.manage'),
  validate({ params: idParam, body: z.object({ kinds: z.array(z.enum(CONSENT_KINDS)).min(1), given: z.boolean().default(true), method: z.enum(CONSENT_METHODS), documentId: id.optional().nullable(), notes: optionalString(300) }) }),
  asyncHandler(async (req, res) => {
    const c = await Customer.findByPk(req.params.id);
    if (!c) throw notFound('Customer');
    assertInScope(req.user, c);
    await recordConsents(req, c, req.body);
    ok(res, await customerConsents(req, c.id));
  }),
);

router.post('/customers/:id/screen', requirePermission('customers.manage'), validate({ params: idParam }), asyncHandler(async (req, res) => {
  const c = await Customer.findByPk(req.params.id);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  await screenCustomer(c);
  ok(res, { amlStatus: c.amlStatus, amlCheckedAt: c.amlCheckedAt, matches: can(req.user, 'compliance.view') ? c.amlMatches : undefined });
}));

router.post(
  '/customers/:id/review-match',
  requirePermission('compliance.manage'),
  validate({ params: idParam, body: z.object({ decision: z.enum(['FALSE_POSITIVE', 'CONFIRMED']), notes: z.string().trim().min(5).max(500) }) }),
  asyncHandler(async (req, res) => ok(res, await reviewMatch(req, req.params.id, req.body))),
);

router.get('/customers/:id/credit-checks', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await creditChecks(req, req.params.id))));
router.post(
  '/customers/:id/credit-checks',
  requirePermission('creditcheck.record'),
  validate({
    params: idParam,
    body: z.object({
      bureau: z.enum(BUREAUS),
      checkedDate: isoDate.default(() => today()),
      reference: optionalString(80),
      consentGiven: z.boolean(),
      result: z.enum(BUREAU_RESULTS),
      bureauScore: z.coerce.number().int().min(0).max(1000).optional().nullable(),
      activeLoans: z.coerce.number().int().min(0).max(999).optional().nullable(),
      outstandingBalance: moneyInput.optional().nullable(),
      monthlyRepayments: moneyInput.optional().nullable(),
      worstStatus: optionalString(60),
      notes: optionalString(1000),
      loanId: id.optional().nullable(),
      documentId: id.optional().nullable(),
    }),
  }),
  asyncHandler(async (req, res) => created(res, await recordCreditCheck(req, req.params.id, req.body))),
);

// --- Loans: security (collateral + guarantor) --------------------------------------------------------
router.get('/loans/:id/security', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const loan = await loadLoanDetail(req, req.params.id);
  const coverage = await loanCoverage(loan);
  const g = loan.guarantor;
  ok(res, { ...coverage, guarantor: g ? { name: g.name, phone: g.phone, idNumber: g.idNumber, exposure: await guarantorExposure(req, { phone: g.phone, idNumber: g.idNumber }) } : null });
}));

router.get('/guarantor-exposure', validate({ query: z.object({ phone: optionalString(40), idNumber: optionalString(40) }) }), asyncHandler(async (req, res) => ok(res, await guarantorExposure(req, req.validatedQuery))));

// --- Collateral register -----------------------------------------------------------------------------
router.get('/cash-collateral', validate({ query: z.object({ customerId: id.optional(), loanId: id.optional(), status: z.enum(['AWAITING', 'HELD', 'APPLIED', 'RELEASED']).optional(), q: z.string().trim().max(100).optional() }) }), asyncHandler(async (req, res) => ok(res, await listCashCollateral(req, req.validatedQuery))));
const collateralBody = z.object({
  customerId: id,
  loanId: id.optional().nullable(),
  type: z.enum(COLLATERAL_TYPES),
  description: z.string().trim().min(3).max(255),
  ownerName: optionalString(150),
  identifier: optionalString(100),
  documentsHeld: optionalString(500),
  storageLocation: optionalString(150),
  marketValue: positiveMoney,
  forcedSaleValue: moneyInput,
  valuationDate: isoDate.optional().nullable(),
  valuer: optionalString(150),
  insuredUntil: isoDate.optional().nullable(),
  receivedDate: isoDate.optional(),
  notes: optionalString(1000),
});
router.get('/collateral', validate({ query: z.object({ customerId: id.optional(), loanId: id.optional(), status: z.enum(['HELD', 'RELEASED', 'REALISED']).optional(), q: z.string().trim().max(100).optional() }) }), asyncHandler(async (req, res) => ok(res, await listCollateral(req, req.validatedQuery))));
router.post('/collateral', requirePermission('collateral.manage'), validate({ body: collateralBody }), asyncHandler(async (req, res) => created(res, await addCollateral(req, req.body))));
router.put('/collateral/:id', requirePermission('collateral.manage'), validate({ params: idParam, body: collateralBody.omit({ customerId: true }).partial() }), asyncHandler(async (req, res) => ok(res, await updateCollateral(req, req.params.id, req.body))));
router.post(
  '/collateral/:id/close',
  requirePermission('collateral.release'),
  validate({ params: idParam, body: z.object({ action: z.enum(['RELEASE', 'REALISE']), notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => ok(res, await closeCollateral(req, req.params.id, req.body))),
);

// --- Suspicious transaction reports ------------------------------------------------------------------
router.post(
  '/suspicious',
  requirePermission('aml.raise'),
  validate({ body: z.object({ customerId: id, loanId: id.optional().nullable(), grounds: z.string().trim().min(20).max(2000), amount: moneyInput.optional().nullable() }) }),
  asyncHandler(async (req, res) => created(res, await raiseSuspicion(req, req.body))),
);
router.get('/suspicious', requirePermission('compliance.view'), validate({ query: z.object({ status: z.enum(['OPEN', 'SUBMITTED', 'CLOSED']).optional() }) }), asyncHandler(async (req, res) => {
  const where = req.validatedQuery.status ? { status: req.validatedQuery.status } : {};
  ok(res, await SuspiciousReport.findAll({
    where,
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'idNumber', 'phone', 'amlStatus', 'isPep'] },
      { model: Loan, as: 'loan', attributes: ['id', 'loanNo'] },
      { model: User, as: 'creator', attributes: ['id', 'name'] },
      { model: User, as: 'reviewer', attributes: ['id', 'name'] },
    ],
    order: [['id', 'DESC']],
    limit: 500,
  }));
}));
router.put(
  '/suspicious/:id',
  requirePermission('compliance.manage'),
  validate({ params: idParam, body: z.object({ status: z.enum(['SUBMITTED', 'CLOSED']), decision: z.string().trim().min(5).max(1000), ficReference: optionalString(80) }) }),
  asyncHandler(async (req, res) => ok(res, await decideSuspicion(req, req.params.id, req.body))),
);

// --- Watchlists --------------------------------------------------------------------------------------
router.get('/watchlists', requirePermission('compliance.view'), asyncHandler(async (_req, res) => ok(res, { lists: await listSummary(), template: WATCHLIST_TEMPLATE.columns.map(([key, heading, required, example, help]) => ({ key, heading, required, example, help })) })));
router.post(
  '/watchlists',
  requirePermission('compliance.manage'),
  upload.single('file'),
  validate({ body: z.object({ listName: z.string().trim().toUpperCase().regex(/^[A-Z0-9_ -]{2,30}$/, 'Use letters, digits, spaces or dashes'), kind: z.enum(['SANCTION', 'PEP']) }) }),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Choose the list file (Excel or CSV)');
    ok(res, await uploadList(req, { listName: req.body.listName, kind: req.body.kind, file: req.file }));
  }),
);
router.delete('/watchlists/:listName', requirePermission('compliance.manage'), validate({ params: z.object({ listName: z.string().max(30) }) }), asyncHandler(async (req, res) => ok(res, await removeList(req, req.params.listName))));
router.get('/review-queue', requirePermission('compliance.view'), asyncHandler(async (_req, res) => ok(res, await Customer.findAll({ where: { amlStatus: 'POSSIBLE_MATCH' }, attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'dateOfBirth', 'idNumber', 'phone', 'amlMatches', 'amlCheckedAt', 'branchId'], order: [['amlCheckedAt', 'ASC']] }))));

// --- Reports -----------------------------------------------------------------------------------------
router.get(
  '/related-parties',
  requireAnyPermission(['compliance.view', 'customers.verify']),
  validate({ query: z.object({ format }) }),
  asyncHandler(async (req, res) => sendReport(res, await relatedPartyExposure(req), req.validatedQuery.format)),
);

router.get(
  '/cash-transactions',
  requirePermission('compliance.view'),
  validate({ query: z.object({ from: isoDate, to: isoDate, branchId: id.optional(), format }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    if (q.from > q.to) throw badRequest('The start date is after the end date');
    await sendReport(res, await cashTransactionReport(req, q), q.format, `${q.from} to ${q.to}`);
  }),
);

// --- Data retention and secure disposal ------------------------------------------------------------
router.get('/retention', requirePermission('compliance.manage'), asyncHandler(async (req, res) => ok(res, await retentionDue(req))));
router.post(
  '/customers/:id/anonymise',
  requirePermission('compliance.manage'),
  validate({ params: idParam, body: z.object({ reason: z.string().trim().min(10).max(500), confirmCustomerNo: z.string().trim().max(20) }) }),
  asyncHandler(async (req, res) => ok(res, await anonymiseCustomer(req, req.params.id, req.body))),
);

// --- Transaction monitoring ------------------------------------------------------------------------
router.get('/monitoring/alerts', requirePermission('compliance.view'), validate({ query: z.object({ status: z.enum(['OPEN', 'CLEARED', 'ESCALATED']).optional(), rule: z.enum(MONITORING_RULES).optional() }) }), asyncHandler(async (req, res) => ok(res, await listAlerts(req, req.validatedQuery))));
router.post('/monitoring/run', requirePermission('compliance.manage'), asyncHandler(async (req, res) => ok(res, await runMonitoring())));
router.post(
  '/monitoring/alerts/:id/review',
  requirePermission('compliance.manage'),
  validate({ params: idParam, body: z.object({ decision: z.enum(['CLEARED', 'ESCALATED']), notes: z.string().trim().min(10, 'Say what was checked: at least 10 characters').max(1000) }) }),
  asyncHandler(async (req, res) => ok(res, await reviewAlert(req, req.params.id, req.body))),
);

router.get('/bureau-submissions', requireAnyPermission(['bureau.report', 'compliance.view']), validate({ query: z.object({ months: z.coerce.number().int().min(1).max(24).default(6) }) }), asyncHandler(async (req, res) => ok(res, await submissionsOverview(req.validatedQuery))));
router.post(
  '/bureau-submissions',
  requirePermission('bureau.report'),
  validate({ body: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'), bureau: z.enum(BUREAUS), sentDate: isoDate.optional(), fileName: optionalString(150), notes: optionalString(500), resubmissionOfId: id.optional().nullable() }) }),
  asyncHandler(async (req, res) => created(res, await recordSubmission(req, req.body))),
);
router.put(
  '/bureau-submissions/:id',
  requirePermission('bureau.report'),
  validate({ params: idParam, body: z.object({ status: z.enum(['ACCEPTED', 'PARTLY_REJECTED', 'REJECTED']), acknowledgedDate: isoDate.optional(), acknowledgementRef: optionalString(80), rejectedRecords: z.coerce.number().int().min(0).optional(), errors: optionalString(2000) }) }),
  asyncHandler(async (req, res) => ok(res, await recordAcknowledgement(req, req.params.id, req.body))),
);

router.get(
  '/bureau-file',
  requirePermission('bureau.report'),
  validate({ query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'), bureau: z.enum(BUREAUS).optional(), format: z.enum(['json', 'csv', 'xlsx']).default('json') }) }),
  asyncHandler(async (req, res) => {
    const report = await bureauFile(req.validatedQuery);
    if (req.validatedQuery.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${report.key}.csv"`);
      return res.send(`﻿${toCsv(report)}`);
    }
    await sendReport(res, report, req.validatedQuery.format);
  }),
);

/** A bureau's file layout: its columns (from the standard ones), order, headings, date and amount formats; null = standard. */
const BUREAU_FIELDS = ['reportingMonth', 'customerNo', 'surname', 'firstName', 'otherNames', 'gender', 'dateOfBirth', 'idType', 'idNumber', 'phone', 'address', 'occupation', 'loanNo', 'product', 'branch', 'disbursementDate', 'amount', 'maturityDate', 'frequency', 'instalments', 'instalmentAmount', 'outstanding', 'arrears', 'daysPastDue', 'classification', 'status', 'lastPaymentDate', 'closedDate', 'writtenOff', 'guarantor'];
router.put(
  '/bureau-layouts/:bureau',
  requirePermission('bureau.report'),
  validate({
    params: z.object({ bureau: z.enum(BUREAUS) }),
    body: z.object({
      columns: z.array(z.object({ key: z.enum(BUREAU_FIELDS), header: z.string().trim().min(1).max(80) })).min(1).max(BUREAU_FIELDS.length).nullable(),
      dateFormat: z.enum(BUREAU_DATE_FORMATS).default('YYYY-MM-DD'),
      amounts: z.enum(['CEDIS', 'PESEWAS']).default('CEDIS'),
    }),
  }),
  asyncHandler(async (req, res) => {
    const layouts = { ...((await complianceSettings()).bureauLayouts ?? {}) };
    if (req.body.columns) layouts[req.params.bureau] = req.body;
    else delete layouts[req.params.bureau];
    const saved = await updateComplianceSettings(req, { bureauLayouts: layouts });
    ok(res, saved.bureauLayouts[req.params.bureau] ?? null);
  }),
);

export default router;
