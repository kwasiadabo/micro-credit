/**
 * For the software vendor (Variable-X), not the company's staff: see the bill payments waiting for confirmation and
 * confirm or refuse each one. Authorised by the vendor's own key (VENDOR_CONFIRM_KEY, header X-Vendor-Key); there
 * is no sign-in. Without a key set the routes answer 404 VENDOR_CONFIRM_OFF.
 *
 *   curl -H "X-Vendor-Key: $KEY" https://<company>/api/v1/vendor-confirm
 *   curl -H "X-Vendor-Key: $KEY" -H 'Content-Type: application/json' \
 *     -d '{"action":"CONFIRM","receiptNo":"VXR-0012"}' https://<company>/api/v1/vendor-confirm/7
 */
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import env from '../../config/env.js';
import { AppError, notFound, unauthorized } from '../../lib/errors.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { idParam } from '../../lib/schemas.js';
import { validate } from '../../middleware/validate.js';
import { awaitingConfirmation, confirmInvoice } from './vendor.service.js';
import { findReceipt, receiptRegister } from './receipts.js';

const digest = (v) => crypto.createHash('sha256').update(String(v ?? '')).digest();

/** The vendor's key, compared in constant time. */
export function vendorKey(req, _res, next) {
  if (!env.VENDOR_CONFIRM_KEY) return next(new AppError(404, 'VENDOR_CONFIRM_OFF', 'Confirming bill payments is not set up on this server (VENDOR_CONFIRM_KEY)'));
  if (!crypto.timingSafeEqual(digest(req.get('x-vendor-key')), digest(env.VENDOR_CONFIRM_KEY))) return next(unauthorized('Vendor key required'));
  req.vendor = true;
  next();
}

const router = Router();
router.use(vendorKey);
router.get('/', asyncHandler(async (_req, res) => ok(res, await awaitingConfirmation())));
// Every receipt number this company's system has issued (optionally one month), and a single number looked up.
router.get('/receipts', validate({ query: z.object({ period: z.string().regex(/^\d{4}-\d{2}$/).optional() }) }), asyncHandler(async (req, res) => ok(res, await receiptRegister(req.validatedQuery))));
router.get('/receipts/:receiptNo', asyncHandler(async (req, res) => {
  const r = await findReceipt(req.params.receiptNo);
  if (!r) throw notFound('Receipt number');
  ok(res, r);
}));
router.post(
  '/:id',
  validate({
    params: idParam,
    body: z.discriminatedUnion('action', [
      z.object({ action: z.literal('CONFIRM'), receiptNo: z.string().trim().min(1).max(40) }),
      z.object({ action: z.literal('REJECT'), reason: z.string().trim().min(3).max(300) }),
    ]),
  }),
  asyncHandler(async (req, res) => ok(res, await confirmInvoice(req, req.params.id, { ...req.body, via: 'KEY' }))),
);

export default router;
