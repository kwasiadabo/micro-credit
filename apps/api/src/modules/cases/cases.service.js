/**
 * Cases register (BoG consumer protection; credit reporting; Data Protection Act):
 *   COMPLAINT       a customer complaint
 *   BUREAU_DISPUTE  a customer disputes what was reported to a credit bureau: investigated, corrected, bureau updated
 *   DATA_REQUEST    a customer asks to see, correct or delete their personal data
 *   DATA_BREACH     personal data lost or exposed (only compliance sees these; anyone may report one)
 *
 * A case is logged by whoever receives it, gets a deadline (received date + the days for its kind, Compliance
 * settings), is assigned to an owner, worked (notes), resolved (what was done, when and how the customer was told)
 * and closed. Every step is a note on the case and in the audit log. The monthly report counts them.
 */
import { Op } from 'sequelize';
import { CASE_CATEGORIES, CASE_KIND_LABELS, addDays, can } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { withTx } from '../../lib/tx.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import { Branch, Case, CaseNote, Customer, Loan, User } from '../../models/index.js';
import { complianceSettings } from '../compliance/settings.js';

const userAttrs = ['id', 'name'];
const include = [
  { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'phone'] },
  { model: Loan, as: 'loan', attributes: ['id', 'loanNo'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: User, as: 'assignee', attributes: userAttrs },
  { model: User, as: 'creator', attributes: userAttrs },
  { model: User, as: 'resolver', attributes: userAttrs },
];

const seesBreaches = (user) => can(user, 'compliance.view') || can(user, 'compliance.manage');

/** May this user act on (assign, resolve, close) the case? Breaches: compliance only. */
function assertCanManage(user, c) {
  if (c.kind === 'DATA_BREACH' ? !can(user, 'compliance.manage') : !can(user, 'cases.manage')) {
    throw forbidden(c.kind === 'DATA_BREACH' ? 'Only compliance handles data breaches' : 'Only a branch manager or administrator handles cases');
  }
}

function assertCanSee(user, c) {
  if (c.kind === 'DATA_BREACH' && !seesBreaches(user) && c.createdBy !== user.id) throw notFound('Case');
  if (c.createdBy !== user.id) assertInScope(user, c);
}

const overdue = (c, t = today()) => ['OPEN', 'IN_PROGRESS'].includes(c.status) && c.dueDate < t;
const decorate = (user) => (c) => {
  const p = c.get({ plain: true });
  return { ...p, kindLabel: CASE_KIND_LABELS[p.kind], overdue: overdue(p), canManage: p.kind === 'DATA_BREACH' ? can(user, 'compliance.manage') : can(user, 'cases.manage') };
};

export async function listCases(req, { kind, status, q, overdueOnly, customerId, assignedToMe }) {
  const where = { ...scopeWhere(req.user) };
  const t = today();
  if (kind) where.kind = kind;
  if (!seesBreaches(req.user)) {
    if (kind === 'DATA_BREACH') where.createdBy = req.user.id;
    else where.kind = kind ?? { [Op.ne]: 'DATA_BREACH' };
  }
  if (status === 'ACTIVE') where.status = ['OPEN', 'IN_PROGRESS'];
  else if (status) where.status = status;
  if (overdueOnly) Object.assign(where, { status: ['OPEN', 'IN_PROGRESS'], dueDate: { [Op.lt]: t } });
  if (customerId) where.customerId = customerId;
  if (assignedToMe) where.assignedTo = req.user.id;
  if (q) where[Op.or] = [{ caseNo: { [Op.like]: `%${q}%` } }, { subject: { [Op.like]: `%${q}%` } }];
  const rows = await Case.findAll({ where, include, order: [['id', 'DESC']], limit: 1000 });
  return rows.map(decorate(req.user));
}

export async function getCase(req, id) {
  const c = await Case.findByPk(id, { include: [...include, { model: CaseNote, as: 'notes', include: [{ model: User, as: 'author', attributes: userAttrs }] }], order: [[{ model: CaseNote, as: 'notes' }, 'id', 'ASC']] });
  if (!c) throw notFound('Case');
  assertCanSee(req.user, c);
  return decorate(req.user)(c);
}

const note = (caseId, action, text, user, transaction) => CaseNote.create({ caseId, action, note: text ?? null, createdBy: user.id }, { transaction });

