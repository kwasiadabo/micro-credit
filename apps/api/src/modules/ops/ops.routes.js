import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { Op } from 'sequelize';
import { z } from 'zod';
import { BROADCAST_LOAN_FILTERS, BROADCAST_MAX, SENDER_ID_RE, SMS_TYPES, can, companyWide, portfolioOnly } from '@mc/shared';
import { assertInScope, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { today } from '../../lib/time.js';
import { CollectionAction, CommissionRun, Customer, Loan, MomoTransaction, SmsMessage, User } from '../../models/index.js';
import { opsSettings, updateOpsSettings } from './settings.js';
import { dailyReminders, dispatch, dispatchSoon, forgetSender, queueSms, testSms } from '../sms/sms.service.js';
import { listBroadcasts, previewBroadcast, sendBroadcast } from '../sms/broadcast.service.js';
import { holidayGreetings, nextHolidayGreeting } from '../sms/holiday.service.js';
import { textsFor } from '../sms/allowance.js';
import { recordDelivery, validToken } from '../sms/delivery.js';
import { checkTransaction, startCollection, startPayout } from '../momo/momo.service.js';
import { ACTION_TYPES, OUTCOMES, assignRecovery, followupQueue, logAction } from '../followup/followup.service.js';
import { approveCommissionRun, createCommissionRun, officerPerformance } from '../performance/performance.service.js';
import { collectionSheet } from '../collections/collections.service.js';
import { assertMayCollect } from '../collections/accounts.service.js';
import { postRepayment } from '../repayments/repayments.service.js';
import env from '../../config/env.js';

const router = Router();
const id = z.coerce.number().int().positive();
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

// --- Settings ----------------------------------------------------------------------------------------
router.get('/settings', asyncHandler(async (_req, res) => ok(res, { ...(await opsSettings()), smsProvider: env.SMS_PROVIDER, smsDefaultSender: env.SMS_SENDER_ID, momoMode: env.MOMO_MODE })));
router.put(
  '/settings',
  requirePermission('ops.settings'),
  validate({
    body: z.object({
      sms: z.object({
        enabled: z.boolean().optional(),
        types: z.partialRecord(z.enum(Object.keys(SMS_TYPES)), z.boolean()).optional(),
        senderId: z.union([z.literal('').transform(() => null), z.string().trim().regex(SENDER_ID_RE, 'Sender ID: 3 to 11 letters, digits, spaces, dashes, dots or &')]).nullable().optional(),
        reviewBulk: z.boolean().optional(),
        morningReview: z.boolean().optional(),
        templates: z.record(z.enum(['REPAYMENT', 'REVERSAL', 'DISBURSEMENT', 'DUE_REMINDER', 'ARREARS', 'PROMISE']), z.string().trim().min(5).max(480)).optional(),
        reminderDaysBefore: z.coerce.number().int().min(0).max(7).optional(),
        arrearsDays: z.array(z.coerce.number().int().min(1).max(365)).max(10).optional(),
        holidayGreetings: z.object({ enabled: z.boolean().optional(), staff: z.boolean().optional(), template: z.string().trim().min(5).max(480).optional() }).optional(),
        quietHours: z.object({ enabled: z.boolean(), from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM'), to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM') }).optional(),
        receiptCheck: z.object({ text: z.string().trim().min(10).max(160).optional(), DISBURSEMENT: z.boolean().optional(), DUE_REMINDER: z.boolean().optional() }).optional(),
      }).optional(),
      approvals: z.object({
        limits: z.record(z.string(), moneyInput.nullable()).optional(),
        committeeFrom: moneyInput.nullable().optional(),
        secondApprover: z.boolean().optional(),
        productLimits: z.record(z.string().regex(/^\d+$/), moneyInput).optional(),
        branchLimits: z.record(z.string().regex(/^\d+$/), moneyInput).optional(),
        approverCannotDisburse: z.boolean().optional(),
        restructureHeadOfficeFrom: moneyInput.nullable().optional(),
      }).optional(),
      fieldApp: z.object({ enabled: z.boolean() }).optional(),
      askSikaDesk: z.object({ enabled: z.boolean() }).optional(),
      sikaba: z.object({ enabled: z.boolean() }).optional(),
      settlement: z.object({ rebatePct: z.coerce.number().min(0).max(100) }).optional(),
      collections: z.object({
        eveningAlert: z.boolean().optional(),
        eveningAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM').optional(),
        blockAfterDays: z.coerce.number().int().min(1).max(30).nullable().optional(),
      }).optional(),
      commission: z.object({ ratePct: z.coerce.number().min(0).max(100).optional(), par30FullUpTo: z.coerce.number().min(0).max(100).optional(), par30ZeroFrom: z.coerce.number().min(0).max(100).optional() }).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const saved = await updateOpsSettings(req, req.body);
    forgetSender();
    ok(res, saved);
  }),
);

// --- SMS ---------------------------------------------------------------------------------------------
router.get('/sms', requirePermission('sms.manage'), validate({ query: z.object({ ...pageQuery, status: z.enum(['REVIEW', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED', 'CANCELLED']).optional(), customerId: id.optional(), broadcastId: id.optional(), delivery: z.enum(['DELIVERED', 'NOT_DELIVERED', 'NONE']).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  const where = { ...(q.status && { status: q.status }), ...(q.customerId && { customerId: q.customerId }), ...(q.broadcastId && { broadcastId: q.broadcastId }) };
  if (q.delivery) Object.assign(where, q.delivery === 'NONE' ? { status: 'SENT', delivery: { [Op.or]: [null, 'PENDING', 'OTHER'] } } : { delivery: q.delivery });
  if (q.q) where[Op.or] = [{ phone: { [Op.like]: `%${q.q}%` } }, { body: { [Op.like]: `%${q.q}%` } }];
  const branchScope = companyWide(req.user) ? {} : { branchId: req.user.branchId };
  const { rows, count } = await SmsMessage.findAndCountAll({ where, include: [{ model: Customer, as: 'customer', where: branchScope, required: !!branchScope.branchId, attributes: ['id', 'customerNo', 'firstName', 'lastName'] }, { model: User, as: 'user', attributes: ['id', 'name'] }], order: [['id', 'DESC']], ...pageOpts(q) });
  ok(res, rows, pageMeta(q, count));
}));
router.post('/sms', requirePermission('sms.manage'), validate({ body: z.object({ customerId: id, loanId: id.optional().nullable(), message: z.string().trim().min(3).max(480) }) }), asyncHandler(async (req, res) => {
  const c = await Customer.findByPk(req.body.customerId);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  const sms = (await opsSettings()).sms;
  if (!sms.enabled) throw badRequest('Text messages are switched off (Operations settings → Text messages)');
  if (sms.types?.CUSTOM === false) throw badRequest('The company does not subscribe to messages written by staff (Operations settings → Text messages)');
  if (c.smsOptOut) throw badRequest(`${c.firstName} has asked not to get text messages (switch them back on from the customer's page)`);
  const loan = req.body.loanId ? await Loan.findByPk(req.body.loanId) : null;
  const m = await queueSms({ customer: c, loan, event: 'CUSTOM', body: req.body.message, createdBy: req.user.id });
  await audit(req, 'sms.send', 'Customer', c.id, { messageId: m.id });
  created(res, m);
}));
/** Messages waiting for review (or not yet sent) that this user may act on, by id. */
async function pickMessages(req, ids, statuses) {
  const branchScope = companyWide(req.user) ? {} : { branchId: req.user.branchId };
  return SmsMessage.findAll({ where: { id: ids, status: statuses }, include: [{ model: Customer, as: 'customer', where: branchScope, required: !!branchScope.branchId, attributes: ['id'] }] });
}
const idsBody = z.object({ ids: z.array(id).min(1).max(1000) });

/** Send the selected messages that are waiting for review. */
router.post('/sms/release', requirePermission('sms.manage'), validate({ body: idsBody }), asyncHandler(async (req, res) => {
  const msgs = await pickMessages(req, req.body.ids, ['REVIEW']);
  if (msgs.length) await SmsMessage.update({ status: 'QUEUED' }, { where: { id: msgs.map((m) => m.id) } });
  await audit(req, 'sms.release', 'SmsMessage', null, { count: msgs.length, ids: msgs.map((m) => m.id) });
  dispatchSoon();
  ok(res, { released: msgs.length });
}));

/** Take customers off: the selected messages are cancelled and never sent. */
router.post('/sms/remove', requirePermission('sms.manage'), validate({ body: idsBody }), asyncHandler(async (req, res) => {
  const msgs = await pickMessages(req, req.body.ids, ['REVIEW', 'QUEUED']);
  if (msgs.length) await SmsMessage.update({ status: 'CANCELLED', error: `Removed by ${req.user.name}` }, { where: { id: msgs.map((m) => m.id), status: ['REVIEW', 'QUEUED'] } });
  await audit(req, 'sms.remove', 'SmsMessage', null, { count: msgs.length, ids: msgs.map((m) => m.id) });
  ok(res, { removed: msgs.length });
}));

// --- Broadcast: one message to many customers and/or staff --------------------------------------------
const audienceSchema = z.object({
  customers: z.object({
    branchId: id.optional().nullable(),
    officerId: id.optional().nullable(),
    status: z.enum(['ACTIVE', 'ANY']).default('ACTIVE'),
    loans: z.enum(Object.keys(BROADCAST_LOAN_FILTERS)).default('ALL'),
  }).nullable().optional(),
  staff: z.object({
    roles: z.array(z.string().trim().max(20)).max(50).default([]),
    branchId: id.optional().nullable(),
  }).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
});
const broadcastBody = z.object({ message: z.string().trim().min(3, 'Write the message').max(BROADCAST_MAX), audience: audienceSchema, expectedTotal: z.number().int().min(0).optional() });
router.post('/sms/broadcasts/preview', requirePermission('sms.broadcast'), validate({ body: broadcastBody.extend({ message: z.string().max(BROADCAST_MAX).default('') }) }), asyncHandler(async (req, res) => ok(res, await previewBroadcast(req, req.body))));
router.post('/sms/broadcasts', requirePermission('sms.broadcast'), validate({ body: broadcastBody }), asyncHandler(async (req, res) => created(res, await sendBroadcast(req, req.body))));
/** The company's texts this month: included, sent, left and extra texts for next month's bill (for anyone who sends or manages texts). */
router.get('/sms/texts', (req, _res, next) => next(['sms.manage', 'sms.broadcast', 'ops.settings'].some((p) => can(req.user, p)) ? undefined : forbidden('You cannot see the text balance')), asyncHandler(async (_req, res) => ok(res, await textsFor())));

router.get('/sms/broadcasts', requirePermission('sms.broadcast'), validate({ query: z.object(pageQuery) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  const { rows, count } = await listBroadcasts(req, pageOpts(q));
  ok(res, rows, pageMeta(q, count));
}));

// Holiday greetings: what goes out next, and sending today's now (once per holiday, like the 08:00 job).
router.get('/sms/holiday-greetings/next', requirePermission('ops.settings'), asyncHandler(async (_req, res) => ok(res, await nextHolidayGreeting())));
router.post('/sms/holiday-greetings', requirePermission('ops.settings'), asyncHandler(async (_req, res) => ok(res, await holidayGreetings())));

// SMS check: send one text straight to the provider and show its exact reply (for setting up and fault-finding).
router.post(
  '/sms/test',
  requirePermission('ops.settings'),
  rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: true, legacyHeaders: false }),
  validate({ body: z.object({ phone: z.string().trim().min(9).max(20), message: z.string().trim().min(3).max(160).optional() }) }),
  asyncHandler(async (req, res) => {
    const r = await testSms(req.body.phone, req.body.message ?? `SMS test from ${req.user.name} via the loan app. If you received this, text messages work.`);
    await audit(req, 'sms.test', 'SmsMessage', null, { phone: r.numberSentAs, accepted: r.accepted, error: r.error });
    ok(res, r);
  }),
);
router.post('/sms/dispatch', requirePermission('ops.settings'), asyncHandler(async (_req, res) => ok(res, await dispatch())));
router.post('/sms/reminders', requirePermission('ops.settings'), asyncHandler(async (_req, res) => ok(res, await dailyReminders())));

// --- MTN MoMo ----------------------------------------------------------------------------------------
router.post('/momo/collect', requirePermission('momo.use'), validate({ body: z.object({ loanId: id, amount: positiveMoney, phone: optionalString(20) }) }), asyncHandler(async (req, res) => created(res, await startCollection(req, req.body.loanId, req.body))));
router.post('/momo/payout', requirePermission('loans.disburse'), validate({ body: z.object({ loanId: id, phone: optionalString(20), disbursementDate: isoDate.optional(), firstRepaymentDate: isoDate.optional().nullable() }) }), asyncHandler(async (req, res) => created(res, await startPayout(req, req.body.loanId, req.body))));
router.post('/momo/:referenceId/check', requirePermission('momo.use'), validate({ params: z.object({ referenceId: z.string().uuid() }) }), asyncHandler(async (req, res) => {
  const tx = await MomoTransaction.findOne({ where: { referenceId: req.params.referenceId }, include: [{ model: Loan, as: 'loan' }] });
  if (!tx) throw notFound('Mobile money transaction');
  assertInScope(req.user, tx.loan);
  ok(res, await checkTransaction(req.params.referenceId));
}));

// --- Arrears follow-up -------------------------------------------------------------------------------
router.get('/followup', requirePermission('followup.log'), validate({ query: z.object({ due: z.enum(['today', 'none', 'all']).default('all'), mine: z.enum(['true']).optional(), branchId: id.optional(), officerId: id.optional(), minDpd: z.coerce.number().int().min(1).default(1) }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  ok(res, await followupQueue(req.user, { ...q, mine: q.mine === 'true' }));
}));
router.get('/loans/:id/actions', requirePermission('business.view'), validate({ params: idParam }), asyncHandler(async (req, res) => {
  const loan = await Loan.findByPk(req.params.id);
  if (!loan) throw notFound('Loan');
  if (loan.recoveryOfficerId !== req.user.id) assertInScope(req.user, loan);
  ok(res, await CollectionAction.findAll({ where: { loanId: loan.id }, include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }], order: [['id', 'DESC']] }));
}));
const actionBody = z.object({
  type: z.enum(ACTION_TYPES),
  outcome: z.enum(OUTCOMES).optional().nullable(),
  note: optionalString(1000),
  promiseDate: isoDate.optional().nullable(),
  promiseAmount: moneyInput.optional().nullable(),
  nextActionDate: isoDate.optional().nullable(),
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
  clientRef: optionalString(60),
});
router.post('/loans/:id/actions', requirePermission('followup.log'), validate({ params: idParam, body: actionBody }), asyncHandler(async (req, res) => created(res, await logAction(req, req.params.id, req.body))));
router.put('/loans/:id/recovery-officer', requirePermission('followup.assign'), validate({ params: idParam, body: z.object({ userId: id.nullable() }) }), asyncHandler(async (req, res) => ok(res, await assignRecovery(req, req.params.id, req.body))));

// --- Staff performance and commission ----------------------------------------------------------------
router.get('/performance', requirePermission('performance.view'), validate({ query: z.object({ from: isoDate.optional(), to: isoDate.optional(), branchId: id.optional() }) }), asyncHandler(async (req, res) => {
  const to = req.validatedQuery.to ?? today();
  const from = req.validatedQuery.from ?? `${to.slice(0, 7)}-01`;
  ok(res, { from, to, rows: await officerPerformance(req.user, { from, to, branchId: req.validatedQuery.branchId }) });
}));
router.get('/commission', requirePermission('commission.manage'), asyncHandler(async (_req, res) => ok(res, await CommissionRun.findAll({ include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }, { model: User, as: 'approver', attributes: ['id', 'name'] }], order: [['period', 'DESC']] }))));
router.post('/commission', requirePermission('commission.manage'), validate({ body: z.object({ period }) }), asyncHandler(async (req, res) => created(res, await createCommissionRun(req, req.body))));
router.post('/commission/:id/approve', requirePermission('commission.manage'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await approveCommissionRun(req, req.params.id))));
router.delete('/commission/:id', requirePermission('commission.manage'), validate({ params: idParam }), asyncHandler(async (req, res) => {
  const run = await CommissionRun.findByPk(req.params.id);
  if (!run) throw notFound('Commission');
  if (run.status !== 'DRAFT') throw badRequest('Only a draft can be discarded');
  await run.destroy();
  await audit(req, 'commission.discard', 'CommissionRun', run.id, { period: run.period });
  ok(res, { deleted: true });
}));

