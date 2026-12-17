import { Router } from 'express';
import { requestApproval, secondApproverNeeded } from '../requests/requests.service.js';
import { Op } from 'sequelize';
import { z } from 'zod';
import { requirePermission, scopeWhere, assertInScope } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { idParam, isoDate } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { Customer, Loan, Repayment, RepaymentAllocation, User, CreditProduct, Branch } from '../../models/index.js';
import { reverseRepayment } from './repayments.service.js';
import { RECEIPT_PAGE, sendPdf } from '../reports/export.js';
import { receiptPdf } from '../reports/documents.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';

const router = Router();
const loanInclude = (user) => ({
  model: Loan,
  as: 'loan',
  attributes: ['id', 'loanNo', 'branchId', 'officerId', 'totalOutstanding', 'status'],
  where: scopeWhere(user),
  required: true,
  include: [
    { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone'] },
    { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
    { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  ],
});

router.get(
  '/',
  validate({ query: z.object({ ...pageQuery, from: isoDate.optional(), to: isoDate.optional(), includeReversed: z.enum(['true', 'false']).default('true') }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.from || q.to) where.paymentDate = { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) };
    if (q.includeReversed === 'false') where.reversed = false;
    if (q.q) where.receiptNo = { [Op.like]: `%${q.q}%` };
    const { rows, count } = await Repayment.findAndCountAll({
      where,
      include: [loanInclude(req.user), { model: User, as: 'receiver', attributes: ['id', 'name'] }],
      order: [['paymentDate', 'DESC'], ['id', 'DESC']],
      ...pageOpts(q),
    });
    ok(res, rows, pageMeta(q, count));
  }),
);

async function loadRepayment(req, id) {
  const r = await Repayment.findByPk(id, {
    include: [loanInclude({ scope: 'COMPANY' }), { model: User, as: 'receiver', attributes: ['id', 'name'] }, { model: RepaymentAllocation, as: 'allocations' }],
  });
  if (!r) throw notFound('Repayment');
  assertInScope(req.user, r.loan);
  return r;
}

router.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadRepayment(req, req.params.id))));

router.get(
  '/:id/receipt',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const r = await loadRepayment(req, req.params.id);
    const s = await getSettings();
    const settings = { companyName: s.companyName, address: s.address, phone: s.phone, logo: await pdfLogo('full') };
    sendPdf(res, `receipt-${r.receiptNo}.pdf`, (doc) => receiptPdf(doc, r, settings), { size: RECEIPT_PAGE });
  }),
);

router.post(
  '/:id/reverse',
  requirePermission('repayments.reverse'),
  validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(500) }) }),
  asyncHandler(async (req, res) => {
    // Four eyes: asked now, done when someone else approves (Approvals → Reversals & write-offs).
    if (await secondApproverNeeded()) return ok(res, { requested: await requestApproval(req, { kind: 'REPAYMENT_REVERSAL', target: req.params.id, reason: req.body.reason }) }, undefined, 202);
    await reverseRepayment(req, req.params.id, req.body);
    ok(res, await loadRepayment(req, req.params.id));
  }),
);

export default router;
