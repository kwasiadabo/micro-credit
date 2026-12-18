/**
 * The vendor's link (no sign-in): https://<company>/vendor-check/<code>, sent by text when a company records a
 * payment. It shows that the receipt number was issued by this company's SikaDesk and the payment's details, for
 * the vendor to match against its mobile money; then the vendor confirms or refuses it. The code is long and random,
 * stored only as a hash, works for one decision and lapses after 30 days.
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import env from '../../config/env.js';
import { notFound } from '../../lib/errors.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { validate } from '../../middleware/validate.js';
import { getSettings } from '../calendar/calendar.service.js';
import { receiptForCode } from './receipts.js';
import { confirmInvoice, invoiceNo } from './vendor.service.js';
import { VendorInvoice } from '../../models/index.js';

const router = Router();
router.use(rateLimit({ windowMs: 60_000, limit: env.isTest ? 1_000_000 : 30, standardHeaders: true, legacyHeaders: false }));

async function load(code) {
  const r = await receiptForCode(code);
  if (!r) throw notFound('Link');
  const inv = r.invoiceId ? await VendorInvoice.findByPk(r.invoiceId) : null;
  const open = r.status === 'ASSIGNED' && r.checkExpiresAt > new Date();
  return { r, inv, open };
}

router.get('/:code', asyncHandler(async (req, res) => {
  const { r, inv, open } = await load(req.params.code);
  const s = await getSettings();
  ok(res, {
    company: s.companyName,
    receiptNo: r.receiptNo, issuedFor: r.period, issuedAt: r.createdAt, issuedByThisSystem: true, assignedAt: r.assignedAt,
    invoiceNo: inv ? invoiceNo(inv.period) : null, kind: inv?.kind ?? null, coversFrom: inv?.coversFrom ?? null, coversTo: inv?.coversTo ?? null,
    amount: r.amount, momoReference: r.momoReference, paidDate: r.paidDate,
    status: open ? 'WAITING' : r.status === 'ASSIGNED' ? 'EXPIRED' : r.status, decidedAt: r.decidedAt, refusedReason: r.refusedReason,
    vendor: { name: env.VENDOR_NAME, momoNumber: env.VENDOR_MOMO_NUMBER },
  });
}));

router.post(
  '/:code',
  validate({ body: z.discriminatedUnion('action', [z.object({ action: z.literal('CONFIRM') }), z.object({ action: z.literal('REJECT'), reason: z.string().trim().min(3).max(300) })]) }),
  asyncHandler(async (req, res) => {
    const { r, open } = await load(req.params.code);
    if (!open) throw notFound('Payment waiting for confirmation');
    const out = await confirmInvoice(req, r.invoiceId, { ...req.body, receiptNo: r.receiptNo, via: 'LINK' });
    ok(res, { status: out.status === 'PAID' ? 'CONFIRMED' : 'REFUSED' });
  }),
);

export default router;
