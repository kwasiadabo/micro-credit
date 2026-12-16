import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { idParam, isoDate } from '../../lib/schemas.js';
import { badRequest } from '../../lib/errors.js';
import { invoiceDetail, payInvoice, raiseInvoice, vendorDue, vendorStatus } from './vendor.service.js';
import { vendorInvoicePdf } from './invoice-pdf.js';
import { getSettings } from '../calendar/calendar.service.js';
import { sendPdf } from '../reports/export.js';

const router = Router();
// What is owed to Variable-X this month: branch managers and administrators see it on the dashboard.
router.get('/due', requirePermission('vendor.due'), asyncHandler(async (_req, res) => ok(res, await vendorDue())));
router.use(requirePermission('vendor.billing'));

router.get('/', asyncHandler(async (_req, res) => ok(res, await vendorStatus())));
/** Raise a past month's bill now (normally done on the 1st by the worker). */
router.post('/bills', requirePermission('vendor.pay'), validate({ body: z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM') }) }), asyncHandler(async (req, res) => {
  const current = new Date().toISOString().slice(0, 7);
  if (req.body.period >= current) throw badRequest('A month is billed once it is over');
  ok(res, await raiseInvoice(req.body.period));
}));
/** The invoice for a month's bill: N loans × the fee, due date, how to pay, and the loans it covers. */
router.get('/bills/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await invoiceDetail(req.params.id))));
router.get('/bills/:id/invoice', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const d = await invoiceDetail(req.params.id);
  const s = await getSettings();
  sendPdf(res, `invoice-${d.invoiceNo}.pdf`, (doc) => vendorInvoicePdf(doc, d, { companyName: s.companyName, address: s.address, phone: s.phone, email: s.email }));
}));
router.post(
  '/bills/:id/pay',
  requirePermission('vendor.pay'),
  validate({ params: idParam, body: z.object({ momoReference: z.string().trim().min(4).max(80), paidDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await payInvoice(req, req.params.id, req.body))),
);

export default router;
