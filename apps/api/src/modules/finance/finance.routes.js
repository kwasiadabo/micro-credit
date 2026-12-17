import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { ASSET_CATEGORIES, REGIONS, WHT_CATEGORIES, companyWide } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { nextNumber } from '../../lib/numbering.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney, rateInput } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { today } from '../../lib/time.js';
import { Bill, Branch, Budget, Employee, FixedAsset, GlAccount, PayrollRun, Payslip, Supplier, SupplierPayment, User } from '../../models/index.js';
import { depreciationDue } from '@mc/shared';
import { sendPdf } from '../reports/export.js';
import { payslipsPdf } from '../reports/documents.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';
import { financeSettings, updateFinanceSettings } from './settings.js';
import { bogProfile, seesStaff } from './bog-profile.service.js';
import { createAsset, disposeAsset, runDepreciation } from './assets.service.js';
import { actualsAsLines, approveBudget, budgetVsActual, saveBudget } from './budgets.service.js';
import { approveRun, createRun, deleteRun, payRun, payrollStatus } from './payroll.service.js';
import { approveBill, createBill, paySupplier, rejectBill, voidBill } from './payables.service.js';
import { exportLedger } from './export.service.js';

const router = Router();
const id = z.coerce.number().int().positive();
const branchFor = (user, requested) => (companyWide(user) ? requested : user.branchId);
const view = requirePermission('accounting.view');