export async function openCase(req, input) {
  const { kind, category, channel, subject, details, customerId, loanId, receivedDate = today(), assignedTo, extra } = input;
  if (!CASE_CATEGORIES[kind].includes(category)) throw badRequest('Choose a category of this kind of case');
  if (receivedDate > today()) throw badRequest('The received date can\'t be in the future');
  if (kind !== 'DATA_BREACH' && !customerId) throw badRequest('Choose the customer');
  return withTx(null, async (transaction) => {
    let customer = null;
    let branchId = req.user.branchId;
    let officerId = req.user.id;
    if (customerId) {
      customer = await Customer.findByPk(customerId, { transaction });
      if (!customer) throw notFound('Customer');
      assertInScope(req.user, customer);
      branchId = customer.branchId;
      officerId = customer.officerId ?? req.user.id;
    }
    if (loanId) {
      const loan = await Loan.findByPk(loanId, { attributes: ['id', 'customerId'], transaction });
      if (!loan || loan.customerId !== customerId) throw badRequest('That loan is not this customer\'s');
    }
    if (!branchId) {
      const first = await Branch.findOne({ order: [['id', 'ASC']], transaction });
      branchId = first.id;
    }
    const { caseDays } = await complianceSettings(transaction);
    const caseNo = await nextNumber('case', { prefix: 'CS', width: 6, transaction });
    const c = await Case.create({
      caseNo, kind, category, channel, subject, details, customerId: customerId ?? null, loanId: loanId ?? null, branchId, officerId,
      receivedDate, dueDate: addDays(receivedDate, caseDays?.[kind] ?? 10), assignedTo: null, extra: extra ?? null, createdBy: req.user.id,
    }, { transaction });
    await note(c.id, 'NOTE', `Logged (${CASE_KIND_LABELS[kind].toLowerCase()})`, req.user, transaction);
    await audit(req, 'case.open', 'Case', c.id, { caseNo, kind, category, customerId }, transaction);
    if (assignedTo && (kind === 'DATA_BREACH' ? can(req.user, 'compliance.manage') : can(req.user, 'cases.manage'))) await assign(req, c, assignedTo, transaction);
    return c;
  }).then((c) => getCase(req, c.id));
}

async function assign(req, c, userId, transaction) {
  const u = await User.findByPk(userId, { attributes: ['id', 'name', 'active'], transaction });
  if (!u || u.active === false) throw badRequest('Choose an active staff member');
  await c.update({ assignedTo: u.id, ...(c.status === 'OPEN' && { status: 'IN_PROGRESS' }) }, { transaction });
  await note(c.id, 'ASSIGNED', `Assigned to ${u.name}`, req.user, transaction);
}

/** Owner, category, deadline, extra details; or a note. */
export async function updateCase(req, id, { assignedTo, category, dueDate, extra, note: text }) {
  return withTx(null, async (transaction) => {
    const c = await Case.findByPk(id, { transaction });
    if (!c) throw notFound('Case');
    assertCanSee(req.user, c);
    const managing = assignedTo !== undefined || category !== undefined || dueDate !== undefined || extra !== undefined;
    if (managing) assertCanManage(req.user, c);
    if (c.status === 'CLOSED' && managing) throw badRequest('The case is closed: reopen it first');
    if (category !== undefined) {
      if (!CASE_CATEGORIES[c.kind].includes(category)) throw badRequest('Choose a category of this kind of case');
      await c.update({ category }, { transaction });
    }
    if (dueDate !== undefined && dueDate !== c.dueDate) {
      if (!text) throw badRequest('Say why the deadline changes');
      await c.update({ dueDate }, { transaction });
      await note(c.id, 'NOTE', `Deadline moved to ${dueDate}`, req.user, transaction);
    }
    if (extra !== undefined) await c.update({ extra: { ...(c.extra ?? {}), ...extra } }, { transaction });
    if (assignedTo) await assign(req, c, assignedTo, transaction);
    if (text) await note(c.id, 'NOTE', text, req.user, transaction);
    await audit(req, 'case.update', 'Case', c.id, { assignedTo, category, dueDate, extra, note: text }, transaction);
    return c.id;
  }).then((cid) => getCase(req, cid));
}

/** What was done, and when and how the customer was told (not needed for a breach that touched no customer). */
export async function resolveCase(req, id, { resolution, customerInformedAt, customerInformedHow, extra }) {
  return withTx(null, async (transaction) => {
    const c = await Case.findByPk(id, { transaction });
    if (!c) throw notFound('Case');
    assertCanSee(req.user, c);
    assertCanManage(req.user, c);
    if (!['OPEN', 'IN_PROGRESS'].includes(c.status)) throw badRequest('The case is already resolved');
    if (c.customerId && !customerInformedAt) throw badRequest('Say when the customer was told the outcome');
    if (customerInformedAt && customerInformedAt > today()) throw badRequest('The date the customer was told can\'t be in the future');
    const merged = { ...(c.extra ?? {}), ...(extra ?? {}) };
    if (c.kind === 'BUREAU_DISPUTE' && merged.corrected && !merged.bureauUpdatedAt) throw badRequest('Record when the correction was sent to the credit bureau');
    await c.update({ status: 'RESOLVED', resolution, resolvedAt: new Date(), resolvedBy: req.user.id, customerInformedAt: customerInformedAt ?? null, customerInformedHow: customerInformedHow ?? null, extra: merged }, { transaction });
    await note(c.id, 'RESOLVED', resolution, req.user, transaction);
    await audit(req, 'case.resolve', 'Case', c.id, { resolution, customerInformedAt, customerInformedHow, extra }, transaction);
    return c.id;
  }).then((cid) => getCase(req, cid));
}