// --- Field app (works offline; syncs when there is signal) -------------------------------------------
router.get('/field/bundle', requirePermission('repayments.post'), asyncHandler(async (req, res) => {
  if (!(await opsSettings()).fieldApp?.enabled) throw forbidden('The Field app is switched off. An administrator can switch it on under Operations settings.');
  const date = today();
  await assertMayCollect(req.user);
  const sheet = await collectionSheet(req.user, { date, ...(portfolioOnly(req.user) ? { officerId: req.user.id } : {}) });
  ok(res, { date, downloadedAt: new Date().toISOString(), user: { id: req.user.id, name: req.user.name }, rows: sheet.rows });
}));
const syncItem = z.object({
  clientRef: z.string().trim().min(8).max(60),
  type: z.enum(['PAYMENT', 'ACTION']),
  loanId: id,
  capturedAt: z.string().datetime({ offset: true }).optional(),
  amount: positiveMoney.optional(),
  method: z.enum(['CASH', 'MOBILE_MONEY']).optional(),
  reference: optionalString(100),
  action: actionBody.omit({ clientRef: true }).optional(),
  confirmDuplicate: z.boolean().optional(), // the officer said it is a separate payment
});
router.post('/field/sync', requirePermission('repayments.post'), validate({ body: z.object({ items: z.array(syncItem).min(1).max(200) }) }), asyncHandler(async (req, res) => {
  const results = [];
  for (const item of req.body.items) {
    try {
      const day = item.capturedAt ? new Intl.DateTimeFormat('en-CA', { timeZone: env.TZ_BUSINESS }).format(new Date(item.capturedAt)) : today();
      if (item.type === 'PAYMENT') {
        if (!item.amount) throw badRequest('Amount missing');
        const r = await postRepayment(req, item.loanId, { amount: item.amount, method: item.method ?? 'CASH', paymentDate: day > today() ? today() : day, reference: item.reference ?? null, notes: 'Collected in the field (offline app)', clientRef: item.clientRef, confirmDuplicate: item.confirmDuplicate === true }, { byHand: true, onlyWhenDue: true, captured: true });
        results.push({ clientRef: item.clientRef, ok: true, receiptNo: r.receiptNo });
      } else {
        if (!can(req.user, 'followup.log')) throw forbidden();
        if (!item.action) throw badRequest('Action details missing');
        await logAction(req, item.loanId, { ...item.action, clientRef: item.clientRef });
        results.push({ clientRef: item.clientRef, ok: true });
      }
    } catch (err) {
      // The loan is no longer at the office (deleted, e.g. data cleared): the phone stops sending it and offers to remove it.
      if (err.code === 'NOT_FOUND') results.push({ clientRef: item.clientRef, ok: false, code: 'LOAN_GONE', error: 'This loan is no longer in the system (removed at the office). Check with the office, then remove it from the phone.' });
      else results.push({ clientRef: item.clientRef, ok: false, code: err.code ?? null, error: err.expose ? err.message : 'Could not be saved' });
    }
  }
  await audit(req, 'field.sync', 'User', req.user.id, { items: results.length, failed: results.filter((r) => !r.ok).length });
  ok(res, { results });
}));

export default router;

/** MTN calls this (no sign-in). The payload isn't trusted: it only triggers a status check with MTN. */
/** SMS delivery reports from the provider (public; the secret in the path proves it is the address we gave). */
export const smsDeliveryRouter = Router();
smsDeliveryRouter.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));
smsDeliveryRouter.use(express.urlencoded({ extended: false, limit: '256kb' }));
smsDeliveryRouter.all('/:token', asyncHandler(async (req, res) => {
  if (!validToken(req.params.token)) return res.status(404).json({ ok: false });
  const body = req.body && typeof req.body === 'object' && Object.keys(req.body).length ? req.body : null;
  const updated = await recordDelivery(body ?? req.query);
  return res.status(200).json({ ok: true, updated });
}));

export const momoCallbackRouter = Router();
momoCallbackRouter.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }));
momoCallbackRouter.all('/', asyncHandler(async (req, res) => {
  const ref = req.body?.referenceId ?? req.body?.externalId ?? req.query?.referenceId;
  if (typeof ref === 'string' && /^[0-9a-f-]{36}$/i.test(ref)) await checkTransaction(ref).catch(() => null);
  res.status(200).json({ ok: true });
}));