// --- Settings ----------------------------------------------------------------------------------------
const pct = z.coerce.number().min(0).max(100);
/** The settings without the staff typed in for the Bank of Ghana return: they are shown only on that page. */
const withoutStaff = ({ bog: { staff: _staff, ...bog }, ...rest }) => ({ ...rest, bog });
const person = {
  name: z.string().trim().min(2).max(150),
  designation: z.string().trim().max(120).default(''),
  qualification: z.string().trim().max(150).default(''),
  appointed: isoDate.nullish(),
  phone: z.string().trim().max(40).default(''),
  card: z.string().trim().max(40).default(''),
};
router.get('/settings', view, asyncHandler(async (_req, res) => ok(res, withoutStaff(await financeSettings()))));
router.get('/bog-profile', view, asyncHandler(async (req, res) => ok(res, await bogProfile(req.user, today()))));
router.put(
  '/settings',
  requirePermission('accounting.manage'),
  validate({
    body: z.object({
      tax: z.object({
        vatRegistered: z.boolean().optional(),
        rates: z.array(z.object({ code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(60), ratePct: pct })).max(10).optional(),
        whtThreshold: moneyInput.optional(),
        wht: z.object(Object.fromEntries(WHT_CATEGORIES.map((c) => [c, pct.optional()]))).optional(),
      }).optional(),
      payroll: z.object({
        ssnitEmployeePct: pct.optional(),
        ssnitEmployerPct: pct.optional(),
        tier1Pct: pct.optional(),
        tier2Pct: pct.optional(),
        ssnitCeiling: moneyInput.optional(),
        payeBands: z.array(z.tuple([moneyInput.nullable(), pct])).min(1).max(12).optional(),
        autoPrepare: z.boolean().optional(),
        prepareDay: z.coerce.number().int().min(1).max(28).optional(),
        payDay: z.coerce.number().int().min(1).max(31).optional(),
        remindStatutoryDay: z.coerce.number().int().min(1).max(14).optional(),
      }).optional(),
      prudential: z.object({ minCapitalAdequacyPct: pct.optional(), minLiquidityPct: pct.optional(), largeExposurePct: pct.optional(), sectorConcentrationPct: pct.optional() }).optional(),
      bog: z.object({
        proprietor: z.string().trim().max(150).optional(),
        membershipNo: z.string().trim().max(40).optional(),
        town: z.string().trim().max(80).optional(),
        region: z.enum(['', ...REGIONS]).optional(),
        digitalAddress: z.string().trim().max(20).optional(),
        boardMeetings: z.coerce.number().int().min(0).max(366).optional(),
        staff: z.array(z.object({ ...person, management: z.boolean().default(false) })).max(500).optional(),
        committee: z.array(z.object({ ...person, meetings: z.coerce.number().int().min(0).max(366).default(0) })).max(30).optional(),
      }).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    if (req.body.bog?.staff && !seesStaff(req.user)) throw forbidden('The staff list needs payroll access');
    ok(res, withoutStaff(await updateFinanceSettings(req, req.body)));
  }),
);

// --- Fixed assets ------------------------------------------------------------------------------------
router.get('/assets', view, validate({ query: z.object({ status: z.enum(['ACTIVE', 'DISPOSED']).optional(), branchId: id.optional() }) }), asyncHandler(async (req, res) => {
  const branchId = branchFor(req.user, req.validatedQuery.branchId);
  const rows = await FixedAsset.findAll({ where: { ...(req.validatedQuery.status && { status: req.validatedQuery.status }), ...(branchId && { branchId }) }, include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }], order: [['assetNo', 'ASC']] });
  ok(res, rows);
}));
const assetBody = z.object({
  name: z.string().trim().min(2).max(150),
  category: z.enum(Object.keys(ASSET_CATEGORIES)),
  branchId: id.optional().nullable(),
  serialNo: optionalString(80),
  location: optionalString(150),
  custodian: optionalString(120),
  acquisitionDate: isoDate,
  cost: positiveMoney,
  residualValue: moneyInput.default(0),
  method: z.enum(['STRAIGHT_LINE', 'REDUCING_BALANCE']).default('STRAIGHT_LINE'),
  usefulLifeMonths: z.coerce.number().int().min(1).max(600).default(36),
  ratePct: rateInput.optional().nullable(),
  accumulatedDepreciation: moneyInput.optional(),
  depreciatedThrough: isoDate.optional().nullable(),
  paidFromAccountId: id.optional().nullable(),
  reference: optionalString(100),
  notes: optionalString(500),
});
router.post('/assets', requirePermission('accounting.post'), validate({ body: assetBody }), asyncHandler(async (req, res) => created(res, await createAsset(req, req.body))));
router.put('/assets/:id', requirePermission('accounting.post'), validate({ params: idParam, body: z.object({ name: z.string().trim().min(2).max(150).optional(), serialNo: optionalString(80), location: optionalString(150), custodian: optionalString(120), notes: optionalString(500) }) }), asyncHandler(async (req, res) => {
  const a = await FixedAsset.findByPk(req.params.id);
  if (!a) throw notFound('Asset');
  const changed = changes(a, req.body);
  await a.update(req.body);
  await audit(req, 'asset.update', 'FixedAsset', a.id, { changes: changed });
  ok(res, a);
}));
router.get('/assets/depreciation', view, validate({ query: z.object({ through: isoDate.optional() }) }), asyncHandler(async (req, res) => {
  const t = req.validatedQuery.through ?? today();
  const assets = await FixedAsset.findAll({ where: { status: 'ACTIVE' }, order: [['assetNo', 'ASC']] });
  const rows = assets.map((a) => ({ id: a.id, assetNo: a.assetNo, name: a.name, branchId: a.branchId, ...depreciationDue(a.get({ plain: true }), t) }));
  ok(res, { through: rows[0]?.through ?? t, rows, total: rows.reduce((s, r) => s + r.amount, 0) });
}));
router.post('/assets/depreciation', requirePermission('accounting.manage'), validate({ body: z.object({ through: isoDate }) }), asyncHandler(async (req, res) => created(res, await runDepreciation(req, req.body))));
router.post('/assets/:id/dispose', requirePermission('accounting.post'), validate({ params: idParam, body: z.object({ date: isoDate.optional(), proceeds: moneyInput.default(0), cashAccountId: id.optional().nullable(), reason: optionalString(255) }) }), asyncHandler(async (req, res) => ok(res, await disposeAsset(req, req.params.id, req.body))));

