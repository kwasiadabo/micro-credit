/**
 * Fixed asset register and depreciation.
 *
 *   Purchase (paid now)   Dr asset account (by category)            Cr cash / bank
 *   Already in the books  no entry (bought before the books opened, or through a supplier bill)
 *   Depreciation          Dr Depreciation                           Cr Accumulated depreciation   (per branch)
 *   Disposal              Dr cash (proceeds), Dr Accumulated dep.   Cr asset cost; the difference is a gain or loss
 */
import { ASSET_CATEGORIES, depreciationDue } from '@mc/shared';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { sequelize, FixedAsset, GlAccount } from '../../models/index.js';
import { ensureChart, postJournal, systemAccount } from '../accounting/gl.service.js';

export async function assetAccount(category, transaction) {
  await ensureChart(transaction);
  const a = await GlAccount.findOne({ where: { code: ASSET_CATEGORIES[category] ?? '1500' }, transaction });
  if (!a) throw new Error(`No ledger account for asset category ${category}`);
  return a;
}

async function cashAccountById(id, transaction) {
  const a = await GlAccount.findByPk(id, { transaction });
  if (!a || !a.isCash || !a.active) throw badRequest('Choose the cash, bank or mobile money account it was paid from');
  return a;
}

export async function createAsset(req, input) {
  return sequelize.transaction(async (transaction) => {
    if (input.acquisitionDate > today()) throw badRequest('The purchase date cannot be in the future');
    if (input.method === 'REDUCING_BALANCE' && !(Number(input.ratePct) > 0)) throw badRequest('Enter the yearly depreciation rate for reducing balance');
    if (input.residualValue > input.cost) throw badRequest('The residual value cannot exceed the cost');
    const assetNo = await nextNumber('asset', { prefix: 'FA', width: 6, transaction });
    const asset = await FixedAsset.create({ ...input, assetNo, accumulatedDepreciation: input.accumulatedDepreciation ?? 0, status: 'ACTIVE', createdBy: req.user.id }, { transaction });
    if (input.paidFromAccountId) {
      const cash = await cashAccountById(input.paidFromAccountId, transaction);
      const j = await postJournal(
        { date: input.acquisitionDate, branchId: input.branchId ?? cash.branchId ?? null, sourceType: 'ASSET', sourceId: asset.id, narration: `Purchase of ${asset.name} (${assetNo})`, reference: input.reference ?? null, lines: [{ account: await assetAccount(input.category, transaction), debit: input.cost }, { account: cash, credit: input.cost }], userId: req.user.id, approvedBy: req.user.id },
        transaction,
      );
      await asset.update({ journalId: j?.id ?? null }, { transaction });
    }
    await audit(req, 'asset.create', 'FixedAsset', asset.id, { assetNo, cost: input.cost }, transaction);
    return asset;
  });
}

/** Charge depreciation for every active asset up to the end of `through`'s month. */
export async function runDepreciation(req, { through }) {
  return sequelize.transaction(async (transaction) => {
    const end = new Date(Date.UTC(Number(through.slice(0, 4)), Number(through.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const todayEnd = new Date(Date.UTC(Number(today().slice(0, 4)), Number(today().slice(5, 7)), 0)).toISOString().slice(0, 10);
    if (end > todayEnd) throw badRequest('Depreciation can be charged up to the end of the current month');
    const assets = await FixedAsset.findAll({ where: { status: 'ACTIVE' }, transaction, lock: transaction.LOCK.UPDATE });
    const expense = await systemAccount('DEPRECIATION', transaction);
    const accum = await systemAccount('ACCUM_DEPRECIATION', transaction);
    const lines = [];
    const charged = [];
    for (const a of assets) {
      if (a.acquisitionDate > end) continue;
      const due = depreciationDue(a.get({ plain: true }), end);
      if (!due.months) continue;
      if (due.amount > 0) lines.push({ account: expense, branchId: a.branchId, debit: due.amount, memo: `${a.assetNo} ${a.name}` }, { account: accum, branchId: a.branchId, credit: due.amount, memo: `${a.assetNo} ${a.name}` });
      await a.update({ accumulatedDepreciation: a.accumulatedDepreciation + due.amount, depreciatedThrough: end }, { transaction });
      charged.push({ assetNo: a.assetNo, amount: due.amount, months: due.months });
    }
    const total = charged.reduce((s, c) => s + c.amount, 0);
    if (!charged.length) throw badRequest(`Depreciation is already charged through ${end}`);
    const journal = total ? await postJournal({ date: end > today() ? today() : end, sourceType: 'DEPRECIATION', sourceId: end, narration: `Depreciation to ${end}`, lines, userId: req.user.id, approvedBy: req.user.id }, transaction) : null;
    await audit(req, 'asset.depreciate', 'Journal', journal?.id, { through: end, total, assets: charged.length }, transaction);
    return { through: end, total, assets: charged, journal };
  });
}

export async function disposeAsset(req, id, { date, proceeds = 0, cashAccountId, reason }) {
  return sequelize.transaction(async (transaction) => {
    const a = await findForUpdate(FixedAsset, { id }, { transaction });
    if (!a) throw notFound('Asset');
    if (a.status !== 'ACTIVE') throw conflict('This asset has already been disposed of', 'INVALID_STATUS');
    const d = date ?? today();
    if (d > today() || d < a.acquisitionDate) throw badRequest('Choose a disposal date between the purchase date and today');
    const lines = [{ account: await assetAccount(a.category, transaction), credit: a.cost }];
    if (a.accumulatedDepreciation) lines.push({ account: await systemAccount('ACCUM_DEPRECIATION', transaction), debit: a.accumulatedDepreciation });
    if (proceeds > 0) lines.push({ account: await cashAccountById(cashAccountId, transaction), debit: proceeds });
    const book = a.cost - a.accumulatedDepreciation;
    const gain = proceeds - book;
    if (gain > 0) lines.push({ account: await systemAccount('GAIN_ON_DISPOSAL', transaction), credit: gain });
    if (gain < 0) lines.push({ account: await systemAccount('LOSS_ON_DISPOSAL', transaction), debit: -gain });
    const journal = await postJournal({ date: d, branchId: a.branchId, sourceType: 'ASSET', sourceId: a.id, narration: `Disposal of ${a.name} (${a.assetNo})${reason ? `: ${reason}` : ''}`, lines, userId: req.user.id, approvedBy: req.user.id }, transaction);
    await a.update({ status: 'DISPOSED', disposalDate: d, disposalProceeds: proceeds }, { transaction });
    await audit(req, 'asset.dispose', 'FixedAsset', a.id, { proceeds, gain }, transaction);
    return { asset: a, gain, journal };
  });
}
