import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import env from '../../config/env.js';
import { sniffType } from '../../lib/files.js';
import { sendPdf } from '../reports/export.js';
import { voucherPdf } from '../reports/documents.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';
import { approveEntry, createManualJournal, createTransfer, createVoucher, rejectEntry, reverseEntry } from './entries.service.js';
import { approveCount, cashPosition, createCount, expectedCash, rejectCount } from './cash.service.js';
import { autoMatch, importStatement, matchLine, recordFromStatement, reconciliation, unmatchLine } from './bank.service.js';
import { classificationDays, closePeriod, provisionPreview, provisionRates, runProvision, updateBookSettings, yearEnd } from './close.service.js';
import { Op } from 'sequelize';
import { z } from 'zod';
import { can, nextGlCode, companyWide } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney, signedMoney } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { today } from '../../lib/time.js';
import { BankStatementLine, Branch, CashCount, CompanyBankAccount, GlAccount, Journal, JournalLine, User } from '../../models/index.js';
import { ACCOUNT_TYPES, accountTotals, bookSettings, cashAccount, bankGlAccount, ensureChart, signedBalance } from './gl.service.js';
import { SYSTEM_COMPUTED, controlCheck, openBooks, systemOpeningLines } from './accounting.service.js';

const router = Router();
// Cashiers reach only the cash-count screens; everything else needs accounting.view.
router.use((req, res, next) => {
  if (req.path.startsWith('/cash-counts') && can(req.user, 'accounting.cashcount')) return next();
  return requirePermission('accounting.view')(req, res, next);
});
const id = z.coerce.number().int().positive();
/** Branch managers see their own branch; the accountant, admin and auditor the whole company. */
const branchFor = (user, requested) => (companyWide(user) ? requested : user.branchId);

/** Cash-in-hand accounts for every branch and ledger accounts for every company bank account exist. */
async function ensureCashAndBank() {
  await ensureChart();
  for (const b of await Branch.findAll({ where: { active: true } })) await cashAccount(b.id);
  for (const ba of await CompanyBankAccount.findAll({ where: { active: true } })) await bankGlAccount(ba.id);
}

router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    const s = await bookSettings();
    ok(res, { booksOpenedDate: s.booksOpenedDate, booksClosedThrough: s.booksClosedThrough, financialYearStartMonth: s.financialYearStartMonth, voucherApprovalLimit: s.voucherApprovalLimit, control: await controlCheck() });
  }),
);

// --- Chart of accounts -------------------------------------------------------------------------------
router.get(
  '/accounts',
  validate({ query: z.object({ asOf: isoDate.optional(), branchId: id.optional(), includeInactive: z.enum(['true', 'false']).optional() }) }),
  asyncHandler(async (req, res) => {
    await ensureCashAndBank();
    const q = req.validatedQuery;
    const accounts = await GlAccount.findAll({
      where: q.includeInactive === 'true' ? {} : { active: true },
      include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: CompanyBankAccount, as: 'bankAccount', attributes: ['id', 'bankName', 'accountNumber'] }],
      order: [['code', 'ASC']],
    });
    const totals = await accountTotals({ to: q.asOf ?? today(), branchId: branchFor(req.user, q.branchId) });
    ok(res, accounts.map((a) => {
      const t = totals.get(a.id) ?? { debit: 0, credit: 0 };
      return { ...a.get({ plain: true }), balance: signedBalance(a.type, t.debit, t.credit), system: !!a.systemKey };
    }));
  }),
);

const accountBody = z.object({
  code: z.string().trim().regex(/^[0-9A-Za-z.-]{2,20}$/, 'Use 2–20 letters, digits, dots or dashes').optional().nullable().or(z.literal('').transform(() => null)), // blank = next free number
  name: z.string().trim().min(2).max(120),
  type: z.enum(ACCOUNT_TYPES),
  description: optionalString(255),
  isCash: z.boolean().optional(),
});

router.post(
  '/accounts',
  requirePermission('accounting.manage'),
  validate({ body: accountBody }),
  asyncHandler(async (req, res) => {
    if (!req.body.code) req.body.code = nextGlCode(req.body.type, (await GlAccount.findAll({ attributes: ['code'], raw: true })).map((r) => r.code));
    if (await GlAccount.findOne({ where: { code: req.body.code } })) throw conflict(`Account code ${req.body.code} is already used`, 'DUPLICATE_CODE');
    const a = await GlAccount.create({ ...req.body, isCash: req.body.isCash ?? false, active: true });
    await audit(req, 'gl_account.create', 'GlAccount', a.id, req.body);
    created(res, a);
  }),
);