// --- Budgets -----------------------------------------------------------------------------------------
const budgetBody = z.object({
  name: z.string().trim().min(2).max(120),
  yearStart: isoDate,
  branchId: id.optional().nullable(),
  lines: z.array(z.object({ accountId: id, amounts: z.array(moneyInput).length(12) })).max(300),
});
router.get('/budgets', view, asyncHandler(async (req, res) => {
  const branchId = branchFor(req.user, undefined);
  ok(res, await Budget.findAll({ where: branchId ? { branchId } : {}, attributes: { exclude: ['lines'] }, include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: User, as: 'approver', attributes: ['id', 'name'] }], order: [['yearStart', 'DESC'], ['id', 'DESC']] }));
}));
router.get('/budgets/prefill', view, validate({ query: z.object({ yearStart: isoDate, branchId: id.optional() }) }), asyncHandler(async (req, res) => {
  const y = req.validatedQuery.yearStart;
  const lastYear = `${Number(y.slice(0, 4)) - 1}${y.slice(4)}`;
  ok(res, await actualsAsLines(lastYear, req.validatedQuery.branchId));
}));
router.get('/budgets/:id', view, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const b = await Budget.findByPk(req.params.id, { include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: User, as: 'creator', attributes: ['id', 'name'] }, { model: User, as: 'approver', attributes: ['id', 'name'] }] });
  if (!b) throw notFound('Budget');
  if (branchFor(req.user, null) && b.branchId !== req.user.branchId) throw forbidden('This budget belongs to another branch');
  ok(res, b);
}));
router.get('/budgets/:id/actual', view, validate({ params: idParam, query: z.object({ through: isoDate.optional() }) }), asyncHandler(async (req, res) => ok(res, await budgetVsActual(req.params.id, { through: req.validatedQuery.through ?? today() }))));
router.post('/budgets', requirePermission('accounting.manage'), validate({ body: budgetBody }), asyncHandler(async (req, res) => created(res, await saveBudget(req, null, req.body))));
router.put('/budgets/:id', requirePermission('accounting.manage'), validate({ params: idParam, body: budgetBody }), asyncHandler(async (req, res) => ok(res, await saveBudget(req, req.params.id, req.body))));
router.post('/budgets/:id/approve', requirePermission('accounting.manage'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await approveBudget(req, req.params.id))));

// --- Employees and payroll ---------------------------------------------------------------------------
const pview = requirePermission('payroll.view');
const pmanage = requirePermission('payroll.manage');
const employeeBody = z.object({
  staffNo: z.string().trim().max(20).optional().nullable(), // blank = next EMP number
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  branchId: id.optional().nullable(),
  userId: id.optional().nullable(),
  position: optionalString(120),
  phone: optionalString(40),
  email: optionalString(150),
  ghanaCard: optionalString(40),
  ssnitNo: optionalString(40),
  bankName: optionalString(120),
  bankAccount: optionalString(40),
  momoNumber: optionalString(40),
  basicSalary: moneyInput,
  allowances: z.array(z.object({ name: z.string().trim().min(1).max(60), amount: moneyInput, taxable: z.boolean().default(true) })).max(20).default([]),
  deductions: z.array(z.object({ name: z.string().trim().min(1).max(60), amount: moneyInput })).max(20).default([]),
  ssnitExempt: z.boolean().default(false),
  startDate: isoDate.optional().nullable(),
  endDate: isoDate.optional().nullable(),
  active: z.boolean().default(true),
});
/** An account belongs to one employee at most. */
async function oneAccountEach(userId, employeeId) {
  if (!userId) return;
  const other = await Employee.findOne({ where: { userId, ...(employeeId && { id: { [Op.ne]: employeeId } }) } });
  if (other) throw conflict(`That account already belongs to ${other.firstName} ${other.lastName} (${other.staffNo})`, 'DUPLICATE');
}
router.get('/employees', pview, asyncHandler(async (_req, res) => ok(res, await Employee.findAll({ include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }], order: [['active', 'DESC'], ['staffNo', 'ASC']] }))));
router.post('/employees', pmanage, validate({ body: employeeBody }), asyncHandler(async (req, res) => {
  if (!req.body.staffNo) {
    // Next EMP number, skipping any number typed in by hand before.
    do req.body.staffNo = await nextNumber('employee', { prefix: 'EMP', width: 4 });
    while (await Employee.findOne({ where: { staffNo: req.body.staffNo } }));
  }
  if (await Employee.findOne({ where: { staffNo: req.body.staffNo } })) throw conflict(`Staff number ${req.body.staffNo} is already used`, 'DUPLICATE');
  await oneAccountEach(req.body.userId, null);
  const e = await Employee.create(req.body);
  await audit(req, 'employee.create', 'Employee', e.id, { staffNo: e.staffNo });
  created(res, e);
}));
router.put('/employees/:id', pmanage, validate({ params: idParam, body: employeeBody.partial() }), asyncHandler(async (req, res) => {
  const e = await Employee.findByPk(req.params.id);
  if (!e) throw notFound('Employee');
  if (!req.body.staffNo) delete req.body.staffNo;
  await oneAccountEach(req.body.userId, e.id);
  const before = { userId: e.userId, active: e.active, endDate: e.endDate };
  const changed = changes(e, req.body);
  await e.update(req.body);
  // Leaving, being switched off or moved to another account ends the old account's sessions at once:
  // apart from administrators, only active employees may use the app.
  if (before.userId && (before.userId !== e.userId || (before.active && !e.active) || (e.endDate && e.endDate !== before.endDate && e.endDate < today()))) {
    await User.increment('sessionVersion', { where: { id: before.userId } });
  }
  await audit(req, 'employee.update', 'Employee', e.id, { changes: changed });
  ok(res, e);
}));

