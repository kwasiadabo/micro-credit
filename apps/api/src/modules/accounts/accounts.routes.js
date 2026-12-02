import { Router } from 'express';
import { z } from 'zod';
import { assertInScope, requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { idParam, isoDate, optionalString, positiveMoney } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { sequelize, Account, AccountTransaction, Customer, User } from '../../models/index.js';
import { openAccount } from './accounts.service.js';
import { collateralHeld, post } from './ledger.service.js';
import { heldFor } from '../loans/upfront.service.js';
import { postSavings } from '../accounting/postings.js';

const router = Router();
const custInclude = { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'branchId', 'officerId'] };

async function loadAccount(req, id) {
  const account = await Account.findByPk(id, { include: [custInclude] });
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
  validate({ query: z.object({ ...pageQuery, type: z.enum(['LOAN', 'SAVINGS']).optional(), customerId: z.coerce.number().int().optional() }) }),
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
  validate({ body: z.object({ customerId: z.coerce.number().int().positive(), type: z.literal('SAVINGS') }) }),
  asyncHandler(async (req, res) => {
    const customer = await Customer.findByPk(req.body.customerId);
    if (!customer) throw notFound('Customer');
    assertInScope(req.user, customer);
    const existing = await Account.findOne({ where: { customerId: customer.id, type: 'SAVINGS', status: 'ACTIVE' } });
    if (existing) throw badRequest('Customer already has an active savings account');
    const account = await sequelize.transaction(async (transaction) => {
      const a = await openAccount({ customer, type: 'SAVINGS', userId: req.user.id, openedDate: today() }, transaction);
      await audit(req, 'account.open', 'Account', a.id, { accountNo: a.accountNo }, transaction);
      return a;
    });
    created(res, account);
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

const txnBody = z.object({ amount: positiveMoney, reference: optionalString(100), narration: optionalString(255) });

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
        if (account.type !== 'SAVINGS') throw badRequest('Deposits and withdrawals are only allowed on savings accounts');
        if (account.status !== 'ACTIVE') throw badRequest('Account is not active');
        const t = await post(account, { ...req.body, type, direction, txnDate: today(), userId: req.user.id }, transaction);
        await postSavings(account, { kind: path, amount: req.body.amount, date: today(), userId: req.user.id, reference: req.body.reference }, transaction);
        await audit(req, `account.${path}`, 'Account', account.id, { amount: req.body.amount }, transaction);
        return t;
      });
      created(res, txn);
    }),
  );
}

export default router;
