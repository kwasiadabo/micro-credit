import { Router } from 'express';
import { reversalIsAsked, requestApproval, secondApproverNeeded, writeOffLoan } from '../requests/requests.service.js';
import { z } from 'zod';
import { ACCEPTANCE_METHODS, DISBURSEMENT_METHODS, RECOMMENDATIONS, FREQUENCIES, can, INTEREST_METHODS, LOAN_STATUSES, PAYMENT_METHODS, RATE_BASES, UPFRONT_PAYMENT_METHODS, loanPosition, BUSINESS_SECTORS } from '@mc/shared';
import { assertInScope, requireAnyPermission, requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { idParam, isoDate, moneyInput, optionalString, positiveMoney, rateInput } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { pageMeta, pageOpts, pageQuery } from '../../lib/pagination.js';
import { sequelize, Branch, CompanyBankAccount, CreditProduct, Customer, DisbursementCheque, Group, GroupLoan, Guarantor, Loan, LoanSchedule, Repayment, User, AccountTransaction } from '../../models/index.js';
import { applyForLoan, decide, disburse, previewForLoan, previewSchedule, toEngine } from './loans.service.js';
import { postRepayment } from '../repayments/repayments.service.js';
import { reissueCheque } from '../cheques/cheques.service.js';
import { photoIdAttr } from '../customers/customers.routes.js';
import { replacementBody } from '../cheques/cheques.routes.js';
import { RECEIPT_PAGE, sendPdf } from '../reports/export.js';
import { loanStatementPdf, schedulePdf, upfrontReceiptPdf } from '../reports/documents.js';
import { balancesAfterPayments } from './statement-balances.js';
import { agreementPdf, keyFactsPdf, offerLetterPdf } from '../reports/disclosure-docs.js';
import { issueDocument, issuedDocuments, issuedFile, recordAcceptance } from './acceptance.service.js';
import { loanDisclosure } from './disclosure.service.js';
import { correctLoan } from './correct.service.js';
import { addCashCollateral, collateralPayments, payUpfront, requirementFor, reusableCollateral, reverseCashCollateral, upfrontInfo } from './upfront.service.js';
import { decideWaiver, recordRecovery, requestWaiver, restructure, settleEarly, settlementQuote } from './modify.service.js';
import { Overpayment, Waiver } from '../../models/index.js';
import { findForUpdate } from '../../lib/locking.js';
import { getSettings } from '../calendar/calendar.service.js';
import { audit } from '../../lib/audit.js';
import { pdfLogo } from '../branding/branding.service.js';
import { listPriorPayments, reversePriorPayment } from '../migration/prior-payments.service.js';
import { LOAN_CUSTOMER_FIELDS, wordsWhere } from '../../lib/search.js';

const router = Router();

const custAttrs = ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'branchId', 'officerId'];
const listInclude = [
  { model: Customer, as: 'customer', attributes: custAttrs },
  { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
  { model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] },
  { model: User, as: 'officer', attributes: ['id', 'name'] },
  { model: GroupLoan, as: 'groupLoan', attributes: ['id', 'groupLoanNo'], include: [{ model: Group, as: 'group', attributes: ['id', 'name'] }] },
];

const applyBody = z.object({
  customerId: z.coerce.number().int().positive(),
  productId: z.coerce.number().int().positive(),
  principal: positiveMoney,
  instalments: z.coerce.number().int().min(1).max(1000),
  frequency: z.enum(FREQUENCIES),
  firstRepaymentDate: isoDate.optional().nullable(),
  guarantorId: z.coerce.number().int().positive().optional().nullable(),
  officerId: z.coerce.number().int().positive().optional().nullable(),
  purpose: optionalString(255),
  sector: z.enum(BUSINESS_SECTORS).optional().nullable(), // the customer's sector when left out
  topUpOfLoanId: z.coerce.number().int().positive().optional().nullable(),
  // Affordability, a month (GH₵). Saved on the customer as their latest declared figures.
  monthlyIncome: moneyInput.optional().nullable(),
  monthlyExpenses: moneyInput.optional().nullable(),
  otherDebts: moneyInput.optional().nullable(), // repayments to other lenders
  // Registration fee and collateral taken with the application (optional): as Record fee & collateral, dated today.
  upfrontPayment: z.object({ method: z.enum(UPFRONT_PAYMENT_METHODS), reference: optionalString(100), useHeld: z.boolean().default(false) }).optional().nullable(),
  // The loan officer's recommendation and why (can also be given later, while the loan is pending).
  recommendation: z.enum(RECOMMENDATIONS).optional().nullable(),
  recommendationNotes: optionalString(1000),
});