router.get('/payroll/status', pview, asyncHandler(async (_req, res) => ok(res, await payrollStatus())));
router.get('/payroll', pview, asyncHandler(async (_req, res) => ok(res, await PayrollRun.findAll({ include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }, { model: User, as: 'approver', attributes: ['id', 'name'] }], order: [['period', 'DESC']] }))));
router.post('/payroll', pmanage, validate({ body: z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM') }) }), asyncHandler(async (req, res) => created(res, await createRun(req, req.body))));
async function loadRun(runId) {
  const run = await PayrollRun.findByPk(runId, {
    include: [
      { model: Payslip, as: 'payslips', include: [{ model: Employee, as: 'employee' }, { model: Branch, as: 'branch', attributes: ['id', 'name'] }] },
      { model: User, as: 'creator', attributes: ['id', 'name'] },
      { model: User, as: 'approver', attributes: ['id', 'name'] },
    ],
    order: [[{ model: Payslip, as: 'payslips' }, 'id', 'ASC']],
  });
  if (!run) throw notFound('Payroll');
  return run;
}
router.get('/payroll/:id', pview, validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadRun(req.params.id))));
router.delete('/payroll/:id', pmanage, validate({ params: idParam }), asyncHandler(async (req, res) => { await deleteRun(req, req.params.id); ok(res, { deleted: true }); }));
router.post('/payroll/:id/approve', pmanage, validate({ params: idParam }), asyncHandler(async (req, res) => { await approveRun(req, req.params.id); ok(res, await loadRun(req.params.id)); }));
router.post('/payroll/:id/pay', pmanage, validate({ params: idParam, body: z.object({ cashAccountId: id, date: isoDate.optional(), reference: optionalString(100) }) }), asyncHandler(async (req, res) => { await payRun(req, req.params.id, req.body); ok(res, await loadRun(req.params.id)); }));
router.get('/payroll/:id/payslips.pdf', pview, validate({ params: idParam, query: z.object({ employeeId: id.optional() }) }), asyncHandler(async (req, res) => {
  const run = await loadRun(req.params.id);
  const slips = req.validatedQuery.employeeId ? run.payslips.filter((p) => p.employeeId === req.validatedQuery.employeeId) : run.payslips;
  if (!slips.length) throw notFound('Payslip');
  const s = await getSettings();
  const logo = await pdfLogo('full');
  sendPdf(res, `payslips-${run.period}.pdf`, (doc) => payslipsPdf(doc, run, slips, { companyName: s.companyName, address: s.address, phone: s.phone, logo }));
}));

// --- Suppliers, bills, payments ----------------------------------------------------------------------
const supplierBody = z.object({
  name: z.string().trim().min(2).max(150),
  tin: optionalString(40),
  phone: optionalString(40),
  email: optionalString(150),
  address: optionalString(255),
  bankName: optionalString(120),
  bankAccount: optionalString(40),
  momoNumber: optionalString(40),
  whtCategory: z.enum(WHT_CATEGORIES).default('NONE'),
  active: z.boolean().default(true),
});
router.get('/suppliers', view, asyncHandler(async (_req, res) => {
  const suppliers = await Supplier.findAll({ order: [['name', 'ASC']] });
  const owed = await Bill.findAll({ where: { status: 'OPEN' }, attributes: ['supplierId', 'total', 'paid'] });
  const by = new Map();
  for (const b of owed) by.set(b.supplierId, (by.get(b.supplierId) ?? 0) + b.total - b.paid);
  ok(res, suppliers.map((s) => ({ ...s.get({ plain: true }), owed: by.get(s.id) ?? 0 })));
}));
router.post('/suppliers', requirePermission('accounting.post'), validate({ body: supplierBody }), asyncHandler(async (req, res) => {
  const s = await Supplier.create(req.body);
  await audit(req, 'supplier.create', 'Supplier', s.id, { name: s.name });
  created(res, s);
}));
router.put('/suppliers/:id', requirePermission('accounting.post'), validate({ params: idParam, body: supplierBody.partial() }), asyncHandler(async (req, res) => {
  const s = await Supplier.findByPk(req.params.id);
  if (!s) throw notFound('Supplier');
  const changed = changes(s, req.body);
  await s.update(req.body);
  await audit(req, 'supplier.update', 'Supplier', s.id, { changes: changed });
  ok(res, s);
}));
router.get('/suppliers/:id', view, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const s = await Supplier.findByPk(req.params.id);
  if (!s) throw notFound('Supplier');
  const bills = await Bill.findAll({ where: { supplierId: s.id }, order: [['billDate', 'DESC'], ['id', 'DESC']] });
  const payments = await SupplierPayment.findAll({ where: { supplierId: s.id }, include: [{ model: GlAccount, as: 'cashAccount', attributes: ['id', 'code', 'name'] }], order: [['date', 'DESC'], ['id', 'DESC']] });
  ok(res, { ...s.get({ plain: true }), bills, payments, owed: bills.filter((b) => b.status === 'OPEN').reduce((a, b) => a + b.total - b.paid, 0) });
}));

