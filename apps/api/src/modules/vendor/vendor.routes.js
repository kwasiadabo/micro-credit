import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { idParam } from '../../lib/schemas.js';
import { cancelYearInvoice, invoiceDetail, requestYearInvoice, settlePayment, startPayment, vendorDue, vendorStatus } from './vendor.service.js';
import { signatureOk } from './paystack.js';
import logger from '../../lib/logger.js';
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
// Paying through Paystack: start (the checkout address), then check where it stands (on return from the checkout).
router.post('/bills/:id/paystack', requirePermission('vendor.pay'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await startPayment(req, req.params.id))));
const reference = z.object({ reference: z.string().trim().regex(/^VXP-\d+-[0-9a-f]{12}$/, 'Not a SikaDesk payment reference') });
router.post('/payments/check', validate({ body: reference }), asyncHandler(async (req, res) => ok(res, await settlePayment(req.body.reference))));

// The yearly plan: 12 months for the price of 10. Asked for, and withdrawn while unpaid, by whoever pays the bill.
router.post('/year', requirePermission('vendor.pay'), asyncHandler(async (req, res) => ok(res, await requestYearInvoice(req), undefined, 201)));
router.post('/bills/:id/cancel', requirePermission('vendor.pay'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await cancelYearInvoice(req, req.params.id))));

export default router;

/**
 * Paystack's webhook (no sign-in): signed with the secret key; a successful charge only makes us ask Paystack where
 * that payment stands (settlePayment), so nothing in the message itself is trusted.
 */
export const paystackWebhook = Router();
paystackWebhook.post('/', asyncHandler(async (req, res) => {
  if (!signatureOk(req.rawBody, req.get('x-paystack-signature'))) return res.sendStatus(401);
  const ref = req.body?.data?.reference;
  if (req.body?.event === 'charge.success' && typeof ref === 'string' && /^VXP-\d+-[0-9a-f]{12}$/.test(ref)) {
    await settlePayment(ref).catch((err) => logger.error({ err, reference: ref }, 'Paystack webhook: settling failed'));
  }
  return res.sendStatus(200);
}));