router.put(
  '/accounts/:id',
  requirePermission('accounting.manage'),
  validate({ params: idParam, body: z.object({ name: z.string().trim().min(2).max(120).optional(), description: optionalString(255), active: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    const a = await GlAccount.findByPk(req.params.id);
    if (!a) throw notFound('Ledger account');
    if (req.body.active === false) {
      if (a.systemKey) throw badRequest('This account is used by the automatic postings and cannot be deactivated');
      const t = (await accountTotals({ accountId: a.id })).get(a.id);
      if (t && t.debit !== t.credit) throw badRequest('Only an account with a zero balance can be deactivated');
    }
    const changed = changes(a, req.body);
    await a.update(req.body);
    await audit(req, 'gl_account.update', 'GlAccount', a.id, { changes: changed });
    ok(res, a);
  }),
);

// --- Opening balances (go-live) -----------------------------------------------------------------------
router.get(
  '/opening-balances',
  requirePermission('accounting.manage'),
  asyncHandler(async (_req, res) => {
    await ensureCashAndBank();
    const s = await bookSettings();
    const accounts = await GlAccount.findAll({ where: { active: true }, include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }], order: [['code', 'ASC']] });
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const branches = new Map((await Branch.findAll({ attributes: ['id', 'name'] })).map((b) => [b.id, b.name]));
    const system = (await systemOpeningLines()).map((l) => ({ accountId: l.account.id, code: l.account.code, name: l.account.name, branchId: l.branchId, branch: branches.get(l.branchId) ?? null, debit: l.debit ?? 0, credit: l.credit ?? 0, memo: l.memo }));
    const enterable = accounts.filter((a) => !SYSTEM_COMPUTED.includes(a.systemKey) && a.type !== 'INCOME' && a.type !== 'EXPENSE').map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, branchId: a.branchId, isCash: a.isCash }));
    ok(res, { booksOpenedDate: s.booksOpenedDate, date: today(), system, enterable, accountsKnown: byId.size });
  }),
);

router.post(
  '/opening-balances',
  requirePermission('accounting.manage'),
  validate({
    body: z.object({
      narration: optionalString(255),
      lines: z.array(z.object({ accountId: id, branchId: id.optional().nullable(), debit: moneyInput.optional(), credit: moneyInput.optional(), memo: optionalString(255) })).max(500).default([]),
    }),
  }),
  asyncHandler(async (req, res) => created(res, await openBooks(req, req.body))),
);

// --- Journals ------------------------------------------------------------------------------------------
router.get(
  '/journals',
  validate({
    query: z.object({
      ...pageQuery,
      from: isoDate.optional(),
      to: isoDate.optional(),
      sourceType: z.string().trim().max(30).optional(),
      status: z.enum(['PENDING', 'POSTED', 'REJECTED']).optional(),
      branchId: id.optional(),
      accountId: id.optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.from || q.to) where.date = { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) };
    if (q.sourceType) where.sourceType = q.sourceType;
    if (q.status) where.status = q.status;
    const branchId = branchFor(req.user, q.branchId);
    if (branchId) where.branchId = branchId;
    if (q.q) where[Op.or] = [{ journalNo: { [Op.like]: `%${q.q}%` } }, { narration: { [Op.like]: `%${q.q}%` } }, { reference: { [Op.like]: `%${q.q}%` } }, { payee: { [Op.like]: `%${q.q}%` } }];
    if (q.accountId) where.id = { [Op.in]: (await JournalLine.findAll({ where: { accountId: q.accountId }, attributes: ['journalId'], raw: true })).map((l) => l.journalId) };
    const { rows, count } = await Journal.findAndCountAll({
      where,
      include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: User, as: 'creator', attributes: ['id', 'name'] }],
      order: [['date', 'DESC'], ['id', 'DESC']],
      ...pageOpts(q),
    });
    ok(res, rows, pageMeta(q, count));
  }),
);

export async function loadJournal(req, journalId) {
  const j = await Journal.findByPk(journalId, {
    include: [
      { model: JournalLine, as: 'lines', include: [{ model: GlAccount, as: 'account', attributes: ['id', 'code', 'name', 'type'] }, { model: Branch, as: 'branch', attributes: ['id', 'name'] }] },
      { model: Branch, as: 'branch', attributes: ['id', 'name'] },
      { model: User, as: 'creator', attributes: ['id', 'name'] },
      { model: User, as: 'approver', attributes: ['id', 'name'] },
      { model: Journal, as: 'reversalOf', attributes: ['id', 'journalNo'] },
    ],
    order: [[{ model: JournalLine, as: 'lines' }, 'id', 'ASC']],
  });
  if (!j) throw notFound('Journal');
  const branchId = branchFor(req.user, null);
  if (branchId && j.branchId !== branchId && !j.lines.some((l) => l.branchId === branchId)) throw forbidden('This journal belongs to another branch');
  const reversedBy = await Journal.findOne({ where: { reversalOfId: j.id }, attributes: ['id', 'journalNo'] });
  return { ...j.get({ plain: true }), reversedBy };
}