router.get('/bills', view, validate({ query: z.object({ ...pageQuery, status: z.enum(['PENDING', 'OPEN', 'PAID', 'VOID', 'REJECTED']).optional(), supplierId: id.optional(), overdue: z.enum(['true']).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.validatedQuery;
  const branchId = branchFor(req.user, undefined);
  const where = { ...(q.status && { status: q.status }), ...(q.supplierId && { supplierId: q.supplierId }), ...(branchId && { branchId }) };
  if (q.overdue) Object.assign(where, { status: 'OPEN', dueDate: { [Op.lt]: today() } });
  if (q.q) where[Op.or] = [{ billNo: { [Op.like]: `%${q.q}%` } }, { invoiceNo: { [Op.like]: `%${q.q}%` } }, { description: { [Op.like]: `%${q.q}%` } }];
  const { rows, count } = await Bill.findAndCountAll({ where, include: [{ model: Supplier, as: 'supplier', attributes: ['id', 'name'] }, { model: Branch, as: 'branch', attributes: ['id', 'name'] }], order: [['billDate', 'DESC'], ['id', 'DESC']], ...pageOpts(q) });
  ok(res, rows, pageMeta(q, count));
}));
const billBody = z.object({
  supplierId: id,
  branchId: id.optional().nullable(),
  invoiceNo: optionalString(60),
  billDate: isoDate,
  dueDate: isoDate,
  description: optionalString(255),
  lines: z.array(z.object({ accountId: id, description: optionalString(255), amount: positiveMoney })).min(1).max(50),
  taxCodes: z.array(z.string().max(20)).max(10).default([]),
});
async function loadBill(req, billId) {
  const b = await Bill.findByPk(billId, { include: [{ model: Supplier, as: 'supplier' }, { model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: User, as: 'creator', attributes: ['id', 'name'] }, { model: User, as: 'approver', attributes: ['id', 'name'] }] });
  if (!b) throw notFound('Bill');
  if (branchFor(req.user, null) && b.branchId !== req.user.branchId) throw forbidden('This bill belongs to another branch');
  const accounts = new Map((await GlAccount.findAll({ where: { id: b.lines.map((l) => l.accountId) }, attributes: ['id', 'code', 'name'] })).map((a) => [a.id, a]));
  const payments = await SupplierPayment.findAll({ where: { supplierId: b.supplierId }, order: [['date', 'ASC']] });
  return { ...b.get({ plain: true }), lines: b.lines.map((l) => ({ ...l, account: accounts.get(l.accountId) })), payments: payments.filter((p) => p.allocations.some((a) => a.billId === b.id)).map((p) => ({ id: p.id, paymentNo: p.paymentNo, date: p.date, amount: p.allocations.find((a) => a.billId === b.id).amount, withholding: p.withholding })) };
}
router.post('/bills', requirePermission('accounting.post'), validate({ body: billBody }), asyncHandler(async (req, res) => created(res, await loadBill(req, (await createBill(req, req.body)).id))));
router.get('/bills/:id', view, validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadBill(req, req.params.id))));
router.post('/bills/:id/approve', requirePermission('accounting.approve'), validate({ params: idParam }), asyncHandler(async (req, res) => { await approveBill(req, req.params.id); ok(res, await loadBill(req, req.params.id)); }));
router.post('/bills/:id/reject', requirePermission('accounting.approve'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(255) }) }), asyncHandler(async (req, res) => { await rejectBill(req, req.params.id, req.body); ok(res, await loadBill(req, req.params.id)); }));
router.post('/bills/:id/void', requirePermission('accounting.post'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(255) }) }), asyncHandler(async (req, res) => { await voidBill(req, req.params.id, req.body); ok(res, await loadBill(req, req.params.id)); }));

