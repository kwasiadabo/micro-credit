import { Router } from 'express';
import { Op, fn, col } from 'sequelize';
import { z } from 'zod';
import { UPFRONT_PAYMENT_METHODS, FREQUENCIES, GROUP_PAYMENT_METHODS, GROUP_ROLES, MEETING_DAYS, MEETING_FREQUENCIES, DISBURSEMENT_METHODS, sum } from '@mc/shared';
import { assertInScope, requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { idParam, isoDate, optionalString, positiveMoney, moneyInput } from '../../lib/schemas.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { today } from '../../lib/time.js';
import { Branch, CreditProduct, Customer, Group, GroupLoan, GroupMember, GroupRepayment, Loan, Repayment, User } from '../../models/index.js';
import { photoIdAttr } from '../customers/customers.routes.js';
import { RECEIPT_PAGE, sendPdf } from '../reports/export.js';
import { groupReceiptPdf } from '../reports/documents.js';
import { getSettings } from '../calendar/calendar.service.js';
import { pdfLogo } from '../branding/branding.service.js';
import { requirementFor } from '../loans/upfront.service.js';
import {
  addMember, applyGroupLoan, createGroup, decideGroupLoan, disburseGroupLoan, payGroupUpfront, memberDues, postGroupRepayment, removeMember, reverseGroupRepayment, suggestSplit, updateGroup, updateMember,
} from './groups.service.js';

const OPEN = ['PENDING', 'APPROVED', 'ACTIVE'];
const id = z.coerce.number().int().positive();
const people = [
  { model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] },
  { model: User, as: 'officer', attributes: ['id', 'name'] },
];
const custAttrs = ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'status', 'kycStatus'];

// ===================================================================================================
// /groups
// ===================================================================================================
export const groupsRouter = Router();

const groupBody = z.object({
  name: z.string().trim().min(2).max(120),
  branchId: id.optional().nullable(),
  officerId: id.optional().nullable(),
  meetingDay: z.enum(MEETING_DAYS).optional().nullable(),
  meetingFrequency: z.enum(MEETING_FREQUENCIES).optional().nullable(),
  meetingPlace: optionalString(200),
  formedDate: isoDate.optional().nullable(),
  notes: optionalString(500),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

groupsRouter.get(
  '/',
  validate({ query: z.object({ ...pageQuery, branchId: id.optional(), officerId: id.optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional(), customerId: id.optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = { ...scopeWhere(req.user) };
    if (q.branchId && !where.branchId) where.branchId = q.branchId;
    if (q.officerId && !where.officerId) where.officerId = q.officerId;
    if (q.status) where.status = q.status;
    if (q.q) where[Op.or] = [{ name: { [Op.like]: `%${q.q}%` } }, { groupNo: { [Op.like]: `%${q.q}%` } }];
    if (q.customerId) where.id = { [Op.in]: (await GroupMember.findAll({ where: { customerId: q.customerId, active: true }, attributes: ['groupId'], raw: true })).map((m) => m.groupId) };
    const { rows, count } = await Group.findAndCountAll({ where, include: people, order: [['name', 'ASC']], ...pageOpts(q), distinct: true });
    const ids = rows.map((g) => g.id);
    const counts = ids.length ? await GroupMember.findAll({ where: { groupId: ids, active: true }, attributes: ['groupId', [fn('COUNT', col('id')), 'n']], group: ['groupId'], raw: true }) : [];
    const loans = ids.length ? await GroupLoan.findAll({ where: { groupId: ids, status: OPEN }, attributes: ['id', 'groupId', 'groupLoanNo', 'status', 'principal'] }) : [];
    ok(
      res,
      rows.map((g) => ({
        ...g.get({ plain: true }),
        memberCount: Number(counts.find((c) => c.groupId === g.id)?.n ?? 0),
        currentLoan: loans.find((l) => l.groupId === g.id) ?? null,
      })),
      pageMeta(q, count),
    );
  }),
);

groupsRouter.post('/', requirePermission('groups.manage'), validate({ body: groupBody }), asyncHandler(async (req, res) => created(res, await loadGroup(req, (await createGroup(req, req.body)).id))));

async function loadGroup(req, groupId) {
  const group = await Group.findByPk(groupId, { include: people });
  if (!group) throw notFound('Group');
  assertInScope(req.user, group);
  const members = await GroupMember.findAll({
    where: { groupId: group.id },
    include: [{ model: Customer, as: 'customer', attributes: [...custAttrs, photoIdAttr('customer')] }],
    order: [['active', 'DESC'], ['joinedDate', 'ASC'], ['id', 'ASC']],
  });
  const loans = await GroupLoan.findAll({ where: { groupId: group.id }, include: [{ model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] }], order: [['id', 'DESC']] });
  // Balances of each group loan, and each member's own position on the current one.
  const memberLoanRows = loans.length ? await Loan.findAll({ where: { groupLoanId: loans.map((l) => l.id) }, attributes: ['id', 'groupLoanId', 'customerId', 'loanNo', 'status', 'principal', 'totalOutstanding', 'arrearsAmount', 'daysPastDue', 'firstRepaymentDate', 'maturityDate', 'lastRepaymentDate'] }) : [];
  const current = loans.find((l) => OPEN.includes(l.status));
  const roleOrder = { LEADER: 0, SECRETARY: 1, TREASURER: 2, MEMBER: 3 };
  const plain = members.map((m) => m.get({ plain: true }));
  return {
    ...group.get({ plain: true }),
    members: plain.filter((m) => m.active).sort((a, b) => roleOrder[a.role] - roleOrder[b.role]).map((m) => ({ ...m, currentLoan: current ? memberLoanRows.find((l) => l.groupLoanId === current.id && l.customerId === m.customerId) ?? null : null })),
    formerMembers: plain.filter((m) => !m.active),
    loans: loans.map((l) => {
      const mine = memberLoanRows.filter((r) => r.groupLoanId === l.id);
      const sorted = (k) => mine.map((r) => r[k]).filter(Boolean).sort();
      return {
        ...l.get({ plain: true }), outstanding: sum(mine.map((r) => r.totalOutstanding)), arrears: sum(mine.map((r) => r.arrearsAmount)), membersInArrears: mine.filter((r) => r.arrearsAmount > 0).length,
        firstRepaymentDate: sorted('firstRepaymentDate')[0] ?? null, maturityDate: sorted('maturityDate').at(-1) ?? null, lastRepaymentDate: sorted('lastRepaymentDate').at(-1) ?? null,
      };
    }),
    currentLoanId: current?.id ?? null,
  };
}

groupsRouter.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadGroup(req, req.params.id))));
groupsRouter.put('/:id', requirePermission('groups.manage'), validate({ params: idParam, body: groupBody.partial() }), asyncHandler(async (req, res) => {
  await updateGroup(req, req.params.id, req.body);
  ok(res, await loadGroup(req, req.params.id));
}));