export async function loadLoanDetail(req, id) {
  const loan = await Loan.findByPk(id, {
    include: [
      { model: Customer, as: 'customer', attributes: { include: [photoIdAttr('customer')] } },
      { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
      { model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] },
      { model: User, as: 'officer', attributes: ['id', 'name'] },
      { model: User, as: 'creator', attributes: ['id', 'name'] },
      { model: User, as: 'approver', attributes: ['id', 'name'] },
      { model: User, as: 'recommender', attributes: ['id', 'name'] },
      { model: Guarantor, as: 'guarantor' },
      { model: CompanyBankAccount, as: 'disbursementBankAccount' },
      { model: GroupLoan, as: 'groupLoan', attributes: ['id', 'groupLoanNo', 'status'], include: [{ model: Group, as: 'group', attributes: ['id', 'groupNo', 'name'] }] },
      { model: User, as: 'recoveryOfficer', attributes: ['id', 'name'] },
      { model: Loan, as: 'restructuredFrom', attributes: ['id', 'loanNo'] },
      { model: Loan, as: 'topUpOf', attributes: ['id', 'loanNo', 'status'] },
      {
        model: DisbursementCheque,
        as: 'cheques',
        separate: true,
        order: [['id', 'ASC']],
        include: [
          { model: CompanyBankAccount, as: 'bankAccount' },
          { model: User, as: 'issuer', attributes: ['id', 'name'] },
          { model: User, as: 'statusUser', attributes: ['id', 'name'] },
        ],
      },
    ],
  });
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  loan.dataValues.upfront = await upfrontInfo(loan, await getSettings());
  loan.dataValues.waivers = await Waiver.findAll({ where: { loanId: loan.id }, include: [{ model: User, as: 'requester', attributes: ['id', 'name'] }, { model: User, as: 'approver', attributes: ['id', 'name'] }], order: [['id', 'DESC']] });
  loan.dataValues.restructuredInto = await Loan.findOne({ where: { restructuredFromId: loan.id }, attributes: ['id', 'loanNo'] });
  loan.dataValues.toppedUpBy = await Loan.findOne({ where: { topUpOfLoanId: loan.id }, attributes: ['id', 'loanNo', 'status'] });
  return loan;
}

