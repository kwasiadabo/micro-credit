import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { Op } from 'sequelize';
import { z } from 'zod';
import { can, RELATED_PARTY_TYPES, CONSENT_KINDS, CONSENT_METHODS, EMPLOYMENT_TYPES, BUSINESS_SECTORS, ghanaCardProblem, KYC_STATUSES, kycStage, portfolioOnly, companyWide } from '@mc/shared';
import { assertNotDuplicate } from './duplicates.js';
import { complianceSettings } from '../compliance/settings.js';
import { screenCustomer } from '../compliance/screening.service.js';
import { recordConsents, setReviewDue, setReviewDueFor } from '../compliance/kyc.service.js';
import env from '../../config/env.js';
import { assertInScope, requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { sniffType } from '../../lib/files.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { idParam, isoDate, moneyInput, optionalString } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { sequelize, Account, Branch, CreditProduct, Customer, CustomerDocument, Guarantor, Loan, User } from '../../models/index.js';
import { openAccount } from '../accounts/accounts.service.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { wordsWhere } from '../../lib/search.js';

const router = Router();
const uploadDir = path.resolve(env.UPLOAD_DIR, 'customers');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0, 10)}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^(image\/(png|jpe?g|webp)|application\/pdf)$/.test(file.mimetype)),
});

const guarantorBody = z.object({
  name: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(7).max(40),
  relationship: optionalString(60),
  idNumber: optionalString(40),
  address: optionalString(255),
  occupation: optionalString(120),
});

export const customerBody = z.object({
  branchId: z.coerce.number().int().positive(),
  officerId: z.coerce.number().int().positive().nullable().optional(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  otherNames: optionalString(80),
  gender: z.enum(['MALE', 'FEMALE']).optional().nullable(),
  dateOfBirth: isoDate.optional().nullable(),
  phone: z.string().trim().min(7).max(40),
  altPhone: optionalString(40),
  email: z.string().trim().email().optional().nullable().or(z.literal('').transform(() => null)),
  idType: z.enum(['GHANA_CARD', 'PASSPORT', 'VOTER_ID', 'DRIVERS_LICENSE', 'SSNIT', 'OTHER']).default('GHANA_CARD'),
  idNumber: optionalString(40),
  address: optionalString(255),
  city: optionalString(80),
  occupation: optionalString(120),
  businessName: optionalString(150),
  businessAddress: optionalString(255),
  monthlyIncome: moneyInput.optional().nullable(),
  monthlyExpenses: moneyInput.optional().nullable(),
  idExpiryDate: isoDate.optional().nullable(),
  employer: optionalString(150),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional().nullable(),
  sector: z.enum(BUSINESS_SECTORS).optional().nullable(),
  sourceOfFunds: optionalString(200),
  sourceOfWealth: optionalString(500), // enhanced due diligence: how the customer came by their wealth
  relatedParty: z.enum(RELATED_PARTY_TYPES).optional().nullable(),
  relatedTo: optionalString(150),
  relatedUserId: z.coerce.number().int().positive().optional().nullable(),
  isPep: z.boolean().optional(),
  riskRating: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  kycStatus: z.enum(KYC_STATUSES).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'BLACKLISTED']).optional(),
  notes: optionalString(4000),
});

/**
 * Latest profile photo id for a customer row (`alias` = the customer table's alias in the query).
 * Lets lists show photos without loading every document; the id doubles as a cache-busting version.
 */
export const photoIdAttr = (alias) => [
  sequelize.literal(`(SELECT TOP 1 d.id FROM [CustomerDocuments] d WHERE d.customerId = [${alias}].[id] AND d.docType = 'PHOTO' ORDER BY d.id DESC)`),
  'photoId',
];

const listInclude = [
  { model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] },
  { model: User, as: 'officer', attributes: ['id', 'name'] },
];

async function loadCustomer(req, id, include = listInclude) {
  const c = await Customer.findByPk(id, { include });
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  return c;
}