const memberParams = z.object({ id, memberId: id });
groupsRouter.post('/:id/members', requirePermission('groups.manage'), validate({ params: idParam, body: z.object({ customerId: id, role: z.enum(GROUP_ROLES).default('MEMBER') }) }), asyncHandler(async (req, res) => {
  await addMember(req, req.params.id, req.body);
  created(res, await loadGroup(req, req.params.id));
}));
groupsRouter.put('/:id/members/:memberId', requirePermission('groups.manage'), validate({ params: memberParams, body: z.object({ role: z.enum(GROUP_ROLES) }) }), asyncHandler(async (req, res) => {
  await updateMember(req, req.params.id, req.params.memberId, req.body);
  ok(res, await loadGroup(req, req.params.id));
}));
groupsRouter.delete('/:id/members/:memberId', requirePermission('groups.manage'), validate({ params: memberParams }), asyncHandler(async (req, res) => {
  await removeMember(req, req.params.id, req.params.memberId);
  ok(res, await loadGroup(req, req.params.id));
}));

groupsRouter.post(
  '/:id/loans',
  requirePermission('loans.apply'),
  validate({
    params: idParam,
    body: z.object({
      productId: id,
      frequency: z.enum(FREQUENCIES),
      instalments: z.coerce.number().int().min(1).max(1000),
      firstRepaymentDate: isoDate.optional().nullable(),
      purpose: optionalString(255),
      members: z.array(z.object({ customerId: id, principal: positiveMoney, purpose: optionalString(255) })).min(1).max(100),
    }),
  }),
  asyncHandler(async (req, res) => created(res, await loadGroupLoan(req, (await applyGroupLoan(req, req.params.id, req.body)).id))),
);

// ===================================================================================================
// /group-loans
// ===================================================================================================
export const groupLoansRouter = Router();