router.get(
  '/',
  validate({
    query: z.object({
      ...pageQuery,
      status: z.enum(LOAN_STATUSES).optional(),
      branchId: z.coerce.number().int().optional(),
      officerId: z.coerce.number().int().optional(),
      productId: z.coerce.number().int().optional(),
      customerId: z.coerce.number().int().optional(),
      defaulted: z.enum(['true', 'false']).optional(),
      withDue: z.enum(['true', 'false']).optional(), // add what is due now (Loan repayment page)
      individual: z.enum(['true']).optional(), // leave out group members' loans (they are decided on the group loan)
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = { ...scopeWhere(req.user) };
    for (const k of ['status', 'productId', 'customerId']) if (q[k]) where[k] = q[k];
    if (q.branchId && !where.branchId) where.branchId = q.branchId;
    if (q.officerId && !where.officerId) where.officerId = q.officerId;
    if (q.defaulted) where.isDefaulted = q.defaulted === 'true';
    if (q.individual) where.groupLoanId = null;
    const include = listInclude.map((i) => ({ ...i }));
    const words = wordsWhere(q.q, LOAN_CUSTOMER_FIELDS);
    if (words) Object.assign(where, words);
    const { rows, count } = await Loan.findAndCountAll({ where, include, order: [['id', 'DESC']], ...pageOpts(q), subQuery: false });
    const settings = await getSettings();
    for (const l of rows) {
      if (l.status !== 'PENDING') continue;
      const due = requirementFor(l, settings);
      l.dataValues.upfront = { required: due.total > 0, paid: !!l.upfrontPaidDate, total: due.total };
    }
    if (q.withDue === 'true') await addAmountDue(rows.filter((l) => l.status === 'ACTIVE'));
    ok(res, rows, pageMeta(q, count));
  }),
);

/**
 * What each running loan owes now, worked out from its schedule as of today:
 *   OVERDUE   - instalments past their due date still unpaid (plus anything due today);
 *   DUE_TODAY - nothing late, but today's instalment is unpaid;
 *   UPCOMING  - nothing due yet: the next instalment's amount and date.
 * `firstDate`: instalment 1's due date (no repayment is taken on the repayment form before it).
 */
async function addAmountDue(loans) {
  if (!loans.length) return;
  const asOf = today();
  const rows = await LoanSchedule.findAll({ where: { loanId: loans.map((l) => l.id) }, order: [['loanId', 'ASC'], ['instalmentNo', 'ASC']] });
  const byLoan = new Map();
  for (const r of rows) (byLoan.get(r.loanId) ?? byLoan.set(r.loanId, []).get(r.loanId)).push(toEngine(r));
  for (const l of loans) {
    const pos = loanPosition(byLoan.get(l.id) ?? [], asOf);
    const dueToday = pos.nextDue?.dueDate === asOf ? pos.nextDue.amount : 0;
    const overdue = pos.arrears.total;
    const state = overdue > 0 ? 'OVERDUE' : dueToday > 0 ? 'DUE_TODAY' : 'UPCOMING';
    l.dataValues.due = {
      state,
      amount: state === 'UPCOMING' ? (pos.nextDue?.amount ?? 0) : overdue + dueToday,
      overdue,
      daysPastDue: pos.daysPastDue,
      date: state === 'OVERDUE' ? pos.oldestArrearsDate : (pos.nextDue?.dueDate ?? null),
      firstDate: byLoan.get(l.id)?.[0]?.dueDate ?? null,
    };
  }
}

router.get('/waivers', requirePermission('waivers.approve'), validate({ query: z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('PENDING') }) }), asyncHandler(async (req, res) => {
  const rows = await Waiver.findAll({
    where: { status: req.validatedQuery.status },
    include: [{ model: Loan, as: 'loan', where: scopeWhere(req.user), attributes: ['id', 'loanNo', 'branchId', 'officerId'], include: [{ model: Customer, as: 'customer', attributes: custAttrs }] }, { model: User, as: 'requester', attributes: ['id', 'name'] }],
    order: [['id', 'DESC']],
    limit: 200,
  });
  ok(res, rows);
}));
router.post('/waivers/:id/approve', requirePermission('waivers.approve'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await decideWaiver(req, req.params.id, { approve: true }))));
router.post('/waivers/:id/reject', requirePermission('waivers.approve'), validate({ params: idParam, body: z.object({ notes: optionalString(255) }) }), asyncHandler(async (req, res) => ok(res, await decideWaiver(req, req.params.id, { approve: false, notes: req.body.notes }))));
router.post(
  '/preview-schedule',
  validate({ body: applyBody.omit({ customerId: true, guarantorId: true, officerId: true, purpose: true, sector: true, recommendation: true, recommendationNotes: true }).extend({ disbursementDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await previewSchedule(req.body))),
);

/** Before applying: collateral the customer already has towards `amount` (free savings; held on the loan topped up). */
router.get(
  '/reusable-collateral',
  validate({ query: z.object({ customerId: z.coerce.number().int().positive(), amount: z.coerce.number().int().min(0), topUpOf: z.coerce.number().int().positive().optional() }) }),
  asyncHandler(async (req, res) => {
    const { customerId, amount, topUpOf } = req.validatedQuery;
    const customer = await Customer.findByPk(customerId, { attributes: ['id', 'branchId', 'officerId'] });
    if (!customer) throw notFound('Customer');
    assertInScope(req.user, customer);
    let topUpOfLoanId = null;
    if (topUpOf) {
      const old = await Loan.findByPk(topUpOf, { attributes: ['id', 'customerId'] });
      if (old?.customerId === customer.id) topUpOfLoanId = old.id;
    }
    ok(res, await reusableCollateral({ customerId: customer.id, topUpOfLoanId }, amount));
  }),
);

router.post('/', requirePermission('loans.apply'), validate({ body: applyBody }), asyncHandler(async (req, res) => {
  const { upfrontPayment, ...input } = req.body;
  if (upfrontPayment && !can(req.user, 'repayments.post')) throw forbidden('You can apply for the loan, but not take the registration fee and collateral');
  // One transaction: if the payment fails (e.g. not enough savings), the application isn't saved either.
  const loan = await sequelize.transaction(async (transaction) => {
    const l = await applyForLoan(req, input, { transaction });
    if (upfrontPayment) {
      const due = requirementFor(l, await getSettings(transaction));
      if (due.total > 0) await payUpfront(req, l.id, upfrontPayment, { transaction });
    }
    return l;
  });
  created(res, await loadLoanDetail(req, loan.id));
}));

router.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await loadLoanDetail(req, req.params.id))));

