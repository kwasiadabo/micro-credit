import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { DISBURSEMENT_METHODS, FREQUENCIES, LOAN_STATUSES, PAYMENT_METHODS } from '@mc/shared';
import { assertInScope, requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { idParam, isoDate, optionalString, positiveMoney } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { Branch, CompanyBankAccount, CreditProduct, Customer, DisbursementCheque, Guarantor, Loan, LoanSchedule, Repayment, User, AccountTransaction } from '../../models/index.js';
import { applyForLoan, decide, disburse, previewForLoan, previewSchedule, writeOff } from './loans.service.js';
import { postRepayment } from '../repayments/repayments.service.js';
import { reissueCheque } from '../cheques/cheques.service.js';
import { photoIdAttr } from '../customers/customers.routes.js';
import { replacementBody } from '../cheques/cheques.routes.js';
import { sendPdf } from '../reports/export.js';
import { schedulePdf } from '../reports/documents.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';

const router = Router();

const custAttrs = ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'branchId', 'officerId'];
const listInclude = [
  { model: Customer, as: 'customer', attributes: custAttrs },
  { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
  { model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] },
  { model: User, as: 'officer', attributes: ['id', 'name'] },
];

const applyBody = z.object({
  customerId: z.coerce.number().int().positive(),
  productId: z.coerce.number().int().positive(),
  principal: positiveMoney,
  instalments: z.coerce.number().int().min(1).max(1000),
  frequency: z.enum(FREQUENCIES),
  firstRepaymentDate: isoDate.optional().nullable(),
  guarantorId: z.coerce.number().int().positive().optional().nullable(),
  officerId: z.coerce.number().int().positive().optional().nullable(),
  purpose: optionalString(255),
});

export async function loadLoanDetail(req, id) {
  const loan = await Loan.findByPk(id, {
    include: [
      { model: Customer, as: 'customer', attributes: { include: [photoIdAttr('customer')] } },
      { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
      { model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] },
      { model: User, as: 'officer', attributes: ['id', 'name'] },
      { model: User, as: 'creator', attributes: ['id', 'name'] },
      { model: User, as: 'approver', attributes: ['id', 'name'] },
      { model: Guarantor, as: 'guarantor' },
      { model: CompanyBankAccount, as: 'disbursementBankAccount' },
      {
        model: DisbursementCheque,
        as: 'cheques',
        separate: true,
        order: [['id', 'ASC']],
        include: [
          { model: CompanyBankAccount, as: 'bankAccount' },
          { model: User, as: 'issuer', attributes: ['id', 'name'] },
          { model: User, as: 'statusUser', attributes: ['id', 'name'] },
        ],
      },
    ],
  });
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  return loan;
}

router.get(
  '/',
  validate({
    query: z.object({
      ...pageQuery,
      status: z.enum(LOAN_STATUSES).optional(),
      branchId: z.coerce.number().int().optional(),
      officerId: z.coerce.number().int().optional(),
      productId: z.coerce.number().int().optional(),
      customerId: z.coerce.number().int().optional(),
      defaulted: z.enum(['true', 'false']).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = { ...scopeWhere(req.user) };
    for (const k of ['status', 'productId', 'customerId']) if (q[k]) where[k] = q[k];
    if (q.branchId && !where.branchId) where.branchId = q.branchId;
    if (q.officerId && !where.officerId) where.officerId = q.officerId;
    if (q.defaulted) where.isDefaulted = q.defaulted === 'true';
    const include = listInclude.map((i) => ({ ...i }));
    if (q.q) {
      const like = { [Op.like]: `%${q.q}%` };
      where[Op.or] = [{ loanNo: like }, { '$customer.firstName$': like }, { '$customer.lastName$': like }, { '$customer.customerNo$': like }, { '$customer.phone$': like }];
    }
    const { rows, count } = await Loan.findAndCountAll({ where, include, order: [['id', 'DESC']], ...pageOpts(q), subQuery: false });
    ok(res, rows, pageMeta(q, count));
  }),
);

router.post(
  '/preview-schedule',
  validate({ body: applyBody.omit({ customerId: true, guarantorId: true, officerId: true, purpose: true }).extend({ disbursementDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await previewSchedule(req.body))),
);

router.post('/', requirePermission('loans.apply'), validate({ body: applyBody }), asyncHandler(async (req, res) => {
  const loan = await applyForLoan(req, req.body);
  created(res, await loadLoanDetail(req, loan.id));
}));

router.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadLoanDetail(req, req.params.id))));

router.get(
  '/:id/preview-schedule',
  validate({ params: idParam, query: z.object({ disbursementDate: isoDate.optional(), firstRepaymentDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await previewForLoan(req, req.params.id, req.validatedQuery))),
);

router.get(
  '/:id/schedule',
  validate({ params: idParam, query: z.object({ format: z.enum(['json', 'pdf']).default('json') }) }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    const rows = await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']] });
    if (req.validatedQuery.format === 'pdf') {
      const settings = { companyName: (await getSettings()).companyName, logo: await pdfLogo('full') };
      return sendPdf(res, `schedule-${loan.loanNo}.pdf`, (doc) => schedulePdf(doc, loan, rows, settings));
    }
    ok(res, rows);
  }),
);

router.get(
  '/:id/repayments',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    ok(res, await Repayment.findAll({ where: { loanId: loan.id }, include: [{ model: User, as: 'receiver', attributes: ['id', 'name'] }], order: [['paymentDate', 'DESC'], ['id', 'DESC']] }));
  }),
);

