/**
 * Expenses: money the company spends on running itself (rent, fuel, airtime, stationery, repairs ...), recorded by
 * branch staff as well as the accountant, without knowing the chart of accounts.
 *
 * Each expense is a payment voucher underneath (entries.service createVoucher), so it follows the same rules:
 *
 *   Dr  the expense category (an EXPENSE ledger account)    → expenses up, profit down (income statement)
 *   Cr  the cash, bank or mobile money account it came from → that money down (balance sheet)
 *
 * Up to the voucher approval limit it posts at once; above it, it waits for someone else with accounting.approve
 * and changes nothing in the books until then. Branch staff pay only from their own branch's cash and mobile money.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { Op } from 'sequelize';
import { z } from 'zod';
import { can, companyWide, nextGlCode } from '@mc/shared';
import env from '../../config/env.js';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { sniffType } from '../../lib/files.js';
import { idParam, isoDate, optionalString, positiveMoney } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { sequelize, Branch, GlAccount, Journal, JournalLine, User } from '../../models/index.js';
import { accountTotals, bookSettings, cashAccount, ensureChart } from '../accounting/gl.service.js';
import { today } from '../../lib/time.js';
import { createVoucher } from '../accounting/entries.service.js';

const router = Router();
const id = z.coerce.number().int().positive();

/** Seeing expenses: whoever records them, and whoever can read the books. */
const canSee = (user) => can(user, 'expenses.record') || can(user, 'accounting.view');
router.use((req, _res, next) => (canSee(req.user) ? next() : next(forbidden())));

/**
 * Expense accounts the app fills itself (salaries through payroll, provisions, interest, depreciation ...) are not
 * offered: spending recorded here would double them. Bank charges are, since they're often paid over the counter.
 */
const AUTOMATIC_EXPENSE_KEYS = ['SALARIES', 'SSNIT_EXPENSE', 'PROVISION_EXPENSE', 'CASH_VARIANCE', 'SAVINGS_INTEREST', 'INVESTMENT_INTEREST', 'SOFTWARE_LATE_CHARGES', 'SOFTWARE_SUBSCRIPTION', 'DEPRECIATION', 'LOSS_ON_DISPOSAL'];
const isExpenseAccount = (a) => a.type === 'EXPENSE' && !AUTOMATIC_EXPENSE_KEYS.includes(a.systemKey);
/** Offered when recording: an active expense account switched on as a category (Expenses → Categories). */
const isCategory = (a) => isExpenseAccount(a) && a.active && a.expenseCategory;
/** Branch staff pay from their own branch's cash and mobile money; company-wide staff from any account. */
const mayPayFrom = (user, a) => a.isCash && a.active && (companyWide(user) || (a.branchId != null && a.branchId === user.branchId));
const branchScope = (user) => (companyWide(user) ? null : user.branchId);

/** Journals that are expenses: payment vouchers with at least one line charged to an expense account. */
const expenseJournalIds = (categoryId) =>
  sequelize.literal(
    `(SELECT jl.journalId FROM [JournalLines] jl JOIN [GlAccounts] a ON a.id = jl.accountId WHERE a.type = 'EXPENSE' AND jl.debit > 0${categoryId ? ` AND jl.accountId = ${Number(categoryId)}` : ''})`,
  );

const lineInclude = { model: JournalLine, as: 'lines', include: [{ model: GlAccount, as: 'account', attributes: ['id', 'code', 'name', 'type', 'isCash'] }] };
const plain = (j) => {
  const x = j.get({ plain: true });
  const hasReceipt = !!x.attachmentFile;
  delete x.attachmentFile;
  return { ...x, hasReceipt, categories: [...new Set(x.lines.filter((l) => l.account?.type === 'EXPENSE' && l.debit > 0).map((l) => l.account.name))] };
};

router.get(
  '/options',
  asyncHandler(async (req, res) => {
    await ensureChart();
    if (req.user.branchId) await cashAccount(req.user.branchId); // the branch's cash in hand exists before anyone pays from it
    const [accounts, settings] = await Promise.all([GlAccount.findAll({ order: [['code', 'ASC']] }), bookSettings()]);
    ok(res, {
      categories: accounts.filter(isCategory).map((a) => ({ id: a.id, code: a.code, name: a.name, description: a.description })),
      // For filtering reports and lists: hidden categories too, since past spending on them still shows.
      allCategories: accounts.filter(isExpenseAccount).map((a) => ({ id: a.id, name: a.name, offered: a.active && a.expenseCategory })),
      payFrom: accounts.filter((a) => mayPayFrom(req.user, a)).map((a) => ({ id: a.id, code: a.code, name: a.name, branchId: a.branchId })),
      approvalLimit: settings.voucherApprovalLimit,
      booksOpen: !!settings.booksOpenedDate,
      booksOpenedDate: settings.booksOpenedDate,
      booksClosedThrough: settings.booksClosedThrough,
    });
  }),
);