groupLoansRouter.get(
  '/',
  validate({ query: z.object({ ...pageQuery, status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'ACTIVE', 'CLOSED', 'WRITTEN_OFF']).optional(), groupId: id.optional(), branchId: id.optional() }) }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = { ...scopeWhere(req.user) };
    if (q.status) where.status = q.status;
    if (q.groupId) where.groupId = q.groupId;
    if (q.branchId && !where.branchId) where.branchId = q.branchId;
    if (q.q) where[Op.or] = [{ groupLoanNo: { [Op.like]: `%${q.q}%` } }, { '$group.name$': { [Op.like]: `%${q.q}%` } }];
    const { rows, count } = await GroupLoan.findAndCountAll({
      where,
      include: [{ model: Group, as: 'group', attributes: ['id', 'groupNo', 'name'] }, { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] }, ...people, { model: User, as: 'creator', attributes: ['id', 'name'] }],
      order: [['id', 'DESC']],
      ...pageOpts(q),
      subQuery: false,
    });
    ok(res, rows, pageMeta(q, count));
  }),
);

async function loadGroupLoan(req, glId) {
  const gl = await GroupLoan.findByPk(glId, {
    include: [
      { model: Group, as: 'group', attributes: ['id', 'groupNo', 'name', 'meetingDay', 'meetingFrequency', 'meetingPlace'] },
      { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name', 'ratePct', 'rateBasis', 'interestMethod'] },
      ...people,
      { model: User, as: 'creator', attributes: ['id', 'name'] },
    ],
  });
  if (!gl) throw notFound('Group loan');
  assertInScope(req.user, gl);
  const loans = await Loan.findAll({
    where: { groupLoanId: gl.id },
    include: [{ model: Customer, as: 'customer', attributes: [...custAttrs, photoIdAttr('customer')] }],
    order: [['id', 'ASC']],
  });
  const roles = new Map((await GroupMember.findAll({ where: { groupId: gl.groupId, customerId: loans.map((l) => l.customerId) }, order: [['active', 'ASC']] })).map((m) => [m.customerId, m.role]));
  const dues = new Map((await memberDues(gl.id, today())).map((d) => [d.loanId, d]));
  const repayments = await GroupRepayment.findAll({
    where: { groupLoanId: gl.id },
    include: [{ model: User, as: 'receiver', attributes: ['id', 'name'] }, { model: Repayment, as: 'memberRepayments', attributes: ['id', 'receiptNo', 'loanId', 'amount', 'reversed'] }],
    order: [['paymentDate', 'DESC'], ['id', 'DESC']],
  });
  const settings = await getSettings();
  const members = loans.map((l) => ({
    loanId: l.id,
    upfront: { ...requirementFor(l, settings), paid: !!l.upfrontPaidDate, receiptNo: l.upfrontReceiptNo, collateralHeld: l.collateralHeld },
    loanNo: l.loanNo,
    status: l.status,
    customer: l.customer,
    role: roles.get(l.customerId) ?? 'MEMBER',
    principal: l.principal,
    netDisbursement: l.netDisbursement,
    totalRepayable: l.totalRepayable,
    instalmentAmount: l.instalments ? Math.round(l.totalRepayable / l.instalments) : null,
    totalPaid: l.totalPaid,
    outstanding: l.totalOutstanding,
    arrears: l.arrearsAmount,
    daysPastDue: l.daysPastDue,
    nextDueDate: l.nextDueDate,
    dueNow: dues.get(l.id)?.due ?? 0,
    disbursementMethod: l.disbursementMethod,
    disbursementReference: l.disbursementReference,
  }));
  const total = (k) => sum(members.map((m) => Number(m[k] ?? 0)));
  const any = loans[0];
  return {
    ...gl.get({ plain: true }),
    firstRepaymentDate: any?.firstRepaymentDate ?? null,
    maturityDate: any?.maturityDate ?? null,
    lastRepaymentDate: loans.map((l) => l.lastRepaymentDate).filter(Boolean).sort().at(-1) ?? null,
    ratePct: any?.ratePct,
    rateBasis: any?.rateBasis,
    interestMethod: any?.interestMethod,
    members,
    upfront: {
      fee: sum(members.map((m) => m.upfront.fee)),
      collateral: sum(members.map((m) => m.upfront.collateral)),
      unpaid: members.filter((m) => m.status === 'PENDING' && !m.upfront.paid && m.upfront.total > 0).length,
      unpaidTotal: sum(members.filter((m) => m.status === 'PENDING' && !m.upfront.paid).map((m) => m.upfront.total)),
    },
    totals: { principal: total('principal'), netDisbursement: total('netDisbursement'), totalRepayable: total('totalRepayable'), totalPaid: total('totalPaid'), outstanding: total('outstanding'), arrears: total('arrears'), dueNow: total('dueNow'), membersInArrears: members.filter((m) => m.arrears > 0).length },
    repayments,
  };
}

const glParam = idParam;
const repParam = z.object({ repaymentId: id });

groupLoansRouter.get(
  '/repayments/:repaymentId/receipt',
  validate({ params: repParam }),
  asyncHandler(async (req, res) => {
    const gr = await GroupRepayment.findByPk(req.params.repaymentId, {
      include: [
        { model: GroupLoan, as: 'groupLoan', include: [{ model: Group, as: 'group' }, { model: CreditProduct, as: 'product', attributes: ['name'] }] },
        { model: User, as: 'receiver', attributes: ['name'] },
        { model: Repayment, as: 'memberRepayments', include: [{ model: Loan, as: 'loan', attributes: ['id', 'loanNo', 'totalOutstanding'], include: [{ model: Customer, as: 'customer', attributes: ['firstName', 'otherNames', 'lastName'] }] }] },
      ],
      order: [[{ model: Repayment, as: 'memberRepayments' }, 'id', 'ASC']],
    });
    if (!gr) throw notFound('Group repayment');
    assertInScope(req.user, gr.groupLoan);
    const s = await getSettings();
    const logo = await pdfLogo('full');
    sendPdf(res, `group-receipt-${gr.receiptNo}.pdf`, (doc) => groupReceiptPdf(doc, gr, { companyName: s.companyName, address: s.address, phone: s.phone, logo }), { size: RECEIPT_PAGE, landscape: true });
  }),
);

groupLoansRouter.post(
  '/repayments/:repaymentId/reverse',
  requirePermission('repayments.reverse'),
  validate({ params: repParam, body: z.object({ reason: z.string().trim().min(5).max(500) }) }),
  asyncHandler(async (req, res) => {
    const gr = await reverseGroupRepayment(req, req.params.repaymentId, req.body);
    ok(res, await loadGroupLoan(req, gr.groupLoanId));
  }),
);

groupLoansRouter.get('/:id', validate({ params: glParam }), asyncHandler(async (req, res) => ok(res, await loadGroupLoan(req, req.params.id))));

groupLoansRouter.post('/:id/approve', requirePermission('loans.approve'), validate({ params: glParam, body: z.object({ notes: optionalString(500) }) }), asyncHandler(async (req, res) => {
  await decideGroupLoan(req, req.params.id, { approve: true, notes: req.body.notes });
  ok(res, await loadGroupLoan(req, req.params.id));
}));
groupLoansRouter.post('/:id/reject', requirePermission('loans.approve'), validate({ params: glParam, body: z.object({ notes: z.string().trim().min(3).max(500) }) }), asyncHandler(async (req, res) => {
  await decideGroupLoan(req, req.params.id, { approve: false, notes: req.body.notes });
  ok(res, await loadGroupLoan(req, req.params.id));
}));

groupLoansRouter.post(
  '/:id/upfront-payments',
  requirePermission('repayments.post'),
  validate({ params: glParam, body: z.object({ method: z.enum(UPFRONT_PAYMENT_METHODS), paymentDate: isoDate.optional(), reference: optionalString(100) }) }),
  asyncHandler(async (req, res) => {
    const receipts = await payGroupUpfront(req, req.params.id, req.body);
    created(res, { receipts, groupLoan: await loadGroupLoan(req, req.params.id) });
  }),
);

groupLoansRouter.post(
  '/:id/disburse',
  requirePermission('loans.disburse'),
  validate({
    params: glParam,
    body: z.object({
      disbursementDate: isoDate.optional(),
      firstRepaymentDate: isoDate.optional().nullable(),
      method: z.enum(DISBURSEMENT_METHODS),
      reference: optionalString(100),
      bankAccountId: id.optional().nullable(),
      chequeDate: isoDate.optional().nullable(),
      cheques: z.array(z.object({ loanId: id, number: z.string().trim().min(1).max(30), date: isoDate.optional().nullable(), payeeName: optionalString(150) })).max(100).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    await disburseGroupLoan(req, req.params.id, req.body);
    ok(res, await loadGroupLoan(req, req.params.id));
  }),
);

groupLoansRouter.get(
  '/:id/repayment-split',
  validate({ params: glParam, query: z.object({ amount: moneyInput.optional(), paymentDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await suggestSplit(req, req.params.id, req.validatedQuery))),
);

groupLoansRouter.post(
  '/:id/repayments',
  requirePermission('repayments.post'),
  validate({
    params: glParam,
    body: z.object({
      amount: positiveMoney,
      paymentDate: isoDate.optional(),
      method: z.enum(GROUP_PAYMENT_METHODS),
      reference: optionalString(100),
      notes: optionalString(500),
      split: z.array(z.object({ loanId: id, amount: moneyInput })).max(100).optional(),
      confirmDuplicate: z.boolean().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const gr = await postGroupRepayment(req, req.params.id, req.body);
    created(res, { receipt: gr, groupLoan: await loadGroupLoan(req, req.params.id) });
  }),
);