/** The officer customers are given to: an active user of a portfolio (loan-officer style) role, of the user's own branch unless company-wide. */
async function assignableOfficer(user, officerId) {
  const officer = await User.findByPk(officerId);
  if (!officer || !officer.active || !(await portfolioRoleCodes()).includes(officer.role)) throw badRequest('Choose an active loan officer');
  if (!companyWide(user) && officer.branchId !== user.branchId) throw forbidden('You can only assign officers of your own branch');
  return officer;
}

/** Officers may only work in their own branch; managers may not move customers out of their branch. */
async function enforceOwnership(req, data, existing) {
  // Segregation of duties: the officer who onboards a customer may not verify KYC or change their standing.
  // Only an actual change counts — resubmitting the current value with other edits is fine.
  const DEFAULTS = { kycStatus: 'PENDING', status: 'ACTIVE', isPep: false, riskRating: 'LOW', relatedParty: null, relatedTo: null, relatedUserId: null };
  const changes = (k) => data[k] !== undefined && (data[k] ?? null) !== ((existing ? existing[k] : DEFAULTS[k]) ?? null);
  if ((changes('kycStatus') || changes('status') || changes('isPep') || changes('riskRating')) && !can(req.user, 'customers.verify')) {
    throw forbidden('Only a branch manager or administrator can change KYC status, risk rating, PEP status or customer standing');
  }
  if ((changes('relatedParty') || changes('relatedTo') || changes('relatedUserId')) && !can(req.user, 'customers.verify')) {
    throw forbidden('Only a branch manager or administrator can mark a customer as a related party');
  }
  if (data.relatedParty === null) Object.assign(data, { relatedTo: null, relatedUserId: null });
  if (data.idNumber && (data.idType ?? existing?.idType ?? 'GHANA_CARD') === 'GHANA_CARD') {
    data.idNumber = data.idNumber.toUpperCase();
    const problem = ghanaCardProblem(data.idNumber);
    if (problem) throw badRequest(problem);
  }
  // A new ID number needs verifying again.
  if (existing && data.idNumber && data.idNumber !== existing.idNumber) Object.assign(data, { idVerifiedAt: null, idVerifiedBy: null });
  if (companyWide(req.user)) return;
  if (data.branchId && data.branchId !== req.user.branchId) throw forbidden('You can only register customers in your branch');
  if (portfolioOnly(req.user) && data.officerId && data.officerId !== req.user.id) throw forbidden('Loan officers can only assign customers to themselves');
  // A new officer must be one who can hold customers here (same check as reassigning customers in bulk).
  if (data.officerId && data.officerId !== existing?.officerId) await assignableOfficer(req.user, data.officerId);
}

/**
 * Mark every pending customer (within the user's reach) as KYC verified, in one step, with a reason.
 * Left as they are: blacklisted customers, rejected KYC, and anyone with a possible or confirmed sanctions / PEP
 * name match (a PEP needs enhanced checks).
 * Only the KYC status changes: a Ghana Card check (Verify ID) stays a separate record of who was actually checked.
 */