router.get(
  '/:id/preview-schedule',
  validate({ params: idParam, query: z.object({ disbursementDate: isoDate.optional(), firstRepaymentDate: isoDate.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await previewForLoan(req, req.params.id, req.validatedQuery))),
);

router.get(
  '/:id/schedule',
  validate({ params: idParam, query: z.object({ format: z.enum(['json', 'pdf']).default('json') }) }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    const rows = await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']] });
    if (req.validatedQuery.format === 'pdf') {
      if (loan.status === 'REJECTED') throw badRequest('This application was rejected: there is no schedule to print');
      const settings = { companyName: (await getSettings()).companyName, logo: await pdfLogo('full') };
      // Not paid out yet: a proposed schedule, as if paid out today. Either way the plan gives the upfront fees.
      const proposed = rows.length === 0;
      const asOf = today();
      const plan = await previewForLoan(req, loan.id, { disbursementDate: loan.disbursementDate ?? asOf }).catch((e) => {
        if (proposed) throw e;
        return null; // a booked loan prints from its own instalments; only the fee lines are lost
      });
      return sendPdf(res, `schedule-${loan.loanNo}.pdf`, (doc) => schedulePdf(doc, loan, proposed ? plan.rows : rows, settings, { plan, proposed, asOf }));
    }
    ok(res, rows);
  }),
);

/**
 * Loan statement (PDF) for the customer: their details, the loan's terms, every payment (and payments made in a
 * previous system, for an imported loan) with how it was split and the balance left after it, and where it stands now.
 */
router.get(
  '/:id/statement',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    if (!loan.disbursementDate) throw badRequest('This loan has not been paid out: there is no statement yet. Print the repayment schedule instead.');
    const asOf = today();
    const word = (v) => (v ? v.charAt(0) + v.slice(1).toLowerCase().replaceAll('_', ' ') : '');
    const [repayments, prior, schedule] = await Promise.all([
      Repayment.findAll({ where: { loanId: loan.id, reversed: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']] }),
      listPriorPayments(loan),
      LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']] }),
    ]);
    // What was still owed straight after each payment (reversed payments left out).
    const after = await balancesAfterPayments([loan.accountId]);
    const split = (p) => ({ principal: p.principalPaid ?? 0, interest: p.interestPaid ?? 0, other: (p.chargesPaid ?? 0) + (p.penaltyPaid ?? 0) });
    const earlier = [
      ...prior.rows.filter((p) => !p.reversed).map((p) => ({ date: p.paymentDate, receipt: p.reference ?? '', method: word(p.method), note: 'Previous system', paid: p.amount, ...split(p), balance: null, _id: 0 })),
      ...(prior.unitemised ? [{ date: prior.unitemised.paymentDate, receipt: '', method: '', note: 'Previous system', paid: prior.unitemised.amount, ...split(prior.unitemised), balance: null, _id: 0 }] : []),
    ];
    const payments = [
      ...earlier,
      ...repayments.map((r) => ({ entered: r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : r.paymentDate, date: r.paymentDate, receipt: r.receiptNo, method: word(r.method), note: r.isRecovery ? 'Recovery' : r.groupRepaymentId ? 'Group payment' : '', paid: r.amount, ...split(r), balance: after.get(r.id)?.total ?? null, _id: after.get(r.id)?.seq ?? Number.MAX_SAFE_INTEGER })),
    // Payments from the old system first, by their date; then SikaDesk's in the order they were keyed in, which is the
    // order the balance after each one follows. A backdated payment shows its own date under Paid on.
    ].sort((a, b) => (a._id === 0) !== (b._id === 0) ? (a._id === 0 ? -1 : 1) : a._id === 0 ? String(a.date).localeCompare(String(b.date)) : a._id - b._id).map(({ _id, ...p }) => p);
    const pos = loanPosition(schedule.map(toEngine), asOf);
    const position = {
      penalties: schedule.reduce((t, r) => t + Number(r.penaltyDue ?? 0), 0),
      nextDue: pos.nextDue ? { date: pos.nextDue.dueDate, amount: pos.nextDue.amount } : null,
    };
    const settings = { companyName: (await getSettings()).companyName, logo: await pdfLogo('full') };
    return sendPdf(res, `statement-${loan.loanNo}.pdf`, (doc) => loanStatementPdf(doc, loan, payments, settings, { asOf, position }), { landscape: true, title: `Loan statement ${loan.loanNo}` });
  }),
);

/**
 * Correct a running loan booked wrongly — principal, interest rate, instalments, frequency, disbursement or first
 * payment date: preview (nothing saved), then save.
 */
const correctBody = z.object({
  principal: positiveMoney.optional(),
  ratePct: z.coerce.number().min(0).max(1000).optional(),
  rateBasis: z.enum(RATE_BASES).optional(),
  interestMethod: z.enum(INTEREST_METHODS).optional(),
  charges: z.array(z.object({ code: z.string().trim().max(20), amount: moneyInput.optional().nullable(), ratePct: z.coerce.number().min(0).max(100).optional().nullable() })).max(20).optional(),
  instalments: z.coerce.number().int().min(1).max(1000).optional(),
  frequency: z.enum(FREQUENCIES).optional(),
  applicationDate: isoDate.optional(),
  disbursementDate: isoDate.optional(),
  firstRepaymentDate: isoDate.optional().nullable(),
  recalculate: z.boolean().optional(),
  migrationBasis: z.enum(['PAID', 'OWED']).optional(),
  paidBeforeImport: moneyInput.optional(), // loans brought over: what had been repaid in the old system
  // Instalments edited one by one (in order; leave one out to remove it).
  schedule: z.array(z.object({ dueDate: isoDate, principalDue: moneyInput, interestDue: moneyInput, chargesDue: moneyInput.optional() })).min(1).max(1000).optional(),
  reason: z.string().trim().min(10).max(500),
});
router.post('/:id/correct/preview', requirePermission('loans.correct'), validate({ params: idParam, body: correctBody.partial({ reason: true }) }), asyncHandler(async (req, res) => {
  ok(res, await correctLoan(req, req.params.id, { ...req.body, reason: req.body.reason ?? 'preview' }, { preview: true }));
}));
router.post('/:id/correct', requirePermission('loans.correct'), validate({ params: idParam, body: correctBody }), asyncHandler(async (req, res) => {
  ok(res, await correctLoan(req, req.params.id, req.body));
}));

/** Affordability and credit score: worked out again while the loan is pending, as stored afterwards. */
router.get('/:id/assessment', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const loan = await loadLoanDetail(req, req.params.id);
  if (loan.status === 'PENDING') {
    const { reassess } = await import('./loans.service.js');
    await reassess(loan);
  }
  ok(res, { affordability: loan.affordability, score: loan.scoreDetails, creditScore: loan.creditScore });
}));

