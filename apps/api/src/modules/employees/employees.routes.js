/**
 * Employees: the company's staff register, kept on its own rather than inside payroll. Anyone with
 * "Manage employees" captures people, their job and their status (which decides who may use the app); pay and
 * bank details stay confidential to payroll: only "View payroll" sees them and only "Run payroll" changes them.
 */
import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { can } from '@mc/shared';
import { requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { nextNumber } from '../../lib/numbering.js';
import { idParam, isoDate, moneyInput, optionalString } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { Branch, Employee, User } from '../../models/index.js';

const router = Router();
const id = z.coerce.number().int().positive();

/** Fields that belong to payroll: confidential, and changed only by those who run it. */
export const PAY_FIELDS = ['basicSalary', 'allowances', 'deductions', 'ssnitExempt', 'bankName', 'bankAccount', 'momoNumber'];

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
  startDate: isoDate.optional().nullable(),
  endDate: isoDate.optional().nullable(),
  active: z.boolean().default(true),
  // Pay (payroll only)
  bankName: optionalString(120),
  bankAccount: optionalString(40),
  momoNumber: optionalString(40),
  basicSalary: moneyInput.optional(),
  allowances: z.array(z.object({ name: z.string().trim().min(1).max(60), amount: moneyInput, taxable: z.boolean().default(true) })).max(20).optional(),
  deductions: z.array(z.object({ name: z.string().trim().min(1).max(60), amount: moneyInput })).max(20).optional(),
  ssnitExempt: z.boolean().optional(),
});

/** Pay details only for those who may see payroll. */
function shown(user, e) {
  const plain = e.get ? e.get({ plain: true }) : e;
  plain.hasPay = plain.basicSalary > 0 || (plain.allowances ?? []).length > 0;
  if (!can(user, 'payroll.view')) for (const k of PAY_FIELDS) delete plain[k];
  return plain;
}

/** Changing pay needs "Run payroll"; sending pay fields without it is refused rather than silently dropped. */
function assertPayAllowed(user, body) {
  const pay = PAY_FIELDS.filter((k) => body[k] !== undefined);
  if (pay.length && !can(user, 'payroll.manage')) throw forbidden('Only those who run payroll can set salary, allowances, deductions or bank details');
}

/** An account belongs to one employee at most. */
async function oneAccountEach(userId, employeeId) {
  if (!userId) return;
  const other = await Employee.findOne({ where: { userId, ...(employeeId && { id: { [Op.ne]: employeeId } }) } });
  if (other) throw conflict(`That account already belongs to ${other.firstName} ${other.lastName} (${other.staffNo})`, 'DUPLICATE');
}

const include = [
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: User, as: 'user', attributes: ['id', 'name', 'email', 'role', 'active'] },
];
const viewer = requireAnyPermission(['employees.view', 'payroll.view']);

router.get('/', viewer, asyncHandler(async (req, res) => {
  const rows = await Employee.findAll({ include, order: [['active', 'DESC'], ['staffNo', 'ASC']] });
  ok(res, rows.map((e) => shown(req.user, e)));
}));

router.get('/:id', viewer, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const e = await Employee.findByPk(req.params.id, { include });
  if (!e) throw notFound('Employee');
  ok(res, shown(req.user, e));
}));

router.post('/', requirePermission('employees.manage'), validate({ body: employeeBody }), asyncHandler(async (req, res) => {
  assertPayAllowed(req.user, req.body);
  if (!req.body.staffNo) {
    // Next EMP number, skipping any number typed in by hand before.
    do req.body.staffNo = await nextNumber('employee', { prefix: 'EMP', width: 4 });
    while (await Employee.findOne({ where: { staffNo: req.body.staffNo } }));
  }
  if (await Employee.findOne({ where: { staffNo: req.body.staffNo } })) throw conflict(`Staff number ${req.body.staffNo} is already used`, 'DUPLICATE');
  await oneAccountEach(req.body.userId, null);
  const e = await Employee.create({ allowances: [], deductions: [], ...req.body });
  await audit(req, 'employee.create', 'Employee', e.id, { staffNo: e.staffNo });
  created(res, shown(req.user, e));
}));

router.put('/:id', requirePermission('employees.manage'), validate({ params: idParam, body: employeeBody.partial() }), asyncHandler(async (req, res) => {
  const e = await Employee.findByPk(req.params.id);
  if (!e) throw notFound('Employee');
  assertPayAllowed(req.user, req.body);
  if (!req.body.staffNo) delete req.body.staffNo;
  else if (req.body.staffNo !== e.staffNo && (await Employee.findOne({ where: { staffNo: req.body.staffNo } }))) throw conflict(`Staff number ${req.body.staffNo} is already used`, 'DUPLICATE');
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
  ok(res, shown(req.user, e));
}));

export default router;
