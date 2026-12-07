/**
 * Collateral is usually cash: a share of the loan paid with the registration fee and held (locked) in the
 * customer's savings until the loan is repaid (see loans/upfront.service.js). `listCashCollateral` lists it.
 *
 * Collateral register: other, non-cash security pledged for loans (vehicles, land documents, equipment ...),
 * with its value, the documents held and where they are kept. Officers record it; a manager releases it
 * (normally once the loan is repaid) or marks it realised after it was sold to recover a debt.
 * Coverage = forced-sale value of what is held ÷ the loan's balance.
 */
import { Op } from 'sequelize';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import { sequelize, Branch, Collateral, Customer, Loan, Repayment, User } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';
import { requirementFor } from '../loans/upfront.service.js';

const include = [
  { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'branchId', 'officerId'] },
  { model: Loan, as: 'loan', attributes: ['id', 'loanNo', 'status', 'principal', 'totalOutstanding'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: User, as: 'receiver', attributes: ['id', 'name'] },
  { model: User, as: 'releaser', attributes: ['id', 'name'] },
];

async function load(req, id, transaction) {
  const c = await Collateral.findByPk(id, { include, transaction });
  if (!c) throw notFound('Collateral');
  assertInScope(req.user, c.customer);
  return c;
}

export async function listCollateral(req, { customerId, loanId, status, q }) {
  const where = {};
  if (customerId) where.customerId = customerId;
  if (loanId) where.loanId = loanId;
  if (status) where.status = status;
  if (q) where[Op.or] = [{ description: { [Op.like]: `%${q}%` } }, { identifier: { [Op.like]: `%${q}%` } }, { collateralNo: { [Op.like]: `%${q}%` } }];
  const rows = await Collateral.findAll({ where, include: include.map((i) => (i.as === 'customer' ? { ...i, where: scopeWhere(req.user), required: true } : i)), order: [['id', 'DESC']], limit: 500 });
  return rows;
}

/**
 * Cash collateral by loan: what the loan requires, what is held in savings now, what was applied to the loan
 * and when the rest was released. State: AWAITING (not paid yet), HELD, APPLIED (all used on the loan), RELEASED.
 */