/** APR and total cost of credit (estimated from today until the loan is paid out). */
router.get('/:id/disclosure', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const loan = await loadLoanDetail(req, req.params.id);
  const d = await loanDisclosure(loan);
  ok(res, { ...d.cost, estimated: d.estimated, disbursementDate: d.disbursementDate, collateral: d.collateral, rebatePct: d.rebatePct });
}));

const DOCUMENTS = { 'key-facts': ['key-facts', keyFactsPdf], offer: ['offer-letter', offerLetterPdf], agreement: ['loan-agreement', agreementPdf] };

/** Documents issued to the customer, kept as issued; issue one; open one exactly as issued. */
router.get('/:id/issued-documents', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await issuedDocuments(await loadLoanDetail(req, req.params.id)))));
router.post(
  '/:id/documents/:kind/issue',
  requirePermission('loans.apply'),
  validate({ params: z.object({ id: z.coerce.number().int().positive(), kind: z.enum(Object.keys(DOCUMENTS)) }) }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    if (!['PENDING', 'APPROVED'].includes(loan.status)) throw conflict('Documents are issued before the loan is paid out', 'INVALID_STATUS');
    const d = await loanDisclosure(loan);
    d.settings = { companyName: d.settings.companyName, address: d.settings.address, phone: d.settings.phone, email: d.settings.email, logo: await pdfLogo('full') };
    const [, draw] = DOCUMENTS[req.params.kind];
    created(res, await issueDocument(req, loan, req.params.kind, { draw: (doc) => draw(doc, loan, d), disclosure: d }));
  }),
);
router.get(
  '/:id/issued-documents/:docId',
  validate({ params: z.object({ id: z.coerce.number().int().positive(), docId: z.coerce.number().int().positive() }) }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    const { doc, bytes } = await issuedFile(loan, req.params.docId);
    const title = `${{ KEY_FACTS: 'Key facts', OFFER: 'Offer letter', AGREEMENT: 'Loan agreement' }[doc.docType]} ${loan.loanNo} as issued`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${doc.storedName}"`);
    res.setHeader('X-Document-Title', encodeURIComponent(title));
    res.send(bytes);
  }),
);
/** The loan officer's recommendation on a pending application. */
router.put(
  '/:id/recommendation',
  requirePermission('loans.apply'),
  validate({ params: idParam, body: z.object({ recommendation: z.enum(RECOMMENDATIONS), recommendationNotes: z.string().trim().min(10, 'Give the reasons for the recommendation (10 characters or more)').max(1000) }) }),
  asyncHandler(async (req, res) => {
    const loan = await sequelize.transaction(async (transaction) => {
      const l = await findForUpdate(Loan, { id: req.params.id }, { transaction });
      if (!l) throw notFound('Loan');
      assertInScope(req.user, l);
      if (l.status !== 'PENDING') throw conflict('A recommendation is given while the loan is pending', 'INVALID_STATUS');
      const before = { recommendation: l.recommendation, recommendationNotes: l.recommendationNotes };
      await l.update({ ...req.body, recommendedBy: req.user.id, recommendedAt: new Date() }, { transaction });
      await audit(req, 'loan.recommend', 'Loan', l.id, { ...req.body, before }, transaction);
      return l;
    });
    ok(res, await loadLoanDetail(req, loan.id));
  }),
);
router.post(
  '/:id/acceptance',
  requirePermission('loans.apply'),
  validate({ params: idParam, body: z.object({ method: z.enum(ACCEPTANCE_METHODS), acceptedDate: isoDate.optional(), witnessName: optionalString(150), signedDocumentId: z.coerce.number().int().positive().optional().nullable(), notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    await recordAcceptance(req, loan, req.body);
    ok(res, { termsAcceptedAt: loan.termsAcceptedAt, termsAcceptance: loan.termsAcceptance });
  }),
);

/** Key facts statement, offer letter and loan agreement (PDF). */
router.get(
  '/:id/documents/:kind',
  validate({ params: z.object({ id: z.coerce.number().int().positive(), kind: z.enum(Object.keys(DOCUMENTS)) }) }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    const d = await loanDisclosure(loan);
    d.settings = { companyName: d.settings.companyName, address: d.settings.address, phone: d.settings.phone, email: d.settings.email, logo: await pdfLogo('full') };
    const [file, draw] = DOCUMENTS[req.params.kind];
    sendPdf(res, `${file}-${loan.loanNo}.pdf`, (doc) => draw(doc, loan, d));
  }),
);

router.get(
  '/:id/repayments',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    const rows = await Repayment.findAll({ where: { loanId: loan.id }, include: [{ model: User, as: 'receiver', attributes: ['id', 'name'] }], order: [['paymentDate', 'DESC'], ['id', 'DESC']] });
    // The extra held with a payment (more than the balance was paid): shown with it, and reversed with it.
    const extras = await Overpayment.findAll({ where: { loanId: loan.id }, attributes: ['id', 'overpaymentNo', 'amount', 'status', 'repaymentId'] });
    const byRepayment = new Map(extras.filter((o) => o.repaymentId).map((o) => [o.repaymentId, o.get({ plain: true })]));
    for (const r of rows) if (byRepayment.has(r.id)) r.dataValues.overpayment = byRepayment.get(r.id);
    ok(res, rows);
  }),
);