async function bulkKyc(req) {
  const scope = scopeWhere(req.user);
  const base = { ...scope, kycStatus: 'PENDING' };
  const MATCH = ['POSSIBLE_MATCH', 'CONFIRMED_MATCH'];
  const eligible = { ...base, status: { [Op.ne]: 'BLACKLISTED' }, amlStatus: { [Op.notIn]: MATCH } };
  const [toVerify, blacklisted, underReview, rejected, verified] = await Promise.all([
    Customer.count({ where: eligible }),
    Customer.count({ where: { ...base, status: 'BLACKLISTED' } }),
    Customer.count({ where: { ...base, status: { [Op.ne]: 'BLACKLISTED' }, amlStatus: MATCH } }),
    Customer.count({ where: { ...scope, kycStatus: 'REJECTED' } }),
    Customer.count({ where: { ...scope, kycStatus: 'VERIFIED' } }),
  ]);
  return { eligible, counts: { toVerify, alreadyVerified: verified, leftOut: { blacklisted, underReview, rejected } } };
}
router.get('/kyc/bulk-verify', requirePermission('customers.verify'), asyncHandler(async (req, res) => ok(res, (await bulkKyc(req)).counts)));
router.post(
  '/kyc/bulk-verify',
  requirePermission('customers.verify'),
  validate({ body: z.object({ reason: z.string().trim().min(10).max(500), expected: z.number().int().min(0) }) }),
  asyncHandler(async (req, res) => {
    const result = await sequelize.transaction(async (transaction) => {
      const { eligible, counts } = await bulkKyc(req);
      if (counts.toVerify !== req.body.expected) throw badRequest(`The number has changed: ${counts.toVerify} customers are now waiting. Check and confirm again.`);
      const ids = (await Customer.findAll({ where: eligible, attributes: ['id'], raw: true, transaction })).map((c) => c.id);
      if (ids.length) await Customer.update({ kycStatus: 'VERIFIED' }, { where: { id: ids }, transaction });
      await setReviewDueFor(ids, transaction);
      await audit(req, 'customer.kyc_bulk_verify', 'Customer', null, { count: ids.length, reason: req.body.reason, leftOut: counts.leftOut, customerIds: ids }, transaction);
      return { verified: ids.length, leftOut: counts.leftOut };
    });
    ok(res, result);
  }),
);

/**
 * Assign many customers to one loan officer. Their open loans (applications, approved and running) move to the
 * officer too unless `moveLoans` is false, so collections, arrears and follow-up land with the new officer.
 * Managers and administrators only; a branch manager can only use their own branch's officers and customers.
 * The officer and every customer must be in the same branch (move the customer's branch first).
 */
router.post(
  '/assign-officer',
  requirePermission('customers.manage'),
  validate({ body: z.object({ customerIds: z.array(z.number().int().positive()).min(1).max(2000), officerId: z.number().int().positive(), moveLoans: z.boolean().default(true), reason: optionalString(300) }) }),
  asyncHandler(async (req, res) => {
    if (portfolioOnly(req.user)) throw forbidden('Only a manager or administrator can reassign customers');
    const { customerIds, officerId, moveLoans, reason } = req.body;
    const officer = await assignableOfficer(req.user, officerId);
    const ids = [...new Set(customerIds)];
    const result = await sequelize.transaction(async (transaction) => {
      const customers = await Customer.findAll({ where: { id: ids, ...scopeWhere(req.user) }, attributes: ['id', 'customerNo', 'firstName', 'lastName', 'branchId', 'officerId'], transaction });
      if (customers.length !== ids.length) throw forbidden(`${ids.length - customers.length} of the chosen customers are outside your branch or no longer exist`);
      const otherBranch = officer.branchId ? customers.filter((c) => c.branchId !== officer.branchId) : [];
      if (otherBranch.length) {
        throw badRequest(`${officer.name} works in another branch from ${otherBranch.length} of the chosen customers (${otherBranch.slice(0, 5).map((c) => c.customerNo).join(', ')}${otherBranch.length > 5 ? ' …' : ''}). Change their branch first, or choose an officer of their branch.`);
      }
      const changing = customers.filter((c) => c.officerId !== officerId);
      const from = {};
      for (const c of changing) from[c.officerId ?? 'none'] = (from[c.officerId ?? 'none'] ?? 0) + 1;
      if (changing.length) await Customer.update({ officerId }, { where: { id: changing.map((c) => c.id) }, transaction });
      let loans = 0;
      if (moveLoans) {
        [loans] = await Loan.update({ officerId }, { where: { customerId: ids, status: ['PENDING', 'APPROVED', 'ACTIVE'], officerId: { [Op.or]: [{ [Op.ne]: officerId }, { [Op.is]: null }] } }, transaction });
      }
      await audit(req, 'customer.assign_officer', 'Customer', null, { officerId, officer: officer.name, customers: changing.length, alreadyAssigned: customers.length - changing.length, loansMoved: loans, fromOfficers: from, reason: reason ?? null, customerIds: changing.map((c) => c.id) }, transaction);
      return { assigned: changing.length, alreadyAssigned: customers.length - changing.length, loansMoved: loans, officer: { id: officer.id, name: officer.name } };
    });
    ok(res, result);
  }),
);