export async function listCashCollateral(req, { customerId, loanId, status, q }) {
  // Paid: the amount is on the loan. Not paid yet (applications): worked out from the product and settings.
  const where = { ...scopeWhere(req.user), [Op.and]: [{ [Op.or]: [{ collateralAmount: { [Op.gt]: 0 } }, { upfrontPaidDate: null, status: ['PENDING', 'APPROVED'] }] }] };
  if (customerId) where.customerId = customerId;
  if (loanId) where.id = loanId;
  if (!loanId) where.status = { [Op.notIn]: ['REJECTED', 'CANCELLED'] };
  const cust = { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone'] };
  if (q) {
    where[Op.and].push({ [Op.or]: [{ loanNo: { [Op.like]: `%${q}%` } }, { '$customer.firstName$': { [Op.like]: `%${q}%` } }, { '$customer.lastName$': { [Op.like]: `%${q}%` } }, { '$customer.customerNo$': { [Op.like]: `%${q}%` } }] });
  }
  const loans = await Loan.findAll({
    where,
    include: [cust, { model: Branch, as: 'branch', attributes: ['id', 'name'] }],
    order: [['id', 'DESC']],
    limit: 1000,
  });
  const applied = new Map(loans.length
    ? (await Repayment.findAll({ where: { loanId: loans.map((l) => l.id), method: 'COLLATERAL', reversed: false }, attributes: ['loanId', [sequelize.fn('SUM', sequelize.col('amount')), 'total']], group: ['loanId'], raw: true })).map((r) => [r.loanId, Number(r.total)])
    : []);
  const settings = await getSettings();
  const rows = loans.map((l) => ({ l, required: l.upfrontPaidDate ? l.collateralAmount : requirementFor(l, settings).collateral })).filter((x) => x.required > 0).map(({ l, required }) => {
    const used = applied.get(l.id) ?? 0;
    const state = !l.upfrontPaidDate ? 'AWAITING' : l.collateralHeld > 0 ? 'HELD' : l.collateralReleasedDate ? 'RELEASED' : used > 0 ? 'APPLIED' : 'RELEASED';
    return { loanId: l.id, loanNo: l.loanNo, loanStatus: l.status, customer: l.customer, branch: l.branch, principal: l.principal, outstanding: l.totalOutstanding, required, held: l.collateralHeld ?? 0, applied: used, releasedDate: l.collateralReleasedDate, paidDate: l.upfrontPaidDate, migrated: l.upfrontMethod === 'MIGRATED', receiptNo: l.upfrontReceiptNo, state };
  });
  const out = status ? rows.filter((r) => r.state === status) : rows;
  return { rows: out, totals: { held: out.reduce((a, r) => a + r.held, 0), awaiting: out.filter((r) => r.state === 'AWAITING').reduce((a, r) => a + r.required, 0), loans: out.length } };
}

async function checkLoan(customer, loanId, transaction) {
  if (!loanId) return;
  const l = await Loan.findByPk(loanId, { transaction });
  if (!l || l.customerId !== customer.id) throw badRequest('The loan does not belong to this customer');
  if (!['PENDING', 'APPROVED', 'ACTIVE'].includes(l.status)) throw badRequest(`Collateral can't be added to a ${l.status.toLowerCase()} loan`);
}

export async function addCollateral(req, input) {
  const customer = await Customer.findByPk(input.customerId);
  if (!customer) throw notFound('Customer');
  assertInScope(req.user, customer);
  await checkLoan(customer, input.loanId);
  if (input.forcedSaleValue > input.marketValue) throw badRequest('The forced-sale value cannot be more than the market value');
  return sequelize.transaction(async (transaction) => {
    const collateralNo = await nextNumber('collateral', { prefix: 'COL', width: 6, transaction });
    const c = await Collateral.create({ ...input, collateralNo, branchId: customer.branchId, status: 'HELD', receivedDate: input.receivedDate ?? today(), receivedBy: req.user.id }, { transaction });
    await audit(req, 'collateral.add', 'Collateral', c.id, { collateralNo, type: input.type, loanId: input.loanId, marketValue: input.marketValue }, transaction);
    return c;
  });
}

export async function updateCollateral(req, id, input) {
  const c = await load(req, id);
  if (c.status !== 'HELD') throw conflict('Only collateral still held can be changed', 'NOT_HELD');
  if (input.loanId !== undefined) await checkLoan(c.customer, input.loanId);
  const mv = input.marketValue ?? c.marketValue;
  const fsv = input.forcedSaleValue ?? c.forcedSaleValue;
  if (fsv > mv) throw badRequest('The forced-sale value cannot be more than the market value');
  await c.update(input);
  await audit(req, 'collateral.update', 'Collateral', c.id, input);
  return load(req, id);
}

/** Release (return to the owner) or realise (sold to recover the debt). */
export async function closeCollateral(req, id, { action, notes }) {
  const c = await load(req, id);
  if (c.status !== 'HELD') throw conflict(`This collateral was already ${c.status.toLowerCase()}`, 'NOT_HELD');
  if (action === 'RELEASE' && c.loan && ['ACTIVE', 'APPROVED'].includes(c.loan.status) && !(notes && notes.trim().length >= 10)) {
    throw conflict(`Loan ${c.loan.loanNo} is still ${c.loan.status.toLowerCase()}. To release the collateral anyway, give the reason in the notes.`, 'LOAN_RUNNING');
  }
  await c.update({ status: action === 'RELEASE' ? 'RELEASED' : 'REALISED', releasedDate: today(), releasedBy: req.user.id, releaseNotes: notes ?? null });
  await audit(req, `collateral.${action.toLowerCase()}`, 'Collateral', c.id, { notes });
  return load(req, id);
}

/** What secures a loan: collateral held, its values and the coverage of the balance. */
export async function loanCoverage(loan) {
  const held = await Collateral.findAll({ where: { loanId: loan.id }, include: [{ model: User, as: 'receiver', attributes: ['id', 'name'] }], order: [['id', 'ASC']] });
  const active = held.filter((c) => c.status === 'HELD');
  const fsv = active.reduce((t, c) => t + c.forcedSaleValue, 0);
  const mv = active.reduce((t, c) => t + c.marketValue, 0);
  const exposure = loan.status === 'ACTIVE' ? loan.totalOutstanding : loan.principal;
  return { items: held, marketValue: mv, forcedSaleValue: fsv, cashCollateral: loan.collateralHeld ?? 0, exposure, coveragePct: exposure ? Math.round(((fsv + (loan.collateralHeld ?? 0)) / exposure) * 1000) / 10 : null };
}