// Payments made in the previous system on a loan brought over from it (shown with the repayments).
router.get('/:id/prior-payments', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const loan = await loadLoanDetail(req, req.params.id);
  ok(res, await listPriorPayments(loan));
}));

router.post(
  '/:id/prior-payments/:priorId/reverse',
  requireAnyPermission(['repayments.reverse', 'repayments.post']),
  validate({ params: z.object({ id: z.coerce.number().int().positive(), priorId: z.coerce.number().int().positive() }), body: z.object({ reason: z.string().trim().min(5).max(500) }) }),
  asyncHandler(async (req, res) => {
    if (await reversalIsAsked(req.user)) return ok(res, { requested: await requestApproval(req, { kind: 'PRIOR_PAYMENT_REVERSAL', target: req.params.priorId, loanId: req.params.id, reason: req.body.reason }) }, undefined, 202);
    await reversePriorPayment(req, req.params.id, req.params.priorId, req.body);
    ok(res, await listPriorPayments(await loadLoanDetail(req, req.params.id)));
  }),
);

router.get(
  '/:id/ledger',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    if (!loan.accountId) return ok(res, []);
    ok(res, await AccountTransaction.findAll({ where: { accountId: loan.accountId }, include: [{ model: User, as: 'poster', attributes: ['id', 'name'] }], order: [['id', 'ASC']] }));
  }),
);

router.post('/:id/approve', requirePermission('loans.approve'), validate({ params: idParam, body: z.object({ notes: optionalString(500) }) }), asyncHandler(async (req, res) => {
  await decide(req, req.params.id, { approve: true, notes: req.body.notes });
  ok(res, await loadLoanDetail(req, req.params.id));
}));

router.post('/:id/reject', requirePermission('loans.approve'), validate({ params: idParam, body: z.object({ notes: z.string().trim().min(3).max(500) }) }), asyncHandler(async (req, res) => {
  await decide(req, req.params.id, { approve: false, notes: req.body.notes });
  ok(res, await loadLoanDetail(req, req.params.id));
}));