/**
 * Transfer customers page: each loan officer within reach with how many customers they hold (and how many of
 * those have an open loan), plus the customers with no officer. Managers and administrators only.
 */
router.get(
  '/officer-counts',
  requirePermission('customers.manage'),
  validate({ query: z.object({ branchId: z.coerce.number().int().optional() }) }),
  asyncHandler(async (req, res) => {
    if (portfolioOnly(req.user)) throw forbidden('Only a manager or administrator can reassign customers');
    const where = { ...scopeWhere(req.user) };
    if (req.validatedQuery.branchId && !where.branchId) where.branchId = req.validatedQuery.branchId;
    const fn = Customer.sequelize.fn;
    const col = Customer.sequelize.col;
    const counts = await Customer.findAll({ where, attributes: ['officerId', [fn('COUNT', col('id')), 'n']], group: ['officerId'], raw: true });
    const byOfficer = new Map(counts.map((r) => [r.officerId ?? 'none', Number(r.n)]));
    const withLoans = await Customer.findAll({
      where,
      attributes: ['officerId', [fn('COUNT', fn('DISTINCT', col('Customer.id'))), 'n']],
      include: [{ model: Loan, as: 'loans', attributes: [], where: { status: ['PENDING', 'APPROVED', 'ACTIVE'] }, required: true }],
      group: ['Customer.officerId'],
      raw: true,
    });
    const loansBy = new Map(withLoans.map((r) => [r.officerId, Number(r.n)]));
    const officers = await User.findAll({
      where: { role: await portfolioRoleCodes(), ...(where.branchId && { branchId: where.branchId }) },
      attributes: ['id', 'name', 'active', 'branchId'],
      include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }],
      order: [['name', 'ASC']],
    });
    ok(res, {
      officers: officers.map((o) => ({ id: o.id, name: o.name, active: o.active, branchId: o.branchId, branch: o.branch?.name ?? null, customers: byOfficer.get(o.id) ?? 0, withOpenLoans: loansBy.get(o.id) ?? 0 })),
      unassigned: byOfficer.get('none') ?? 0,
    });
  }),
);

