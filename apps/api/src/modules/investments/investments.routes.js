import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { wordsWhere } from '../../lib/search.js';
import { today } from '../../lib/time.js';
import { addDays, addMonths } from '@mc/shared';
import { Branch, Customer, Investment, InvestmentPayment, InvestmentProduct, Investor, User } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';
import { RECEIPT_PAGE, sendPdf } from '../reports/export.js';
import {
  MATURITY_INSTRUCTIONS, MONEY_METHODS, PAYOUT_FREQUENCIES, approveInvestment, assertInvestmentScope, buildSchedule, captureInvestment, decideEarlyClose, earlyQuote, earnedTo,
  investmentDetail, investmentInclude, investmentScope, payPayment, processDue, rateForTerm, rejectInvestment, requestEarlyClose, saveInvestor, saveProduct,
  decideInstructionChange, pendingChangeWhere, requestInstructionChange,
} from './investments.service.js';
import { certificatePdf, investmentReceiptPdf, paymentAdvicePdf } from './documents.js';

const router = Router();
const id = z.coerce.number().int().positive();
router.use(requirePermission('investments.view'));

const pdfSettings = async () => {
  const s = await getSettings();
  return { companyName: s.companyName, address: s.address, phone: s.phone, logo: await pdfLogo('full') };
};

// --- Products and the tax rate -------------------------------------------------------------------------
const productBody = z.object({
  code: optionalString(20),
  name: z.string().trim().min(2).max(120),
  description: optionalString(1000),
  terms: z.array(z.object({ months: z.coerce.number().int().min(1).max(120), ratePct: z.coerce.number().min(0).max(200) })).min(1).max(20),
  payoutOptions: z.array(z.enum(PAYOUT_FREQUENCIES)).min(1),
  minAmount: moneyInput.default(0),
  maxAmount: moneyInput.nullable().optional(),
  earlyRatePct: z.coerce.number().min(0).max(200),
  maxRatePct: z.coerce.number().min(0).max(200).nullable().optional(),
  active: z.boolean().default(true),
});
router.get('/products', asyncHandler(async (req, res) => ok(res, await InvestmentProduct.findAll({ order: [['active', 'DESC'], ['name', 'ASC']] }))));
router.post('/products', requirePermission('investments.products'), validate({ body: productBody }), asyncHandler(async (req, res) => created(res, await saveProduct(req, null, req.body))));
router.put('/products/:id', requirePermission('investments.products'), validate({ params: idParam, body: productBody }), asyncHandler(async (req, res) => ok(res, await saveProduct(req, req.params.id, req.body))));

router.get('/settings', asyncHandler(async (req, res) => ok(res, { whtPct: Number((await getSettings()).investmentWhtPct ?? 8) })));
router.put('/settings', requirePermission('investments.products'), validate({ body: z.object({ whtPct: z.coerce.number().min(0).max(50) }) }), asyncHandler(async (req, res) => {
  const s = await getSettings();
  await s.update({ investmentWhtPct: String(req.body.whtPct) });
  await audit(req, 'investment_settings.update', 'Setting', 1, req.body);
  ok(res, { whtPct: req.body.whtPct });
}));

// --- Investors -----------------------------------------------------------------------------------------
const investorBody = z.object({
  type: z.enum(['INDIVIDUAL', 'COMPANY']).default('INDIVIDUAL'),
  name: z.string().trim().min(2).max(200),
  branchId: id.optional().nullable(),
  customerId: id.optional().nullable(),
  idType: optionalString(30),
  idNumber: optionalString(40),
  tin: optionalString(30),
  dateOfBirth: isoDate.optional().nullable(),
  phone: z.string().trim().min(9).max(30),
  email: z.string().trim().email().max(150).optional().nullable().or(z.literal('').transform(() => null)),
  address: optionalString(255),
  occupation: optionalString(120),
  contactPerson: optionalString(150),
  nextOfKinName: optionalString(150),
  nextOfKinPhone: optionalString(30),
  nextOfKinRelation: optionalString(60),
  payoutMethod: z.enum(MONEY_METHODS).default('CASH'),
  bankName: optionalString(120),
  bankBranch: optionalString(120),
  bankAccountName: optionalString(150),
  bankAccountNumber: optionalString(40),
  momoNumber: optionalString(30),
  momoName: optionalString(150),
  whtExempt: z.boolean().default(false),
  whtExemptReason: optionalString(255),
  smsOptOut: z.boolean().default(false),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  notes: optionalString(2000),
});