export async function closeOrReopen(req, id, { action, note: text }) {
  return withTx(null, async (transaction) => {
    const c = await Case.findByPk(id, { transaction });
    if (!c) throw notFound('Case');
    assertCanSee(req.user, c);
    assertCanManage(req.user, c);
    if (action === 'CLOSE') {
      if (c.status !== 'RESOLVED') throw badRequest('Resolve the case first');
      await c.update({ status: 'CLOSED' }, { transaction });
    } else {
      if (!['RESOLVED', 'CLOSED'].includes(c.status)) throw badRequest('The case is still open');
      if (!text) throw badRequest('Say why it is reopened');
      await c.update({ status: 'IN_PROGRESS', resolvedAt: null, resolvedBy: null }, { transaction });
    }
    await note(c.id, action === 'CLOSE' ? 'CLOSED' : 'REOPENED', text, req.user, transaction);
    await audit(req, action === 'CLOSE' ? 'case.close' : 'case.reopen', 'Case', c.id, { note: text }, transaction);
    return c.id;
  }).then((cid) => getCase(req, cid));
}

const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86_400_000);

/**
 * Monthly report: every case received in the month or still open at its end, with how long each took and whether
 * it met its deadline; the summary counts them by kind.
 */
export async function casesReport(req, { month, kind }) {
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const where = {
    ...scopeWhere(req.user),
    receivedDate: { [Op.lte]: to },
    [Op.or]: [{ receivedDate: { [Op.gte]: from } }, { status: ['OPEN', 'IN_PROGRESS'] }, { resolvedAt: { [Op.gte]: from } }],
  };
  if (kind) where.kind = kind;
  if (!seesBreaches(req.user)) where.kind = kind && kind !== 'DATA_BREACH' ? kind : { [Op.ne]: 'DATA_BREACH' };
  const cases = await Case.findAll({ where, include, order: [['receivedDate', 'ASC'], ['id', 'ASC']] });
  const rows = cases.map((c) => {
    const resolvedDay = c.resolvedAt ? new Date(c.resolvedAt).toISOString().slice(0, 10) : null;
    const end = resolvedDay ?? (to < today() ? to : today());
    return {
      caseNo: c.caseNo,
      received: c.receivedDate,
      kind: CASE_KIND_LABELS[c.kind],
      category: c.category.replaceAll('_', ' ').toLowerCase(),
      customer: c.customer ? [c.customer.firstName, c.customer.lastName].join(' ') : '—',
      branch: c.branch?.name,
      subject: c.subject,
      owner: c.assignee?.name ?? '—',
      status: c.status.replace('_', ' ').toLowerCase(),
      due: c.dueDate,
      resolved: resolvedDay,
      days: daysBetween(c.receivedDate, end),
      onTime: resolvedDay ? (resolvedDay <= c.dueDate ? 'Yes' : 'No') : end > c.dueDate ? 'Overdue' : 'Open',
      told: c.customerInformedAt,
    };
  });
  const inMonth = rows.filter((r) => r.received >= from);
  const resolved = rows.filter((r) => r.resolved && r.resolved >= from && r.resolved <= to);
  const onTime = resolved.filter((r) => r.onTime === 'Yes').length;
  return {
    key: `cases-${month}`,
    title: `Complaints and requests — ${month}`,
    summary: [
      { label: 'Received', value: inMonth.length, type: 'int' },
      ...['COMPLAINT', 'BUREAU_DISPUTE', 'DATA_REQUEST', 'DATA_BREACH'].filter((k) => (!kind || k === kind) && (k !== 'DATA_BREACH' || seesBreaches(req.user))).map((k) => ({ label: CASE_KIND_LABELS[k], value: inMonth.filter((r) => r.kind === CASE_KIND_LABELS[k]).length, type: 'int' })),
      { label: 'Resolved in the month', value: resolved.length, type: 'int' },
      { label: 'Resolved on time', value: resolved.length ? `${Math.round((onTime / resolved.length) * 100)}%` : '—', type: 'text' },
      { label: 'Still open', value: rows.filter((r) => !r.resolved).length, type: 'int' },
      { label: 'Overdue', value: rows.filter((r) => r.onTime === 'Overdue').length, type: 'int' },
    ],
    columns: [
      { key: 'caseNo', label: 'Case', type: 'text' },
      { key: 'received', label: 'Received', type: 'date' },
      { key: 'kind', label: 'Kind', type: 'text' },
      { key: 'category', label: 'Category', type: 'text' },
      { key: 'customer', label: 'Customer', type: 'text' },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'subject', label: 'Subject', type: 'text' },
      { key: 'owner', label: 'Owner', type: 'text' },
      { key: 'status', label: 'Status', type: 'text' },
      { key: 'due', label: 'Due', type: 'date' },
      { key: 'resolved', label: 'Resolved', type: 'date' },
      { key: 'days', label: 'Days', type: 'int' },
      { key: 'onTime', label: 'On time', type: 'text' },
      { key: 'told', label: 'Customer told', type: 'date' },
    ],
    rows,
  };
}
