import { FEATURES, portfolioOnly, companyWide } from '@mc/shared';
import { Router } from 'express';
import { z } from 'zod';
import { assertInScope, requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { audit, changes } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { idParam, isoDate, optionalString, positiveMoney } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { sequelize, Account, AccountTransaction, Customer, SavingsProduct, User } from '../../models/index.js';
import { openAccount } from './accounts.service.js';
import { collateralHeld, post } from './ledger.service.js';
import { heldFor } from '../loans/upfront.service.js';
import { postSavings } from '../accounting/postings.js';
import { withRole } from '../../lib/roles.js';
import { assertMinimum, assertNoActiveLoan, assertProduct } from '../savings/savings.service.js';
import { guardDuplicate } from '../../lib/duplicates.js';

const router = Router();
const custInclude = { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'branchId', 'officerId'] };
const productInclude = { model: SavingsProduct, as: 'savingsProduct', attributes: ['id', 'code', 'name', 'kind', 'ratePct', 'minBalance'] };

async function loadAccount(req, id) {
  const account = await Account.findByPk(id, { include: [custInclude, productInclude, { model: User, as: 'agent', attributes: ['id', 'name'] }] });
  if (!account) throw notFound('Account');
  assertInScope(req.user, account.customer);
  if (account.type === 'SAVINGS') {
    const held = await collateralHeld(account.customerId);
    account.dataValues.collateralHeld = held;
    account.dataValues.available = Math.max(0, account.balance - held);
    account.dataValues.collateralLoans = await heldFor(account.customerId);
  }
  return account;
}