router.get(
  '/',
  validate({
    query: z.object({
      ...pageQuery,
      from: isoDate.optional(),
      to: isoDate.optional(),
      branchId: id.optional(),
      categoryId: id.optional(),
      status: z.enum(['PENDING', 'POSTED', 'REJECTED']).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = { sourceType: 'PAYMENT', id: { [Op.in]: expenseJournalIds(q.categoryId) } };
    if (q.from || q.to) where.date = { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) };
    if (q.status) where.status = q.status;
    const branchId = branchScope(req.user) ?? q.branchId;
    if (branchId) where.branchId = branchId;
    if (q.q) where[Op.and] = [{ [Op.or]: ['journalNo', 'narration', 'reference', 'payee'].map((k) => ({ [k]: { [Op.like]: `%${q.q.replace(/[%_[]/g, (m) => `[${m}]`)}%` } })) }];

    const { rows, count } = await Journal.findAndCountAll({
      where,
      distinct: true,
      include: [lineInclude, { model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: User, as: 'creator', attributes: ['id', 'name'] }],
      order: [['date', 'DESC'], ['id', 'DESC']],
      ...pageOpts(q),
    });

    // Totals for everything the filters match (not just this page): posted amounts by category, and what's waiting.
    const matching = await Journal.findAll({ where, attributes: ['id', 'status', 'total'], raw: true });
    const posted = matching.filter((j) => j.status === 'POSTED').map((j) => j.id);
    const byCategory = posted.length
      ? await JournalLine.findAll({
        where: { journalId: posted, debit: { [Op.gt]: 0 }, ...(q.categoryId && { accountId: q.categoryId }) },
        include: [{ model: GlAccount, as: 'account', attributes: [], where: { type: 'EXPENSE' } }],
        attributes: ['accountId', [sequelize.col('account.name'), 'name'], [sequelize.fn('SUM', sequelize.col('debit')), 'amount']],
        group: ['accountId', 'account.name'],
        raw: true,
      })
      : [];
    const pending = matching.filter((j) => j.status === 'PENDING');
    const summary = {
      total: byCategory.reduce((a, c) => a + Number(c.amount), 0),
      byCategory: byCategory.map((c) => ({ id: c.accountId, name: c.name, amount: Number(c.amount) })).sort((a, b) => b.amount - a.amount),
      pending: { count: pending.length, amount: pending.reduce((a, j) => a + Number(j.total), 0) },
    };
    ok(res, { rows: rows.map(plain), summary }, pageMeta(q, count));
  }),
);

async function loadExpense(req, journalId) {
  const j = await Journal.findOne({
    where: { [Op.and]: [{ id: journalId }, { id: { [Op.in]: expenseJournalIds() } }], sourceType: 'PAYMENT' },
    include: [
      lineInclude,
      { model: Branch, as: 'branch', attributes: ['id', 'name'] },
      { model: User, as: 'creator', attributes: ['id', 'name'] },
      { model: User, as: 'approver', attributes: ['id', 'name'] },
    ],
    order: [[{ model: JournalLine, as: 'lines' }, 'id', 'ASC']],
  });
  if (!j) throw notFound('Expense');
  const branchId = branchScope(req.user);
  if (branchId && j.branchId !== branchId) throw forbidden('This expense belongs to another branch');
  return j;
}

// --- Categories (setup): the expense accounts, named for people who don't know the chart of accounts ----------------
/** The category list with what has been spent on each since the books were last closed for the year. */
router.get(
  '/categories',
  requirePermission('accounting.manage'),
  asyncHandler(async (_req, res) => {
    await ensureChart();
    const accounts = (await GlAccount.findAll({ where: { type: 'EXPENSE' }, order: [['code', 'ASC']] })).filter(isExpenseAccount);
    const totals = await accountTotals({ to: today() });
    ok(res, accounts.map((a) => {
      const t = totals.get(a.id) ?? { debit: 0, credit: 0 };
      return { id: a.id, code: a.code, name: a.name, description: a.description, active: a.active, offered: a.expenseCategory, spent: t.debit - t.credit, builtIn: !!a.systemKey };
    }));
  }),
);

const sameName = async (name, exceptId) => {
  const clash = (await GlAccount.findAll({ where: { type: 'EXPENSE' }, attributes: ['id', 'name'], raw: true }))
    .find((a) => a.id !== exceptId && a.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (clash) throw conflict(`There is already a category called ${clash.name}`, 'DUPLICATE_NAME');
};

router.post(
  '/categories',
  requirePermission('accounting.manage'),
  validate({ body: z.object({ name: z.string().trim().min(2).max(120), description: optionalString(255) }) }),
  asyncHandler(async (req, res) => {
    await ensureChart();
    await sameName(req.body.name);
    const code = nextGlCode('EXPENSE', (await GlAccount.findAll({ attributes: ['code'], raw: true })).map((r) => r.code));
    const a = await GlAccount.create({ code, name: req.body.name, description: req.body.description ?? null, type: 'EXPENSE', isCash: false, active: true, expenseCategory: true });
    await audit(req, 'expense_category.create', 'GlAccount', a.id, { code, name: a.name });
    created(res, a);
  }),
);

router.put(
  '/categories/:id',
  requirePermission('accounting.manage'),
  validate({ params: idParam, body: z.object({ name: z.string().trim().min(2).max(120).optional(), description: optionalString(255), offered: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    const a = await GlAccount.findByPk(req.params.id);
    if (!a || !isExpenseAccount(a)) throw notFound('Expense category');
    if (req.body.name) await sameName(req.body.name, a.id);
    const patch = {
      ...(req.body.name && { name: req.body.name }),
      ...(req.body.description !== undefined && { description: req.body.description }),
      ...(req.body.offered !== undefined && { expenseCategory: req.body.offered }),
    };
    const changed = changes(a, patch);
    await a.update(patch);
    await audit(req, 'expense_category.update', 'GlAccount', a.id, { changes: changed });
    ok(res, a);
  }),
);

router.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, plain(await loadExpense(req, req.params.id)))));

router.post(
  '/',
  requirePermission('expenses.record'),
  validate({
    body: z.object({
      date: isoDate.optional(),
      payFromId: id,
      branchId: id.optional().nullable(),
      payee: optionalString(150),
      paymentMethod: z.enum(['CASH', 'CHEQUE', 'BANK_TRANSFER', 'MOBILE_MONEY']).optional().nullable(),
      reference: optionalString(100),
      narration: z.string().trim().min(3).max(255),
      lines: z.array(z.object({ categoryId: id, amount: positiveMoney, memo: optionalString(255) })).min(1).max(10),
    }),
  }),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const accounts = new Map((await GlAccount.findAll({ where: { id: [b.payFromId, ...b.lines.map((l) => l.categoryId)] } })).map((a) => [a.id, a]));
    const from = accounts.get(b.payFromId);
    if (!from || !mayPayFrom(req.user, from)) throw badRequest('Choose your branch\'s cash or mobile money account to pay from');
    for (const l of b.lines) if (!accounts.get(l.categoryId) || !isCategory(accounts.get(l.categoryId))) throw badRequest('Choose an expense category');
    const journal = await createVoucher(req, {
      type: 'PAYMENT',
      date: b.date,
      cashAccountId: b.payFromId,
      branchId: companyWide(req.user) ? b.branchId ?? null : req.user.branchId,
      payee: b.payee,
      paymentMethod: b.paymentMethod ?? (from.bankAccountId ? 'BANK_TRANSFER' : null),
      reference: b.reference,
      narration: b.narration,
      lines: b.lines.map((l) => ({ accountId: l.categoryId, amount: l.amount, memo: l.memo })),
    });
    created(res, plain(await loadExpense(req, journal.id)));
  }),
);