router.get(
  '/',
  validate({ query: z.object({ ...pageQuery, branchId: z.coerce.number().int().optional(), officerId: z.union([z.literal('none'), z.coerce.number().int()]).optional(), status: z.string().optional(), kycStatus: z.string().optional(), withLoans: z.enum(['true', 'false']).optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = { ...scopeWhere(req.user) };
    if (q.branchId) where.branchId = where.branchId ?? q.branchId;
    if (q.officerId) where.officerId = where.officerId ?? (q.officerId === 'none' ? null : q.officerId);
    if (q.status) where.status = q.status;
    if (q.kycStatus) where.kycStatus = q.kycStatus;
    // Every word typed must match: "Selina Tettedzie" or "Tettedzie Selina" finds her.
    const words = wordsWhere(q.q, ['firstName', 'otherNames', 'lastName', 'phone', 'customerNo', 'idNumber', 'businessName']);
    if (words) where[Op.and] = [...(where[Op.and] ?? []), words];
    const { rows, count } = await Customer.findAndCountAll({ where, include: listInclude, attributes: { include: [photoIdAttr('Customer')] }, order: [['id', 'DESC']], ...pageOpts(q), distinct: true });
    if (q.withLoans === 'true' && rows.length) {
      // Open loans (applications, approved and running) and what is owed on the running ones.
      const fn = Loan.sequelize.fn;
      const col = Loan.sequelize.col;
      const open = await Loan.findAll({ where: { customerId: rows.map((c) => c.id), status: ['PENDING', 'APPROVED', 'ACTIVE'] }, attributes: ['customerId', [fn('COUNT', col('id')), 'n'], [fn('SUM', col('totalOutstanding')), 'owed']], group: ['customerId'], raw: true });
      const m = new Map(open.map((r) => [r.customerId, r]));
      for (const c of rows) c.dataValues.openLoans = { count: Number(m.get(c.id)?.n ?? 0), owed: Number(m.get(c.id)?.owed ?? 0) };
    }
    ok(res, rows, pageMeta(q, count));
  }),
);

router.post(
  '/',
  requirePermission('customers.manage'),
  validate({ body: customerBody.extend({ guarantors: z.array(guarantorBody).max(10).default([]), openSavings: z.boolean().default(false), confirmDuplicate: z.boolean().optional(), consent: z.object({ kinds: z.array(z.enum(CONSENT_KINDS)).min(1), method: z.enum(CONSENT_METHODS) }).optional() }) }),
  asyncHandler(async (req, res) => {
    const { guarantors, openSavings, confirmDuplicate, consent, ...data } = req.body;
    if (portfolioOnly(req.user) && !data.officerId) data.officerId = req.user.id;
    await enforceOwnership(req, data);
    const customer = await sequelize.transaction(async (transaction) => {
      await assertNotDuplicate(data, null, { confirm: confirmDuplicate, transaction }); // same Ghana Card: refused; same phone: asked
      const customerNo = await nextNumber('customer', { prefix: 'CUS', width: 6, transaction });
      await setReviewDue(data, null, transaction);
      const c = await Customer.create({ ...data, customerNo, createdBy: req.user.id }, { transaction });
      if (consent) await recordConsents(req, c, consent, transaction); // given on the registration form
      for (const g of guarantors) await Guarantor.create({ ...g, customerId: c.id }, { transaction });
      if (openSavings) await openAccount({ customer: c, type: 'SAVINGS', userId: req.user.id, openedDate: today() }, transaction);
      await audit(req, 'customer.create', 'Customer', c.id, { customerNo }, transaction);
      if ((await complianceSettings(transaction)).screenOnSave) await screenCustomer(c, transaction);
      return c;
    });
    created(res, await Customer.findByPk(customer.id, { include: listInclude }));
  }),
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const c = await loadCustomer(req, req.params.id, [
      ...listInclude,
      { model: Guarantor, as: 'guarantors' },
      { model: User, as: 'eddApprover', attributes: ['id', 'name'] },
      { model: CustomerDocument, as: 'documents' },
      { model: Account, as: 'accounts' },
      {
        model: Loan,
        as: 'loans',
        attributes: ['id', 'loanNo', 'status', 'principal', 'totalOutstanding', 'arrearsAmount', 'daysPastDue', 'applicationDate', 'disbursementDate', 'firstRepaymentDate', 'maturityDate', 'lastRepaymentDate', 'isDefaulted', 'collateralHeld'],
        include: [{ model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] }],
      },
    ]);
    // Savings locked as loan collateral cannot be withdrawn.
    const held = c.loans.reduce((a, l) => a + (l.collateralHeld ?? 0), 0);
    for (const a of c.accounts.filter((x) => x.type === 'SAVINGS')) {
      a.dataValues.collateralHeld = a.status === 'ACTIVE' ? held : 0;
      a.dataValues.available = Math.max(0, a.balance - a.dataValues.collateralHeld);
    }
    c.dataValues.kycStage = kycStage(c);
    ok(res, c);
  }),
);