router.post(
  '/:id/disburse',
  requirePermission('loans.disburse'),
  validate({
    params: idParam,
    body: z.object({
      disbursementDate: isoDate.optional(),
      firstRepaymentDate: isoDate.optional().nullable(),
      method: z.enum(DISBURSEMENT_METHODS),
      reference: optionalString(100),
      bankAccountId: z.coerce.number().int().positive().optional().nullable(),
      cheque: z
        .object({
          number: z.string().trim().min(1, 'Cheque number is required').max(30),
          date: isoDate.optional(),
          payeeName: optionalString(150),
        })
        .optional()
        .nullable(),
      // Paid out with several cheques: each its own number, date, amount and (optionally) bank account.
      cheques: z
        .array(
          z.object({
            number: z.string().trim().min(1, 'Cheque number is required').max(30),
            date: isoDate.optional(),
            amount: positiveMoney.optional(),
            bankAccountId: z.coerce.number().int().positive().optional().nullable(),
            payeeName: optionalString(150),
          }),
        )
        .min(1)
        .max(20)
        .optional()
        .nullable(),
    }),
  }),
  asyncHandler(async (req, res) => {
    await disburse(req, req.params.id, req.body);
    ok(res, await loadLoanDetail(req, req.params.id));
  }),
);

router.post(
  '/:id/repayments',
  requirePermission('repayments.post'),
  validate({
    params: idParam,
    body: z.object({ amount: positiveMoney, paymentDate: isoDate.optional(), method: z.enum(PAYMENT_METHODS), reference: optionalString(100), notes: optionalString(500), confirmDuplicate: z.boolean().optional(), holdExcess: z.boolean().optional() }),
  }),
  asyncHandler(async (req, res) => created(res, await postRepayment(req, req.params.id, req.body, { byHand: true }))),
);

router.post(
  '/:id/cheques',
  requirePermission('loans.disburse'),
  validate({ params: idParam, body: replacementBody }),
  asyncHandler(async (req, res) => {
    await reissueCheque(req, req.params.id, req.body);
    ok(res, await loadLoanDetail(req, req.params.id));
  }),
);

// Registration fee + collateral, paid before approval (any product). Returns the loan; the receipt is a PDF.
router.post(
  '/:id/upfront-payment',
  requirePermission('repayments.post'),
  validate({ params: idParam, body: z.object({ method: z.enum(UPFRONT_PAYMENT_METHODS), paymentDate: isoDate.optional(), reference: optionalString(100), useHeld: z.boolean().default(false) }) }),
  asyncHandler(async (req, res) => {
    await payUpfront(req, req.params.id, req.body);
    created(res, await loadLoanDetail(req, req.params.id));
  }),
);

router.get(
  '/:id/upfront-receipt',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    if (!loan.upfrontReceiptNo) throw notFound('Receipt');
    const receiver = loan.upfrontReceivedBy ? await User.findByPk(loan.upfrontReceivedBy, { attributes: ['id', 'name'] }) : null;
    const s = await getSettings();
    const settings = { companyName: s.companyName, address: s.address, phone: s.phone, logo: await pdfLogo('full') };
    sendPdf(res, `receipt-${loan.upfrontReceiptNo}.pdf`, (doc) => upfrontReceiptPdf(doc, loan, receiver, settings), { size: RECEIPT_PAGE });
  }),
);

/** Cash collateral on an approved or running loan (paid out, or brought over, without it). */
router.post(
  '/:id/collateral',
  requirePermission('repayments.post'),
  validate({ params: idParam, body: z.object({ amount: positiveMoney, method: z.enum(UPFRONT_PAYMENT_METHODS), paymentDate: isoDate.optional(), reference: optionalString(100) }) }),
  asyncHandler(async (req, res) => {
    const { receiptNo } = await addCashCollateral(req, req.params.id, req.body);
    created(res, { ...(await loadLoanDetail(req, req.params.id)).get({ plain: true }), collateralReceiptNo: receiptNo });
  }),
);

/** Cash collateral payments added to this loan after the application stage, with any reversals. */
router.get(
  '/:id/collateral-payments',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    ok(res, (await collateralPayments(loan.id)).map(({ recordedById, ...p }) => p));
  }),
);