router.get('/investors', validate({ query: z.object({ ...pageQuery, branchId: id.optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  const where = { ...investmentScope(req.user) };
  if (q.branchId && where.branchId === undefined) where.branchId = q.branchId;
  if (q.status) where.status = q.status;
  const words = wordsWhere(q.q, ['name', 'investorNo', 'phone', 'idNumber', 'email']);
  if (words) Object.assign(where, words);
  const { rows, count } = await Investor.findAndCountAll({ where, include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }], order: [['id', 'DESC']], ...pageOpts(q) });
  const ids = rows.map((r) => r.id);
  const totals = new Map();
  if (ids.length) {
    for (const r of await Investment.findAll({ where: { investorId: ids, status: ['ACTIVE', 'PAYOUT_DUE'] }, attributes: ['investorId', [Investment.sequelize.fn('COUNT', Investment.sequelize.col('id')), 'n'], [Investment.sequelize.fn('SUM', Investment.sequelize.col('amount')), 'amount']], group: ['investorId'], raw: true })) totals.set(r.investorId, { count: Number(r.n), amount: Number(r.amount ?? 0) });
  }
  ok(res, rows.map((r) => ({ ...r.get({ plain: true }), running: totals.get(r.id) ?? { count: 0, amount: 0 } })), pageMeta(q, count));
}));
router.post('/investors', requirePermission('investments.capture'), validate({ body: investorBody }), asyncHandler(async (req, res) => created(res, await saveInvestor(req, null, req.body))));
router.put('/investors/:id', requirePermission('investments.capture'), validate({ params: idParam, body: investorBody }), asyncHandler(async (req, res) => ok(res, await saveInvestor(req, req.params.id, req.body))));
router.get('/investors/:id', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const inv = await Investor.findByPk(req.params.id, { include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName'] }] });
  if (!inv) throw notFound('Investor');
  assertInvestmentScope(req.user, inv);
  const investments = await Investment.findAll({ where: { investorId: inv.id }, include: [{ model: InvestmentProduct, as: 'product', attributes: ['id', 'code', 'name'] }], order: [['id', 'DESC']] });
  const out = inv.get({ plain: true });
  out.investments = investments.map((i) => ({ ...i.get({ plain: true }), earnedToDate: ['PENDING', 'REJECTED'].includes(i.status) ? 0 : earnedTo(i) }));
  const running = investments.filter((i) => ['ACTIVE', 'PAYOUT_DUE'].includes(i.status));
  out.summary = { running: running.length, invested: running.reduce((t, i) => t + i.amount, 0) };
  ok(res, out);
}));