router.put(
  '/:id',
  requirePermission('customers.manage'),
  validate({ params: idParam, body: customerBody.partial().extend({ confirmDuplicate: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    const c = await loadCustomer(req, req.params.id);
    const { confirmDuplicate } = req.body;
    delete req.body.confirmDuplicate;
    await enforceOwnership(req, req.body, c);
    await assertNotDuplicate(req.body, c, { confirm: confirmDuplicate });
    const renamed = ['firstName', 'lastName', 'otherNames'].some((k) => req.body[k] !== undefined && req.body[k] !== c[k]);
    await setReviewDue(req.body, c);
    const changed = changes(c, req.body);
    await c.update(req.body);
    if (renamed && (await complianceSettings()).screenOnSave) await screenCustomer(c);
    await audit(req, 'customer.update', 'Customer', c.id, { changes: changed });
    ok(res, await Customer.findByPk(c.id, { include: listInclude }));
  }),
);

/** The customer's own choice about text messages: staff switch them off or back on when the customer asks. */
router.post(
  '/:id/sms',
  requirePermission('customers.manage'),
  validate({ params: idParam, body: z.object({ on: z.boolean(), reason: z.string().trim().min(3, 'Say why (e.g. "Asked at the branch")').max(200) }) }),
  asyncHandler(async (req, res) => {
    const c = await loadCustomer(req, req.params.id);
    const optOut = !req.body.on;
    if (!!c.smsOptOut === optOut) throw badRequest(optOut ? 'Text messages are already off for this customer' : 'Text messages are already on for this customer');
    await c.update({ smsOptOut: optOut, smsChangedAt: new Date(), smsChangedBy: req.user.name, smsChangeReason: req.body.reason });
    await audit(req, optOut ? 'customer.sms_off' : 'customer.sms_on', 'Customer', c.id, { reason: req.body.reason });
    ok(res, { id: c.id, smsOptOut: c.smsOptOut, smsChangedAt: c.smsChangedAt, smsChangedBy: c.smsChangedBy, smsChangeReason: c.smsChangeReason });
  }),
);

router.post(
  '/:id/guarantors',
  requirePermission('customers.manage'),
  validate({ params: idParam, body: guarantorBody }),
  asyncHandler(async (req, res) => {
    const c = await loadCustomer(req, req.params.id);
    const g = await Guarantor.create({ ...req.body, customerId: c.id });
    await audit(req, 'guarantor.create', 'Customer', c.id, { guarantorId: g.id });
    created(res, g);
  }),
);

router.post(
  '/:id/documents',
  requirePermission('customers.manage'),
  validate({ params: idParam }),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const c = await loadCustomer(req, req.params.id).catch((err) => {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      throw err;
    });
    if (!req.file) throw badRequest('Attach a PDF or image (max 5 MB)');
    // The browser-supplied MIME type is only a claim: verify the file's real signature and use that.
    const realType = sniffType(req.file.path);
    if (!realType) {
      fs.rmSync(req.file.path, { force: true });
      throw badRequest('Only PDF, PNG, JPEG or WebP files are accepted');
    }
    req.file.mimetype = realType;
    const docType = z.enum(['PHOTO', 'ID_CARD', 'PROOF_OF_ADDRESS', 'BUSINESS', 'CREDIT_REPORT', 'COLLATERAL', 'CONSENT_FORM', 'SIGNED_AGREEMENT', 'OTHER']).catch('OTHER').parse(req.body.docType);
    const doc = await CustomerDocument.create({
      customerId: c.id,
      docType,
      fileName: req.file.originalname.slice(0, 255),
      storedName: req.file.filename,
      mimeType: req.file.mimetype,
      size: req.file.size,
      uploadedBy: req.user.id,
    });
    await audit(req, 'customer.document_upload', 'Customer', c.id, { documentId: doc.id, docType });
    created(res, doc);
  }),
);

/** The customer's current profile photo (latest PHOTO document). */
router.get(
  '/:id/photo',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const c = await loadCustomer(req, req.params.id);
    const doc = await CustomerDocument.findOne({ where: { customerId: c.id, docType: 'PHOTO' }, order: [['id', 'DESC']] });
    if (!doc) throw notFound('Photo');
    res.type(doc.mimeType);
    // Private, versioned by photo id in the URL; overrides the API-wide no-store for this image only.
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.sendFile(path.join(uploadDir, path.basename(doc.storedName)));
  }),
);

router.get(
  '/:id/documents/:docId',
  validate({ params: idParam.extend({ docId: z.coerce.number().int().positive() }) }),
  asyncHandler(async (req, res) => {
    const c = await loadCustomer(req, req.params.id);
    const doc = await CustomerDocument.findOne({ where: { id: req.params.docId, customerId: c.id } });
    if (!doc) throw notFound('Document');
    res.type(doc.mimeType);
    // Sandbox the document so even a crafted file cannot run script in the app's origin.
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.fileName)}"`);
    res.sendFile(path.join(uploadDir, path.basename(doc.storedName)));
  }),
);

export default router;