router.get('/journals/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadJournal(req, req.params.id))));

// --- Vouchers, transfers, manual journals, approval --------------------------------------------------
router.post(
  '/vouchers',
  requirePermission('accounting.post'),
  validate({
    body: z.object({
      type: z.enum(['PAYMENT', 'RECEIPT']),
      date: isoDate.optional(),
      cashAccountId: id,
      branchId: id.optional().nullable(),
      payee: optionalString(150),
      paymentMethod: z.enum(['CASH', 'CHEQUE', 'BANK_TRANSFER', 'MOBILE_MONEY']).optional().nullable(),
      reference: optionalString(100),
      narration: z.string().trim().min(3).max(255),
      lines: z.array(z.object({ accountId: id, amount: positiveMoney, memo: optionalString(255) })).min(1).max(50),
    }),
  }),
  asyncHandler(async (req, res) => created(res, await loadJournal(req, (await createVoucher(req, req.body)).id))),
);

router.post(
  '/transfers',
  requirePermission('accounting.post'),
  validate({ body: z.object({ date: isoDate.optional(), fromAccountId: id, toAccountId: id, amount: positiveMoney, reference: optionalString(100), narration: optionalString(255) }) }),
  asyncHandler(async (req, res) => created(res, await loadJournal(req, (await createTransfer(req, req.body)).id))),
);

router.post(
  '/journals',
  requirePermission('accounting.post'),
  validate({
    body: z.object({
      date: isoDate.optional(),
      branchId: id.optional().nullable(),
      reference: optionalString(100),
      narration: z.string().trim().min(3).max(255),
      lines: z.array(z.object({ accountId: id, branchId: id.optional().nullable(), debit: moneyInput.optional(), credit: moneyInput.optional(), memo: optionalString(255) })).min(2).max(100),
    }),
  }),
  asyncHandler(async (req, res) => created(res, await loadJournal(req, (await createManualJournal(req, req.body)).id))),
);

router.post('/journals/:id/approve', requirePermission('accounting.approve'), validate({ params: idParam }), asyncHandler(async (req, res) => {
  await approveEntry(req, req.params.id);
  ok(res, await loadJournal(req, req.params.id));
}));
router.post('/journals/:id/reject', requirePermission('accounting.approve'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(255) }) }), asyncHandler(async (req, res) => {
  await rejectEntry(req, req.params.id, req.body);
  ok(res, await loadJournal(req, req.params.id));
}));
router.post('/journals/:id/reverse', requirePermission('accounting.post'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(200), date: isoDate.optional() }) }), asyncHandler(async (req, res) => {
  const rev = await reverseEntry(req, req.params.id, req.body);
  ok(res, await loadJournal(req, rev.id));
}));

// Printable payment / receipt voucher (or journal voucher).
router.get('/journals/:id/voucher', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const j = await loadJournal(req, req.params.id);
  const s = await getSettings();
  const logo = await pdfLogo('full');
  sendPdf(res, `voucher-${j.journalNo}.pdf`, (doc) => voucherPdf(doc, j, { companyName: s.companyName, address: s.address, phone: s.phone, logo }));
}));