// --- Investments ---------------------------------------------------------------------------------------
const STATUSES = ['PENDING', 'ACTIVE', 'PAYOUT_DUE', 'CLOSED', 'REJECTED'];
router.get('/', validate({ query: z.object({ ...pageQuery, status: z.enum(STATUSES).optional(), productId: id.optional(), investorId: id.optional(), branchId: id.optional(), maturingWithin: z.coerce.number().int().min(0).max(366).optional(), earlyClosePending: z.enum(['true']).optional(), changePending: z.enum(['true']).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  const where = { ...investmentScope(req.user) };
  if (q.branchId && where.branchId === undefined) where.branchId = q.branchId;
  for (const k of ['status', 'productId', 'investorId']) if (q[k]) where[k] = q[k];
  if (q.maturingWithin != null) { where.status = 'ACTIVE'; where.maturityDate = { [Op.lte]: new Date(Date.now() + q.maturingWithin * 86_400_000).toISOString().slice(0, 10) }; }
  if (q.earlyClosePending) { where.status = 'ACTIVE'; where.earlyCloseRequest = { [Op.ne]: null }; }
  if (q.changePending) { where.status = 'ACTIVE'; Object.assign(where, pendingChangeWhere); }
  const words = wordsWhere(q.q, ['investmentNo', 'receiptNo', '$investor.name$', '$investor.investorNo$', '$investor.phone$']);
  if (words) Object.assign(where, words);
  const { rows, count } = await Investment.findAndCountAll({ where, include: investmentInclude, order: [['id', 'DESC']], ...pageOpts(q), subQuery: false });
  ok(res, rows.map((i) => ({ ...i.get({ plain: true }), earnedToDate: ['PENDING', 'REJECTED'].includes(i.status) ? 0 : earnedTo(i) })), pageMeta(q, count));
}));

/** What an investment would earn, before capturing it. */
router.get('/preview', validate({ query: z.object({ productId: id, termMonths: z.coerce.number().int().min(1).max(120), amount: moneyInput, payoutFrequency: z.enum(PAYOUT_FREQUENCIES), startDate: isoDate.optional(), investorId: id.optional(), ratePct: z.coerce.number().min(0).max(200).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  const p = await InvestmentProduct.findByPk(q.productId);
  if (!p) throw notFound('Product');
  const standard = rateForTerm(p, q.termMonths);
  if (standard == null) return ok(res, null);
  const ratePct = q.ratePct != null ? String(q.ratePct) : standard;
  const investor = q.investorId ? await Investor.findByPk(q.investorId, { attributes: ['id', 'whtExempt'] }) : null;
  const whtPct = investor?.whtExempt ? 0 : Number((await getSettings()).investmentWhtPct ?? 8);
  const plan = buildSchedule({ amount: q.amount, ratePct, whtPct, startDate: q.startDate ?? today(), termMonths: q.termMonths, payoutFrequency: q.payoutFrequency });
  ok(res, { ratePct: Number(ratePct), standardRatePct: Number(standard), maxRatePct: p.maxRatePct != null ? Number(p.maxRatePct) : null, whtPct, ...plan });
}));

router.post('/', requirePermission('investments.capture'), validate({ body: z.object({
  investorId: id, productId: id, amount: positiveMoney, termMonths: z.coerce.number().int().min(1).max(120), payoutFrequency: z.enum(PAYOUT_FREQUENCIES), maturityInstruction: z.enum(MATURITY_INSTRUCTIONS).default('PAYOUT'),
  fundedBy: z.enum(MONEY_METHODS), bankAccountId: id.optional().nullable(), reference: optionalString(100), receivedDate: isoDate.optional(), notes: optionalString(500),
  ratePct: z.coerce.number().min(0).max(200).optional().nullable(), rateReason: optionalString(255),
}) }), asyncHandler(async (req, res) => created(res, await investmentDetail(req, (await captureInvestment(req, req.body)).id))));

/** Counts for the menu badge and dashboard. */
router.get('/summary', asyncHandler(async (req, res) => {
  await processDue({ asOf: today() });
  const scope = investmentScope(req.user);
  const due = await InvestmentPayment.findAll({ where: { status: 'DUE' }, include: [{ model: Investment, as: 'investment', attributes: ['id', 'branchId'], where: scope }], attributes: ['id', 'dueDate', 'net'] });
  const pending = await Investment.count({ where: { ...scope, status: 'PENDING' } });
  const earlyPending = await Investment.count({ where: { ...scope, status: 'ACTIVE', earlyCloseRequest: { [Op.ne]: null } } });
  const funds = await Investment.sum('amount', { where: { ...scope, status: ['ACTIVE', 'PAYOUT_DUE'] } });
  const changePending = await Investment.count({ where: { ...scope, status: 'ACTIVE', ...pendingChangeWhere } });
  ok(res, { payoutsDue: due.length, payoutsOverdue: due.filter((d) => d.dueDate < today()).length, payoutsAmount: due.reduce((t, d) => t + d.net, 0), pendingApproval: pending, earlyClosePending: earlyPending, changePending, fundsHeld: funds ?? 0 });
}));

/** The investments block on the main dashboard: position, what needs action, the next 30 days, six months of flows. */
router.get('/dashboard', asyncHandler(async (req, res) => {
  await processDue({ asOf: today() });
  const scope = investmentScope(req.user);
  const asOf = today();
  const in30 = addDays(asOf, 30);
  const monthStart = `${asOf.slice(0, 7)}-01`;
  const running = await Investment.findAll({ where: { ...scope, status: ['ACTIVE', 'PAYOUT_DUE'] }, attributes: ['id', 'amount', 'status', 'maturityDate', 'maturityInstruction', 'investorId'] });
  const active = running.filter((i) => i.status === 'ACTIVE');
  const invWhere = { model: Investment, as: 'investment', where: scope, include: investmentInclude };
  const due = await InvestmentPayment.findAll({ where: { status: 'DUE' }, include: [invWhere], order: [['dueDate', 'ASC'], ['id', 'ASC']] });
  const maturing = active.filter((i) => i.maturityDate <= in30);
  const finals = maturing.length ? await InvestmentPayment.findAll({ where: { investmentId: maturing.map((i) => i.id), kind: 'MATURITY' }, attributes: ['investmentId', 'interest', 'wht'] }) : [];
  const fin = new Map(finals.map((p) => [p.investmentId, p.interest - p.wht]));
  const cash = maturing.reduce((t, i) => t + (i.maturityInstruction === 'PAYOUT' ? i.amount + (fin.get(i.id) ?? 0) : i.maturityInstruction === 'ROLLOVER_PRINCIPAL' ? fin.get(i.id) ?? 0 : 0), 0);
  const nextMaturities = await Investment.findAll({ where: { ...scope, status: 'ACTIVE', maturityDate: { [Op.lte]: in30 } }, include: investmentInclude, order: [['maturityDate', 'ASC'], ['id', 'ASC']], limit: 5 });
  const paidThisMonth = await InvestmentPayment.findAll({ where: { status: 'PAID', paidDate: { [Op.gte]: monthStart } }, attributes: ['interest', 'wht', 'net'], include: [{ model: Investment, as: 'investment', attributes: ['id'], where: scope }] });
  // Six months: new money in (not rollovers) and money paid out to investors.
  const months = Array.from({ length: 6 }, (_, k) => addMonths(monthStart, k - 5).slice(0, 7));
  const from = `${months[0]}-01`;
  const inflow = await Investment.findAll({ where: { ...scope, receivedDate: { [Op.gte]: from }, fundedBy: { [Op.ne]: 'ROLLOVER' }, status: { [Op.ne]: 'REJECTED' } }, attributes: ['receivedDate', 'amount'] });
  const outflow = await InvestmentPayment.findAll({ where: { status: 'PAID', paidDate: { [Op.gte]: from } }, attributes: ['paidDate', 'net'], include: [{ model: Investment, as: 'investment', attributes: ['id'], where: scope }] });
  const trend = months.map((m) => ({ month: m, invested: inflow.filter((i) => i.receivedDate.startsWith(m)).reduce((t, i) => t + i.amount, 0), paidOut: outflow.filter((p) => p.paidDate.startsWith(m)).reduce((t, p) => t + p.net, 0) }));
  const overdue = due.filter((p) => p.dueDate < asOf);
  ok(res, {
    asOf,
    fundsHeld: running.reduce((t, i) => t + i.amount, 0),
    running: active.length,
    investors: new Set(running.map((i) => i.investorId)).size,
    pendingApproval: await Investment.count({ where: { ...scope, status: 'PENDING' } }),
    earlyClosePending: await Investment.count({ where: { ...scope, status: 'ACTIVE', earlyCloseRequest: { [Op.ne]: null } } }),
    changePending: await Investment.count({ where: { ...scope, status: 'ACTIVE', ...pendingChangeWhere } }),
    payouts: { count: due.length, amount: due.reduce((t, p) => t + p.net, 0), overdue: overdue.length, overdueAmount: overdue.reduce((t, p) => t + p.net, 0) },
    maturing30: { count: maturing.length, principal: maturing.reduce((t, i) => t + i.amount, 0), cash },
    thisMonth: { interest: paidThisMonth.reduce((t, p) => t + p.interest, 0), wht: paidThisMonth.reduce((t, p) => t + p.wht, 0), paid: paidThisMonth.reduce((t, p) => t + p.net, 0) },
    trend,
    nextMaturities: nextMaturities.map((i) => ({ id: i.id, investmentNo: i.investmentNo, investor: i.investor?.name, amount: i.amount, maturityDate: i.maturityDate, instruction: i.maturityInstruction })),
    duePayouts: due.slice(0, 5).map((p) => ({ id: p.id, investmentId: p.investment.id, investmentNo: p.investment.investmentNo, investor: p.investment.investor?.name, kind: p.kind, dueDate: p.dueDate, net: p.net })),
  });
}));

/** Payments due to investors, oldest first (everything due up to today is brought in first). */
router.get('/payouts', validate({ query: z.object({ branchId: id.optional(), q: z.string().trim().max(100).optional(), status: z.enum(['DUE', 'PAID']).default('DUE'), from: isoDate.optional(), to: isoDate.optional() }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  await processDue({ asOf: today() });
  const invWhere = { ...investmentScope(req.user) };
  if (q.branchId && invWhere.branchId === undefined) invWhere.branchId = q.branchId;
  const words = wordsWhere(q.q, ['$investment.investmentNo$', '$investment.investor.name$', '$investment.investor.investorNo$', '$investment.investor.phone$']);
  const where = { status: q.status, ...(words ?? {}) };
  if (q.status === 'PAID' && (q.from || q.to)) where.paidDate = { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) };
  const rows = await InvestmentPayment.findAll({
    where,
    include: [{ model: Investment, as: 'investment', where: invWhere, include: investmentInclude }, { model: User, as: 'payer', attributes: ['id', 'name'] }],
    order: q.status === 'DUE' ? [['dueDate', 'ASC'], ['id', 'ASC']] : [['paidDate', 'DESC'], ['id', 'DESC']],
    limit: 500,
  });
  ok(res, rows);
}));

router.post('/payments/:id/pay', requirePermission('investments.pay'), validate({ params: idParam, body: z.object({ method: z.enum(MONEY_METHODS), bankAccountId: id.optional().nullable(), reference: optionalString(100), paidDate: isoDate.optional() }) }), asyncHandler(async (req, res) => ok(res, await payPayment(req, req.params.id, req.body))));

router.get('/payments/:id/advice', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const p = await InvestmentPayment.findByPk(req.params.id, { include: [{ model: User, as: 'payer', attributes: ['id', 'name'] }] });
  if (!p || p.status !== 'PAID') throw notFound('Payment advice');
  const inv = await Investment.findByPk(p.investmentId, { include: investmentInclude });
  assertInvestmentScope(req.user, inv);
  const settings = await pdfSettings();
  sendPdf(res, `advice-${p.adviceNo}.pdf`, (doc) => paymentAdvicePdf(doc, inv, p, settings), { size: RECEIPT_PAGE });
}));

router.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await investmentDetail(req, req.params.id))));
router.post('/:id/approve', requirePermission('investments.approve'), validate({ params: idParam }), asyncHandler(async (req, res) => {
  await approveInvestment(req, req.params.id);
  ok(res, await investmentDetail(req, req.params.id));
}));
router.post('/:id/reject', requirePermission('investments.approve'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(255) }) }), asyncHandler(async (req, res) => {
  await rejectInvestment(req, req.params.id, req.body);
  ok(res, await investmentDetail(req, req.params.id));
}));
router.get('/:id/early-quote', validate({ params: idParam, query: z.object({ date: isoDate.optional() }) }), asyncHandler(async (req, res) => {
  const inv = await Investment.findByPk(req.params.id);
  if (!inv) throw notFound('Investment');
  assertInvestmentScope(req.user, inv);
  ok(res, await earlyQuote(inv, req.validatedQuery.date ?? today()));
}));
router.post('/:id/early-close', requirePermission('investments.capture'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(255), date: isoDate.optional() }) }), asyncHandler(async (req, res) => {
  await requestEarlyClose(req, req.params.id, req.body);
  ok(res, await investmentDetail(req, req.params.id));
}));
router.post('/:id/early-close/decide', requirePermission('investments.approve'), validate({ params: idParam, body: z.object({ approve: z.boolean(), notes: optionalString(255) }) }), asyncHandler(async (req, res) => {
  await decideEarlyClose(req, req.params.id, req.body);
  ok(res, await investmentDetail(req, req.params.id));
}));
router.post('/:id/instruction', requirePermission('investments.capture'), validate({ params: idParam, body: z.object({ instruction: z.enum(MATURITY_INSTRUCTIONS), reason: z.string().trim().min(5).max(255) }) }), asyncHandler(async (req, res) => {
  await requestInstructionChange(req, req.params.id, req.body);
  ok(res, await investmentDetail(req, req.params.id));
}));
router.post('/:id/instruction/decide', requirePermission('investments.approve'), validate({ params: idParam, body: z.object({ approve: z.boolean(), notes: optionalString(255) }) }), asyncHandler(async (req, res) => {
  await decideInstructionChange(req, req.params.id, req.body);
  ok(res, await investmentDetail(req, req.params.id));
}));
router.get('/:id/certificate', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const inv = await investmentDetail(req, req.params.id);
  if (['PENDING', 'REJECTED'].includes(inv.status)) throw notFound('Certificate (issued once the investment is approved)');
  const settings = await pdfSettings();
  sendPdf(res, `certificate-${inv.investmentNo}.pdf`, (doc) => certificatePdf(doc, inv, settings));
}));
router.get('/:id/receipt', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const inv = await investmentDetail(req, req.params.id);
  if (!inv.receiptNo) throw notFound('Receipt (a rollover brings no new money)');
  const settings = await pdfSettings();
  sendPdf(res, `receipt-${inv.receiptNo}.pdf`, (doc) => investmentReceiptPdf(doc, inv, settings), { size: RECEIPT_PAGE });
}));

export default router;
