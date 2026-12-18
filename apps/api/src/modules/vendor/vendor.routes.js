import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { idParam, isoDate } from '../../lib/schemas.js';
import { cancelYearInvoice, invoiceDetail, payInvoice, requestYearInvoice, vendorDue, vendorStatus } from './vendor.service.js';
import { vendorInvoicePdf } from './invoice-pdf.js';
import { getSettings } from '../calendar/calendar.service.js';
import { sendPdf } from '../reports/export.js';

const router = Router();
// What is owed to Variable-X this month: branch managers and administrators see it on the dashboard.
router.get('/due', requirePermission('vendor.due'), asyncHandler(async (_req, res) => ok(res, await vendorDue())));
router.use(requirePermission('vendor.billing'));

router.get('/', asyncHandler(async (_req, res) => ok(res, await vendorStatus())));
router.get('/bills/:id/invoice', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const d = await invoiceDetail(req.params.id);
  const s = await getSettings();
  sendPdf(res, `invoice-${d.invoiceNo}.pdf`, (doc) => vendorInvoicePdf(doc, d, { companyName: s.companyName, address: s.address, phone: s.phone, email: s.email }));
}));
router.post(
  '/bills/:id/pay',
  requirePermission('vendor.pay'),
  validate({ params: idParam, body: z.object({ momoReference: z.string().trim().min(4).max(80), receiptNo: z.string().trim().min(3).max(40), paidDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await payInvoice(req, req.params.id, req.body))),
);

// The yearly plan: 12 months for the price of 10. Asked for, and withdrawn while unpaid, by whoever pays the bill.
router.post('/year', requirePermission('vendor.pay'), asyncHandler(async (req, res) => ok(res, await requestYearInvoice(req), undefined, 201)));
router.post('/bills/:id/cancel', requirePermission('vendor.pay'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await cancelYearInvoice(req, req.params.id))));

export default router;