// Supporting document (receipt, invoice) on a voucher or journal: PDF or image, up to 5 MB.
const uploadDir = path.resolve(env.UPLOAD_DIR, 'vouchers');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({ destination: uploadDir, filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0, 10)}`) }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^(image\/(png|jpe?g|webp)|application\/pdf)$/.test(file.mimetype)),
});
router.post('/journals/:id/attachment', requirePermission('accounting.post'), validate({ params: idParam }), upload.single('file'), asyncHandler(async (req, res) => {
  const drop = () => req.file && fs.rmSync(req.file.path, { force: true });
  try {
    await loadJournal(req, req.params.id); // exists, and in the user's branch
  } catch (err) {
    drop();
    throw err;
  }
  const j = await Journal.findByPk(req.params.id);
  if (!req.file) throw badRequest('Attach a PDF or image (max 5 MB)');
  // Once an entry is posted or rejected its supporting document is part of the record: it can be added, not swapped.
  if (j.attachmentFile && j.status !== 'PENDING') { drop(); throw badRequest('This entry is already posted or rejected, so its document cannot be replaced'); }
  const real = sniffType(req.file.path);
  if (!real) { drop(); throw badRequest('Only PDF, PNG, JPEG or WebP files are accepted'); }
  const previous = j.attachmentName;
  if (j.attachmentFile) fs.rmSync(path.join(uploadDir, path.basename(j.attachmentFile)), { force: true });
  await j.update({ attachmentFile: req.file.filename, attachmentName: req.file.originalname.slice(0, 255), attachmentMime: real });
  await audit(req, 'journal.attachment', 'Journal', j.id, { name: j.attachmentName, ...(previous && { replaced: previous }) });
  ok(res, await loadJournal(req, j.id));
}));
router.get('/journals/:id/attachment', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const j = await loadJournal(req, req.params.id);
  if (!j.attachmentFile) throw notFound('Attachment');
  res.type(j.attachmentMime);
  res.setHeader('Content-Disposition', `inline; filename="${j.attachmentName.replace(/[^\w.\- ]/g, '_')}"`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.sendFile(path.join(uploadDir, path.basename(j.attachmentFile)));
}));

// --- Cash counts -------------------------------------------------------------------------------------
router.get('/cash-counts', validate({ query: z.object({ ...pageQuery, status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  const branchId = branchFor(req.user, null);
  const { rows, count } = await CashCount.findAndCountAll({
    where: { ...(q.status && { status: q.status }), ...(branchId && { branchId }) },
    include: [{ model: GlAccount, as: 'account', attributes: ['id', 'code', 'name'] }, { model: User, as: 'counter', attributes: ['id', 'name'] }, { model: User, as: 'approver', attributes: ['id', 'name'] }, { model: Journal, as: 'journal', attributes: ['id', 'journalNo'] }],
    order: [['date', 'DESC'], ['id', 'DESC']],
    ...pageOpts(q),
  });
  ok(res, rows, pageMeta(q, count));
}));
/** Cash accounts the user may count (their branch's, or all for company-wide roles). */
router.get('/cash-counts/accounts', asyncHandler(async (req, res) => {
  await ensureCashAndBank();
  const branchId = branchFor(req.user, null);
  ok(res, await GlAccount.findAll({ where: { systemKey: 'CASH', active: true, ...(branchId && { branchId }) }, include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }], order: [['code', 'ASC']] }));
}));
router.get('/cash-counts/expected', requirePermission('accounting.cashcount'), validate({ query: z.object({ accountId: id }) }), asyncHandler(async (req, res) => ok(res, { expected: await expectedCash(req.validatedQuery.accountId, today()) })));
router.post('/cash-counts', requirePermission('accounting.cashcount'), validate({ body: z.object({ accountId: id, counted: moneyInput, notes: optionalString(500) }) }), asyncHandler(async (req, res) => created(res, await createCount(req, req.body))));
router.post('/cash-counts/:id/approve', requirePermission('accounting.approve'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await approveCount(req, req.params.id))));
router.post('/cash-counts/:id/reject', requirePermission('accounting.approve'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await rejectCount(req, req.params.id))));

// --- Bank reconciliation -----------------------------------------------------------------------------
/**
 * Branch staff reach only their own branch's bank accounts; head-office accounts (no branch) and other branches'
 * accounts are for company-wide roles.
 */
async function assertBankInReach(user, glAccountId) {
  if (companyWide(user)) return;
  const gl = await GlAccount.findByPk(glAccountId, { attributes: ['id', 'systemKey', 'bankAccountId'] });
  if (!gl || gl.systemKey !== 'BANK') throw notFound('Bank account');
  const ba = gl.bankAccountId ? await CompanyBankAccount.findByPk(gl.bankAccountId, { attributes: ['id', 'branchId'] }) : null;
  if (!ba || !ba.branchId || ba.branchId !== user.branchId) throw forbidden('This bank account belongs to head office or another branch');
}
const bankInReach = asyncHandler(async (req, _res, next) => { await assertBankInReach(req.user, req.params.id); next(); });
/** A bank statement line is in reach when its bank account is. */
const bankLineInReach = asyncHandler(async (req, _res, next) => {
  const line = await BankStatementLine.findByPk(req.params.id, { attributes: ['id', 'accountId'] });
  if (!line) throw notFound('Bank statement line');
  await assertBankInReach(req.user, line.accountId);
  next();
});
router.get('/bank/:id/reconciliation', validate({ params: idParam, query: z.object({ asOf: isoDate.optional(), statementBalance: moneyInput.optional() }) }), bankInReach, asyncHandler(async (req, res) => ok(res, await reconciliation(req.params.id, req.validatedQuery))));
router.get('/bank/:id/statement', validate({ params: idParam }), bankInReach, asyncHandler(async (req, res) => ok(res, await BankStatementLine.findAll({ where: { accountId: req.params.id }, order: [['date', 'DESC'], ['id', 'DESC']], limit: 500 }))));
router.post(
  '/bank/:id/statement',
  requirePermission('accounting.post'),
  validate({ params: idParam, body: z.object({ lines: z.array(z.object({ date: isoDate, description: optionalString(255), reference: optionalString(100), amount: signedMoney.refine((v) => v !== 0, 'Amount cannot be zero') })).min(1).max(2000) }) }),
  bankInReach,
  asyncHandler(async (req, res) => created(res, await importStatement(req, req.params.id, req.body.lines))),
);
router.post('/bank/:id/auto-match', requirePermission('accounting.post'), validate({ params: idParam }), bankInReach, asyncHandler(async (req, res) => ok(res, await autoMatch(req, req.params.id))));
router.post('/bank-lines/:id/match', requirePermission('accounting.post'), validate({ params: idParam, body: z.object({ journalLineId: id }) }), bankLineInReach, asyncHandler(async (req, res) => ok(res, await matchLine(req, req.params.id, req.body.journalLineId))));
router.post('/bank-lines/:id/unmatch', requirePermission('accounting.post'), validate({ params: idParam }), bankLineInReach, asyncHandler(async (req, res) => ok(res, await unmatchLine(req, req.params.id))));
router.post('/bank-lines/:id/record', requirePermission('accounting.post'), validate({ params: idParam, body: z.object({ accountId: id, narration: optionalString(255) }) }), bankLineInReach, asyncHandler(async (req, res) => created(res, await recordFromStatement(req, req.params.id, req.body))));

// --- Provisioning, settings, period close, year-end --------------------------------------------------
router.get('/provision', asyncHandler(async (_req, res) => ok(res, await provisionPreview())));
router.post('/provision', requirePermission('accounting.manage'), asyncHandler(async (req, res) => created(res, await runProvision(req))));

const rate = z.coerce.number().min(0).max(100);
const day = z.coerce.number().int().min(1).max(3650);
router.put(
  '/settings',
  requirePermission('accounting.manage'),
  validate({ body: z.object({ financialYearStartMonth: z.coerce.number().int().min(1).max(12).optional(), voucherApprovalLimit: moneyInput.optional(), provisionRates: z.object({ CURRENT: rate, PAR_1_30: rate, PAR_31_60: rate, PAR_61_90: rate, PAR_90_PLUS: rate }).partial().optional(), classificationDays: z.object({ PAR_1_30: day, PAR_31_60: day, PAR_61_90: day, PAR_90_PLUS: day }).partial().optional() }) }),
  asyncHandler(async (req, res) => {
    const s = await updateBookSettings(req, req.body);
    ok(res, { financialYearStartMonth: s.financialYearStartMonth, voucherApprovalLimit: s.voucherApprovalLimit, provisionRates: provisionRates(s), classificationDays: classificationDays(s) });
  }),
);
router.post('/close', requirePermission('accounting.manage'), validate({ body: z.object({ through: isoDate.nullable() }) }), asyncHandler(async (req, res) => ok(res, await closePeriod(req, req.body))));
router.post('/year-end', requirePermission('accounting.manage'), validate({ body: z.object({ yearEnd: isoDate }) }), asyncHandler(async (req, res) => created(res, await yearEnd(req, req.body))));

// --- Accountant's dashboard ----------------------------------------------------------------------------
router.get('/dashboard', asyncHandler(async (req, res) => {
  const branchId = branchFor(req.user, null);
  const s = await bookSettings();
  const pendingWhere = { status: 'PENDING', ...(branchId && { branchId }) };
  const unmatched = await BankStatementLine.count({ where: { matchedLineId: null } });
  ok(res, {
    booksOpenedDate: s.booksOpenedDate,
    booksClosedThrough: s.booksClosedThrough,
    cash: s.booksOpenedDate ? await cashPosition(req.user, {}) : [],
    pendingEntries: await Journal.count({ where: pendingWhere }),
    pendingCounts: await CashCount.count({ where: pendingWhere }),
    unmatchedBankLines: unmatched,
    control: await controlCheck(),
  });
}));

export default router;