router.get(
  '/:id/ledger',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    if (!loan.accountId) return ok(res, []);
    ok(res, await AccountTransaction.findAll({ where: { accountId: loan.accountId }, include: [{ model: User, as: 'poster', attributes: ['id', 'name'] }], order: [['id', 'ASC']] }));
  }),
);

router.post('/:id/approve', requirePermission('loans.approve'), validate({ params: idParam, body: z.object({ notes: optionalString(500) }) }), asyncHandler(async (req, res) => {
  await decide(req, req.params.id, { approve: true, notes: req.body.notes });
  ok(res, await loadLoanDetail(req, req.params.id));
}));

router.post('/:id/reject', requirePermission('loans.approve'), validate({ params: idParam, body: z.object({ notes: z.string().trim().min(3).max(500) }) }), asyncHandler(async (req, res) => {
  await decide(req, req.params.id, { approve: false, notes: req.body.notes });
  ok(res, await loadLoanDetail(req, req.params.id));
}));

router.post(
  '/:id/disburse',
  requirePermission('loans.disburse'),
  validate({
    params: idParam,
    body: z.object({
      disbursementDate: isoDate.optional(),
      firstRepaymentDate: isoDate.optional().nullable(),
      method: z.enum(DISBURSEMENT_METHODS),
      reference: optionalString(100),
      bankAccountId: z.coerce.number().int().positive().optional().nullable(),
      cheque: z
        .object({
          number: z.string().trim().min(1, 'Cheque number is required').max(30),
          date: isoDate.optional(),
          payeeName: optionalString(150),
        })
        .optional()
        .nullable(),
    }),
  }),
  asyncHandler(async (req, res) => {
    await disburse(req, req.params.id, req.body);
    ok(res, await loadLoanDetail(req, req.params.id));
  }),
);

router.post(
  '/:id/repayments',
  requirePermission('repayments.post'),
  validate({
    params: idParam,
    body: z.object({ amount: positiveMoney, paymentDate: isoDate.optional(), method: z.enum(PAYMENT_METHODS), reference: optionalString(100), notes: optionalString(500) }),
  }),
  asyncHandler(async (req, res) => created(res, await postRepayment(req, req.params.id, req.body))),
);

router.post(
  '/:id/cheques',
  requirePermission('loans.disburse'),
  validate({ params: idParam, body: replacementBody }),
  asyncHandler(async (req, res) => {
    await reissueCheque(req, req.params.id, req.body);
    ok(res, await loadLoanDetail(req, req.params.id));
  }),
);

router.post('/:id/write-off', requirePermission('loans.writeoff'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(500) }) }), asyncHandler(async (req, res) => {
  await writeOff(req, req.params.id, req.body);
  ok(res, await loadLoanDetail(req, req.params.id));
}));

export default router;