router.get('/supplier-payments', view, asyncHandler(async (_req, res) => ok(res, await SupplierPayment.findAll({ include: [{ model: Supplier, as: 'supplier', attributes: ['id', 'name'] }, { model: GlAccount, as: 'cashAccount', attributes: ['id', 'code', 'name'] }], order: [['date', 'DESC'], ['id', 'DESC']], limit: 200 }))));
router.post(
  '/supplier-payments',
  requirePermission('accounting.post'),
  validate({ body: z.object({ supplierId: id, date: isoDate.optional(), cashAccountId: id, reference: optionalString(100), allocations: z.array(z.object({ billId: id, amount: positiveMoney })).min(1).max(100) }) }),
  asyncHandler(async (req, res) => created(res, await paySupplier(req, req.body))),
);

// --- Export to QuickBooks / Xero ---------------------------------------------------------------------
router.get(
  '/export',
  validate({ query: z.object({ format: z.enum(['xero', 'quickbooks', 'iif', 'accounts']), from: isoDate.optional(), to: isoDate.optional() }) }),
  asyncHandler(async (req, res) => {
    if (!companyWide(req.user)) throw forbidden('Only the accountant, an administrator or the auditor can export the ledger');
    const file = await exportLedger(req.validatedQuery);
    await audit(req, 'ledger.export', 'Journal', null, req.validatedQuery);
    res.setHeader('Content-Type', `${file.type}; charset=utf-8`);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  }),
);

export default router;