router.get(
  '/',
  validate({ query: z.object({ ...pageQuery, type: z.enum(['LOAN', 'SAVINGS', 'SUSU']).optional(), customerId: z.coerce.number().int().optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.type) where.type = q.type;
    if (q.customerId) where.customerId = q.customerId;
    const { rows, count } = await Account.findAndCountAll({
      where,
      include: [{ ...custInclude, where: scopeWhere(req.user), required: true }],
      order: [['id', 'DESC']],
      ...pageOpts(q),
    });
    for (const a of rows.filter((x) => x.type === 'SAVINGS')) {
      const held = await collateralHeld(a.customerId);
      a.dataValues.collateralHeld = held;
      a.dataValues.available = Math.max(0, a.balance - held);
    }
    ok(res, rows, pageMeta(q, count));
  }),
);

router.post(
  '/',
  requirePermission('accounts.manage'),
  validate({
    body: z.object({
      customerId: z.coerce.number().int().positive(),
      type: z.enum(['SAVINGS', 'SUSU']).default('SAVINGS'),
      savingsProductId: z.coerce.number().int().positive().optional().nullable(),
      susuDailyAmount: positiveMoney.optional(),
      agentId: z.coerce.number().int().positive().optional().nullable(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { type } = req.body;
    if (type === 'SUSU' && !FEATURES.susu) throw badRequest('Susu accounts are not offered at the moment');
    const customer = await Customer.findByPk(req.body.customerId);
    if (!customer) throw notFound('Customer');
    assertInScope(req.user, customer);
    const existing = await Account.findOne({ where: { customerId: customer.id, type, status: 'ACTIVE' } });
    if (existing) throw badRequest(`Customer already has an active ${type === 'SUSU' ? 'susu' : 'savings'} account`);
    if (type === 'SUSU' && !req.body.savingsProductId) {
      const any = await SavingsProduct.count({ where: { kind: 'SUSU', active: true } });
      throw badRequest(any ? 'Choose a susu product' : 'No susu product is set up yet. Set one up under Savings & deposits → Products first');
    }
    const product = await assertProduct(req.body.savingsProductId, type, undefined);
    if (type === 'SUSU' && !req.body.susuDailyAmount) throw badRequest('Enter the agreed daily contribution');
    if (req.body.agentId) {
      const agent = await User.findByPk(req.body.agentId);
      if (!agent?.active || (agent.branchId !== customer.branchId && !companyWide(await withRole(agent.get({ plain: true }))))) throw badRequest('The susu agent must be an active staff member of the customer\'s branch');
    }
    const account = await sequelize.transaction(async (transaction) => {
      const a = await openAccount({ customer, type, userId: req.user.id, openedDate: today() }, transaction);
      await a.update({ savingsProductId: product?.id ?? null, ...(type === 'SUSU' && { susuDailyAmount: req.body.susuDailyAmount, susuCycleStart: today(), agentId: req.body.agentId ?? (portfolioOnly(req.user) ? req.user.id : null) }) }, { transaction });
      await audit(req, 'account.open', 'Account', a.id, { accountNo: a.accountNo, type, savingsProductId: product?.id }, transaction);
      return a;
    });
    created(res, account);
  }),
);

/** Put a savings account on a product (interest) or change the susu terms. */
router.put(
  '/:id',
  requirePermission('accounts.manage'),
  validate({ params: idParam, body: z.object({ savingsProductId: z.coerce.number().int().positive().nullable().optional(), susuDailyAmount: positiveMoney.optional(), agentId: z.coerce.number().int().positive().nullable().optional() }) }),
  asyncHandler(async (req, res) => {
    const account = await loadAccount(req, req.params.id);
    if (account.type === 'LOAN') throw badRequest('Loan accounts have no savings product');
    const patch = {};
    if (account.type === 'SUSU' && req.body.savingsProductId === null) throw badRequest('A susu account must stay on a susu product');
    if (req.body.savingsProductId !== undefined) patch.savingsProductId = (await assertProduct(req.body.savingsProductId, account.type))?.id ?? null;
    if (account.type === 'SUSU' && req.body.susuDailyAmount) patch.susuDailyAmount = req.body.susuDailyAmount;
    if (account.type === 'SUSU' && req.body.agentId !== undefined) patch.agentId = req.body.agentId;
    const changed = changes(account, patch);
    await account.update(patch);
    await audit(req, 'account.update', 'Account', account.id, { changes: changed });
    ok(res, await loadAccount(req, account.id));
  }),
);

router.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadAccount(req, req.params.id))));

router.get(
  '/:id/statement',
  validate({ params: idParam, query: z.object({ from: isoDate.optional(), to: isoDate.optional() }) }),
  asyncHandler(async (req, res) => {
    const account = await loadAccount(req, req.params.id);
    const { from, to } = req.validatedQuery;
    const txns = await AccountTransaction.findAll({
      where: { accountId: account.id },
      include: [{ model: User, as: 'poster', attributes: ['id', 'name'] }],
      order: [['id', 'ASC']],
    });
    // Opening balance = balance after the last entry before `from`.
    const before = from ? txns.filter((t) => t.txnDate < from) : [];
    const opening = before.length ? before[before.length - 1].balanceAfter : 0;
    const lines = txns.filter((t) => (!from || t.txnDate >= from) && (!to || t.txnDate <= to));
    ok(res, { account, openingBalance: opening, closingBalance: lines.length ? lines[lines.length - 1].balanceAfter : opening, transactions: lines });
  }),
);

const txnBody = z.object({ amount: positiveMoney, reference: optionalString(100), narration: optionalString(255), confirmDuplicate: z.boolean().optional() });

for (const [path, type, direction] of [
  ['deposit', 'DEPOSIT', 'CREDIT'],
  ['withdraw', 'WITHDRAWAL', 'DEBIT'],
]) {
  router.post(
    `/:id/${path}`,
    requirePermission('savings.transact'),
    validate({ params: idParam, body: txnBody }),
    asyncHandler(async (req, res) => {
      await loadAccount(req, req.params.id);
      const txn = await sequelize.transaction(async (transaction) => {
        const account = await findForUpdate(Account, { id: req.params.id }, { transaction });
        if (account.type === 'LOAN') throw badRequest('Deposits and withdrawals are only allowed on savings and susu accounts');
        if (account.status !== 'ACTIVE') throw badRequest('Account is not active');
        await guardDuplicate({ model: AccountTransaction, where: { accountId: account.id, type }, amount: req.body.amount, reference: req.body.reference, confirm: req.body.confirmDuplicate, what: `a ${path === 'deposit' ? 'deposit' : 'withdrawal'} on this account`, label: (r) => `entry ${r.id}`, transaction });
        if (path === 'withdraw') {
          await assertNoActiveLoan(account, transaction);
          await assertMinimum(account, req.body.amount, transaction);
        }
        const { confirmDuplicate: _c, ...body } = req.body;
        const t = await post(account, { ...body, type, direction, txnDate: today(), userId: req.user.id }, transaction);
        await postSavings(account, { kind: path, amount: req.body.amount, date: today(), userId: req.user.id, reference: req.body.reference }, transaction);
        await audit(req, `account.${path}`, 'Account', account.id, { amount: req.body.amount }, transaction);
        return t;
      });
      created(res, txn);
    }),
  );
}

export default router;
