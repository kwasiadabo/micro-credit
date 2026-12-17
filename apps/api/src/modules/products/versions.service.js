/**
 * Credit product versions. Every change to a product's terms is kept as a numbered version with the date it took
 * effect, who made it and why. A change can be dated ahead: it waits as SCHEDULED and is applied on its date (at
 * end of day, or as soon as the product is next used). Loans record the version they were applied for under; their
 * own terms are frozen at application in any case (Loan.terms).
 *
 * Not versioned (changed at once): the code, whether the product is offered (active) and the description.
 */
import { Op } from 'sequelize';
import { audit } from '../../lib/audit.js';
import { chargeCodes } from '../../lib/codes.js';
import { conflict, notFound } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { withTx } from '../../lib/tx.js';
import { CreditProduct, ProductCharge, ProductVersion, User } from '../../models/index.js';

export const UNVERSIONED = ['code', 'active', 'description'];
const TERM_FIELDS = [
  'name', 'currency', 'minPrincipal', 'maxPrincipal', 'minInstalments', 'maxInstalments', 'frequencies', 'interestMethod', 'ratePct', 'rateBasis',
  'graceDays', 'graceUnit', 'penaltyMode', 'penaltyAmount', 'penaltyRatePct', 'penaltyGraceDays', 'penaltyCapPct', 'defaultDpdThreshold',
  'allocationOrder', 'requireGuarantor', 'collateralPct', 'charges',
];

const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : today());
const num = (v) => (v == null ? null : String(Number(v)));

/** A product's terms in the shape the product form sends (lists as arrays, rates as strings). */
export function productTerms(p) {
  return {
    name: p.name,
    currency: p.currency,
    minPrincipal: p.minPrincipal,
    maxPrincipal: p.maxPrincipal,
    minInstalments: p.minInstalments,
    maxInstalments: p.maxInstalments,
    frequencies: String(p.frequencies).split(','),
    interestMethod: p.interestMethod,
    ratePct: num(p.ratePct),
    rateBasis: p.rateBasis,
    graceDays: p.graceDays,
    graceUnit: p.graceUnit,
    penaltyMode: p.penaltyMode,
    penaltyAmount: p.penaltyAmount,
    penaltyRatePct: num(p.penaltyRatePct),
    penaltyGraceDays: p.penaltyGraceDays,
    penaltyCapPct: num(p.penaltyCapPct),
    defaultDpdThreshold: p.defaultDpdThreshold,
    allocationOrder: String(p.allocationOrder).split(','),
    requireGuarantor: !!p.requireGuarantor,
    collateralPct: num(p.collateralPct ?? 0),
    charges: (p.charges ?? []).filter((c) => c.active !== false).map((c) => ({ code: c.code, name: c.name, calcType: c.calcType, amount: c.amount ?? 0, ratePct: num(c.ratePct), timing: c.timing })),
  };
}