/** Reverse a cash collateral payment recorded in error (managers and administrators, with a reason). */
router.post(
  '/:id/collateral-payments/:receiptNo/reverse',
  requireAnyPermission(['repayments.reverse', 'repayments.post']),
  validate({ params: z.object({ id: idParam.shape.id, receiptNo: z.string().trim().min(1).max(30) }), body: z.object({ reason: z.string().trim().min(5).max(500) }) }),
  asyncHandler(async (req, res) => {
    if (await reversalIsAsked(req.user)) return ok(res, { requested: await requestApproval(req, { kind: 'COLLATERAL_REVERSAL', target: req.params.receiptNo, loanId: req.params.id, reason: req.body.reason }) }, undefined, 202);
    await reverseCashCollateral(req, req.params.id, req.params.receiptNo, req.body);
    ok(res, await loadLoanDetail(req, req.params.id));
  }),
);

/** Use some or all of the held collateral to pay the loan (customer behind or defaulting). */
router.post(
  '/:id/apply-collateral',
  requirePermission('loans.writeoff'),
  validate({ params: idParam, body: z.object({ amount: positiveMoney, notes: optionalString(500) }) }),
  asyncHandler(async (req, res) => {
    const loan = await loadLoanDetail(req, req.params.id);
    if (loan.status !== 'ACTIVE') throw conflict('Collateral can only be applied to an active loan', 'INVALID_STATUS');
    if (req.body.amount > loan.collateralHeld) throw badRequest(`Only ${(loan.collateralHeld / 100).toFixed(2)} of collateral is held for this loan`);
    const r = await postRepayment(req, loan.id, { amount: req.body.amount, method: 'COLLATERAL', notes: req.body.notes ?? 'Cash collateral applied to the loan' });
    created(res, r);
  }),
);

// --- Waivers, early settlement, restructure, recoveries -------------------------------------------------
router.post(
  '/:id/waivers',
  requirePermission('loans.modify'),
  validate({ params: idParam, body: z.object({ kind: z.enum(['PENALTY', 'INTEREST', 'CHARGES']), amount: positiveMoney, reason: z.string().trim().min(5).max(500) }) }),
  asyncHandler(async (req, res) => created(res, await requestWaiver(req, req.params.id, req.body))),
);
router.get('/:id/settlement-quote', validate({ params: idParam, query: z.object({ date: isoDate.optional() }) }), asyncHandler(async (req, res) => {
  const loan = await loadLoanDetail(req, req.params.id);
  if (loan.status !== 'ACTIVE') throw conflict('Only an active loan can be settled', 'INVALID_STATUS');
  ok(res, await settlementQuote(loan, req.validatedQuery.date ?? today()));
}));
router.post(
  '/:id/settle',
  requirePermission('repayments.post'),
  validate({ params: idParam, body: z.object({ method: z.enum(PAYMENT_METHODS), date: isoDate.optional(), reference: optionalString(100) }) }),
  asyncHandler(async (req, res) => created(res, await settleEarly(req, req.params.id, req.body, { postRepayment }))),
);
router.post(
  '/:id/restructure',
  requirePermission('waivers.approve'),
  validate({ params: idParam, body: z.object({ instalments: z.coerce.number().int().min(1).max(1000), frequency: z.enum(FREQUENCIES), firstRepaymentDate: isoDate.optional().nullable(), ratePct: rateInput.optional().nullable(), reason: z.string().trim().min(5).max(500) }) }),
  asyncHandler(async (req, res) => {
    if (await secondApproverNeeded()) {
      const { reason, ...terms } = req.body;
      return ok(res, { requested: await requestApproval(req, { kind: 'RESTRUCTURE', target: req.params.id, reason, payload: terms }) }, undefined, 202);
    }
    const loan = await restructure(req, req.params.id, req.body);
    created(res, await loadLoanDetail(req, loan.id));
  }),
);
router.post(
  '/:id/recoveries',
  requirePermission('repayments.post'),
  validate({ params: idParam, body: z.object({ amount: positiveMoney, method: z.enum(PAYMENT_METHODS.filter((m) => m !== 'SAVINGS')), date: isoDate.optional(), reference: optionalString(100) }) }),
  asyncHandler(async (req, res) => created(res, await recordRecovery(req, req.params.id, req.body))),
);

// Any collateral still held is applied to the balance first; only the rest is written off.
router.post('/:id/write-off', requirePermission('loans.writeoff'), validate({ params: idParam, body: z.object({ reason: z.string().trim().min(5).max(500) }) }), asyncHandler(async (req, res) => {
  await loadLoanDetail(req, req.params.id);
  if (await secondApproverNeeded()) return ok(res, { requested: await requestApproval(req, { kind: 'WRITE_OFF', target: req.params.id, reason: req.body.reason }) }, undefined, 202);
  await writeOffLoan(req, req.params.id, req.body);
  ok(res, await loadLoanDetail(req, req.params.id));
}));

export default router;