// --- Receipt (photo or PDF of the bill), stored with the voucher's attachment --------------------------------------
const uploadDir = path.resolve(env.UPLOAD_DIR, 'vouchers');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({ destination: uploadDir, filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0, 10)}`) }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^(image\/(png|jpe?g|webp)|application\/pdf)$/.test(file.mimetype)),
});

router.post('/:id/receipt', requirePermission('expenses.record'), validate({ params: idParam }), upload.single('file'), asyncHandler(async (req, res) => {
  const drop = () => req.file && fs.rmSync(req.file.path, { force: true });
  let j;
  try {
    j = await loadExpense(req, req.params.id);
  } catch (e) {
    drop();
    throw e;
  }
  if (!req.file) throw badRequest('Attach a photo or PDF of the receipt (max 5 MB)');
  const real = sniffType(req.file.path);
  if (!real) { drop(); throw badRequest('Only PDF, PNG, JPEG or WebP files are accepted'); }
  // Once posted, only the accountant may swap the receipt; the person who recorded it may add one if missing.
  if (j.attachmentFile && !can(req.user, 'accounting.post')) { drop(); throw forbidden('A receipt is already attached; ask the accountant to replace it'); }
  if (j.attachmentFile) fs.rmSync(path.join(uploadDir, path.basename(j.attachmentFile)), { force: true });
  await j.update({ attachmentFile: req.file.filename, attachmentName: req.file.originalname.slice(0, 255), attachmentMime: real });
  await audit(req, 'expense.receipt', 'Journal', j.id, { name: j.attachmentName });
  ok(res, plain(await loadExpense(req, j.id)));
}));

router.get('/:id/receipt', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const j = await loadExpense(req, req.params.id);
  if (!j.attachmentFile) throw notFound('Receipt');
  res.type(j.attachmentMime);
  res.setHeader('Content-Disposition', `inline; filename="${j.attachmentName.replace(/[^\w.\- ]/g, '_')}"`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.sendFile(path.join(uploadDir, path.basename(j.attachmentFile)));
}));

export default router;