/** Terms from a form body, normalised like productTerms so the two compare. */
export function normaliseTerms(body) {
  const t = {};
  for (const k of TERM_FIELDS) if (body[k] !== undefined) t[k] = body[k];
  for (const k of ['ratePct', 'penaltyRatePct', 'penaltyCapPct', 'collateralPct']) if (k in t) t[k] = num(t[k]);
  if (t.charges) t.charges = t.charges.map((c) => ({ code: c.code ?? null, name: c.name, calcType: c.calcType, amount: c.amount ?? 0, ratePct: num(c.ratePct), timing: c.timing }));
  return t;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Charges compare without their codes (a blank code is made from the name). */
const comparable = (k, v) => (k === 'charges' ? (v ?? []).map(({ code: _c, ...c }) => c) : v);

export function diffTerms(before, after) {
  return TERM_FIELDS.filter((k) => k in after && !same(comparable(k, before[k]), comparable(k, after[k]))).map((field) => ({ field, from: before[field] ?? null, to: after[field] ?? null }));
}

export function toRow(body) {
  const { charges: _charges, frequencies, allocationOrder, ...rest } = body;
  const row = { ...rest };
  if (frequencies) row.frequencies = frequencies.join(',');
  if (allocationOrder) row.allocationOrder = allocationOrder.join(',');
  return row;
}

export async function replaceCharges(productId, charges, transaction) {
  // Charges are soft-deactivated (not deleted) so historic loans keep pointing at real rows.
  await ProductCharge.update({ active: false }, { where: { productId }, transaction });
  for (const c of chargeCodes(charges)) await ProductCharge.create({ ...c, productId, active: true }, { transaction });
}

const withCharges = (id, transaction) => CreditProduct.findByPk(id, { include: [{ model: ProductCharge, as: 'charges', required: false, where: { active: true } }], transaction });

/** Version 1 for a product made before versions existed: its terms as they are, from the day it was created. */
async function ensureBaseVersion(p, transaction) {
  if (await ProductVersion.count({ where: { productId: p.id }, transaction })) return;
  const full = await withCharges(p.id, transaction);
  await ProductVersion.create({ productId: p.id, versionNo: 1, effectiveFrom: dayOf(p.createdAt), status: 'APPLIED', terms: productTerms(full), changes: [], reason: 'Terms when versions started', createdBy: null, appliedAt: new Date() }, { transaction });
  await p.update({ currentVersion: 1 }, { transaction });
}

async function nextVersionNo(productId, transaction) {
  return ((await ProductVersion.max('versionNo', { where: { productId }, transaction })) ?? 0) + 1;
}

/** A new product starts at version 1. */
export async function firstVersion(req, p, transaction) {
  const full = await withCharges(p.id, transaction);
  await ProductVersion.create({ productId: p.id, versionNo: 1, effectiveFrom: today(), status: 'APPLIED', terms: productTerms(full), changes: [], reason: null, createdBy: req.user.id, appliedAt: new Date() }, { transaction });
  await p.update({ currentVersion: 1 }, { transaction });
}

/**
 * Change a product's terms: now (a new version from today) or from a later date (scheduled). `terms` is the
 * product's full terms after the change. Returns { version, changes } (version null when nothing changed).
 */
export async function changeTerms(req, p, { terms, effectiveFrom, reason }, transaction) {
  await ensureBaseVersion(p, transaction);
  const current = productTerms(await withCharges(p.id, transaction));
  const changes = diffTerms(current, terms);
  if (!changes.length) return { version: null, changes };
  const scheduled = await ProductVersion.findOne({ where: { productId: p.id, status: 'SCHEDULED' }, transaction });
  if (scheduled) throw conflict(`Version ${scheduled.versionNo} of this product is scheduled from ${scheduled.effectiveFrom}. Cancel it before changing the terms again.`, 'CHANGE_SCHEDULED');
  const versionNo = await nextVersionNo(p.id, transaction);
  const later = effectiveFrom && effectiveFrom > today();
  const version = await ProductVersion.create({ productId: p.id, versionNo, effectiveFrom: later ? effectiveFrom : today(), status: later ? 'SCHEDULED' : 'APPLIED', terms: { ...current, ...terms }, changes, reason: reason ?? null, createdBy: req.user.id, appliedAt: later ? null : new Date() }, { transaction });
  if (!later) await applyTerms(p, version, transaction);
  await audit(req, later ? 'product.schedule_change' : 'product.version', 'CreditProduct', p.id, { versionNo, effectiveFrom: version.effectiveFrom, changes, reason }, transaction);
  return { version, changes };
}

async function applyTerms(p, version, transaction) {
  await p.update({ ...toRow(version.terms), currentVersion: version.versionNo }, { transaction });
  if (version.terms.charges) await replaceCharges(p.id, version.terms.charges, transaction);
}

/** Apply scheduled versions whose date has come (all products, or one). */
export async function applyDueVersions({ productId, transaction: outer } = {}) {
  const due = await ProductVersion.findAll({ where: { status: 'SCHEDULED', effectiveFrom: { [Op.lte]: today() }, ...(productId && { productId }) }, order: [['effectiveFrom', 'ASC'], ['versionNo', 'ASC']], transaction: outer });
  for (const v of due) {
    await withTx(outer, async (transaction) => {
      const p = await CreditProduct.findByPk(v.productId, { transaction });
      await applyTerms(p, v, transaction);
      await v.update({ status: 'APPLIED', appliedAt: new Date() }, { transaction });
    });
  }
  return due.length;
}

export async function productVersions(productId) {
  return ProductVersion.findAll({ where: { productId }, include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }], order: [['versionNo', 'DESC']] });
}

export async function cancelScheduled(req, productId, versionId) {
  return withTx(null, async (transaction) => {
    const v = await ProductVersion.findOne({ where: { id: versionId, productId }, transaction });
    if (!v) throw notFound('Product version');
    if (v.status !== 'SCHEDULED') throw conflict('Only a scheduled change can be cancelled', 'INVALID_STATUS');
    await v.update({ status: 'CANCELLED' }, { transaction });
    await audit(req, 'product.cancel_change', 'CreditProduct', productId, { versionNo: v.versionNo, effectiveFrom: v.effectiveFrom }, transaction);
    return v;
  });
}
