import { BANK_DISBURSEMENT_METHODS, buildSchedule, instalmentStatus, isDefaulter, loanPosition, toIso, portfolioOnly, companyWide } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { withTx } from '../../lib/tx.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertBackdateAllowed, assertInScope } from '../../middleware/auth.js';
import {
  Account, CreditProduct, Customer, Guarantor, Loan, LoanSchedule, ProductCharge, User,
} from '../../models/index.js';
import { getSettings, loadCalendar } from '../calendar/calendar.service.js';
import { openAccount } from '../accounts/accounts.service.js';
import { post } from '../accounts/ledger.service.js';
import { issueCheque, resolveBankAccount } from '../cheques/cheques.service.js';
import { syncGroupLoanStatus } from '../groups/group-status.js';
import { assertUpfrontPaid, releaseCollateral, relockCollateral } from './upfront.service.js';
import { postDisbursement, postWriteOff } from '../accounting/postings.js';
import { assertNotApprover, recordApproval } from '../ops/settings.js';
import { applyDueVersions } from '../products/versions.service.js';
import { dmy, ghs, loanValues, queueSms } from '../sms/sms.service.js';
import { assertApprovable, assertWithinExposure, assess } from '../risk/risk.service.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { assertKycVerified, assertNotUnderReview } from '../compliance/screening.service.js';
import { assertRelatedPartyHandler } from '../compliance/related.service.js';
import { assertTermsAccepted } from './acceptance.service.js';

/** Terms frozen onto the loan at application so later product edits never change an existing loan. */
export function snapshotProduct(product) {
  return {
    productCode: product.code,
    productName: product.name,
    charges: (product.charges ?? [])
      .filter((c) => c.active)
      .map((c) => ({ code: c.code, name: c.name, calcType: c.calcType, amount: c.amount, ratePct: c.ratePct == null ? null : String(c.ratePct), timing: c.timing })),
    penalty: {
      mode: product.penaltyMode,
      amount: product.penaltyAmount,
      ratePct: product.penaltyRatePct == null ? null : String(product.penaltyRatePct),
      graceDays: product.penaltyGraceDays,
      capPct: product.penaltyCapPct == null ? null : String(product.penaltyCapPct),
    },
    allocationOrder: product.allocationOrder.split(','),
    defaultDpdThreshold: product.defaultDpdThreshold,
    collateralPct: String(product.collateralPct ?? 0), // cash collateral, required when the company enforces it
  };
}

export async function loadProduct(id, transaction) {
  await applyDueVersions({ productId: id, transaction }); // a change scheduled for today or earlier
  const product = await CreditProduct.findByPk(id, {
    include: [{ model: ProductCharge, as: 'charges', required: false, where: { active: true } }],
    transaction,
  });
  if (!product) throw notFound('Credit product');
  return product;
}

export function checkAgainstProduct(product, { principal, instalments, frequency }) {
  if (!product.active) throw badRequest('This credit product is not active');
  if (principal < product.minPrincipal || principal > product.maxPrincipal) {
    throw badRequest(`Principal must be between ${(product.minPrincipal / 100).toFixed(2)} and ${(product.maxPrincipal / 100).toFixed(2)}`);
  }
  if (instalments < product.minInstalments || instalments > product.maxInstalments) {
    throw badRequest(`Number of instalments must be between ${product.minInstalments} and ${product.maxInstalments}`);
  }
  if (!product.frequencies.split(',').includes(frequency)) throw badRequest(`${frequency} repayment is not allowed on this product`);
}

/** Engine terms from a loan (or a draft) plus its snapshot. */
export function engineTerms(loan, { disbursementDate, firstRepaymentDate }, calendar) {
  return {
    principal: loan.principal,
    ratePct: String(loan.ratePct),
    rateBasis: loan.rateBasis,
    interestMethod: loan.interestMethod,
    frequency: loan.frequency,
    instalments: loan.instalments,
    graceDays: loan.graceDays,
    graceUnit: loan.graceUnit ?? 'DAYS',
    daysInYear: calendar.daysInYear,
    charges: loan.terms.charges,
    disbursementDate,
    firstRepaymentDate: firstRepaymentDate || undefined,
  };
}

export async function previewSchedule(input) {
  const product = await loadProduct(input.productId);
  checkAgainstProduct(product, input);
  const calendar = await loadCalendar();
  const draft = {
    principal: input.principal,
    ratePct: product.ratePct,
    rateBasis: product.rateBasis,
    interestMethod: product.interestMethod,
    frequency: input.frequency,
    instalments: input.instalments,
    graceDays: product.graceDays,
    graceUnit: product.graceUnit,
    terms: snapshotProduct(product),
  };
  const schedule = buildSchedule(
    engineTerms(draft, { disbursementDate: input.disbursementDate ?? today(), firstRepaymentDate: input.firstRepaymentDate }, calendar),
    calendar,
  );
  const { draftDisclosure } = await import('./disclosure.service.js');
  return { ...schedule, interestMethod: product.interestMethod, disclosure: await draftDisclosure(schedule, { principal: input.principal, frequency: input.frequency, disbursementDate: input.disbursementDate, collateralPct: String(product.collateralPct ?? 0) }) };
}

/** Work the assessment out again for a pending loan (new bureau check, verified ID, savings ...). */
export async function reassess(loan, transaction) {
  const customer = await Customer.findByPk(loan.customerId, { transaction });
  const calendar = await loadCalendar(transaction);
  const preview = buildSchedule(engineTerms(loan, { disbursementDate: today(), firstRepaymentDate: loan.requestedFirstRepaymentDate }, calendar), calendar);
  const prev = loan.affordability ?? {};
  const a = await assess({ customer, principal: loan.principal, frequency: loan.frequency, firstInstalment: preview.rows[0].totalDue, input: { otherDebts: prev.declaredOtherDebts ?? undefined }, loanId: loan.id, topUpOfLoanId: loan.topUpOfLoanId }, transaction);
  await loan.update({ affordability: a.affordability, creditScore: a.score.score, scoreDetails: { ...a.score, creditCheck: a.creditCheck, at: today() } }, { transaction });
  return a;
}

/** `groupLoanId` (set by the group-loan flow) links a member's loan to its group application. */
export async function applyForLoan(req, input, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const customer = await Customer.findByPk(input.customerId, { transaction });
    if (!customer) throw notFound('Customer');
    assertInScope(req.user, customer);
    if (customer.status !== 'ACTIVE') throw badRequest('Customer is not active');
    assertNotUnderReview(customer); // sanctions / PEP possible match waiting for compliance
    if (!customer.officerId) {
      const name = [customer.firstName, customer.lastName].filter(Boolean).join(' ');
      throw conflict(`${name} (${customer.customerNo}) is not assigned to a loan officer. Choose their loan officer (Edit customer, or Customers → Assign officer) before booking a loan.`, 'NO_OFFICER');
    }
    const product = await loadProduct(input.productId, transaction);
    checkAgainstProduct(product, input);
    if (input.guarantorId) {
      const g = await Guarantor.findOne({ where: { id: input.guarantorId, customerId: customer.id }, transaction });
      if (!g) throw badRequest('Guarantor does not belong to this customer');
    } else if (product.requireGuarantor && !input.groupLoanId) {
      // Group members guarantee each other (joint liability), so no individual guarantor is needed.
      throw badRequest('This product requires a guarantor');
    }

    // Top-up: the new loan will settle this customer's active loan when it is disbursed.
    if (input.topUpOfLoanId) {
      const old = await Loan.findByPk(input.topUpOfLoanId, { transaction });
      if (!old || old.customerId !== customer.id || old.status !== 'ACTIVE') throw badRequest('A top-up must replace an active loan of the same customer');
      if (old.groupLoanId) throw badRequest('Group members\' loans can\'t be topped up individually');
      if (await Loan.findOne({ where: { topUpOfLoanId: old.id, status: ['PENDING', 'APPROVED'] }, transaction })) throw conflict('There is already a top-up application for this loan', 'TOPUP_PENDING');
    }

    await assertWithinExposure({ customerId: customer.id, principal: input.principal, topUpOfLoanId: input.topUpOfLoanId }, transaction); // single-borrower limit

    // Validate the terms now so a bad application fails early (the schedule is rebuilt at disbursement).
    const calendar = await loadCalendar(transaction);
    const terms = snapshotProduct(product);
    const draft = {
      principal: input.principal,
      ratePct: product.ratePct,
      rateBasis: product.rateBasis,
      interestMethod: product.interestMethod,
      frequency: input.frequency,
      instalments: input.instalments,
      graceDays: product.graceDays,
    graceUnit: product.graceUnit,
      terms,
    };
    const preview = buildSchedule(engineTerms(draft, { disbursementDate: today(), firstRepaymentDate: input.firstRepaymentDate }, calendar), calendar);

    // Affordability and credit score. Declared income / expenses become the customer's latest figures.
    const declared = {};
    if (input.monthlyIncome != null) declared.monthlyIncome = input.monthlyIncome;
    if (input.monthlyExpenses != null) declared.monthlyExpenses = input.monthlyExpenses;
    if (Object.keys(declared).length) await customer.update(declared, { transaction });
    const assessment = await assess({ customer, principal: input.principal, frequency: input.frequency, firstInstalment: preview.rows[0].totalDue, input: { otherDebts: input.otherDebts ?? undefined }, topUpOfLoanId: input.topUpOfLoanId }, transaction);

    // Who may own the loan: officers only themselves; managers an officer of the customer's branch.
    let officerId = input.officerId ?? customer.officerId ?? (portfolioOnly(req.user) ? req.user.id : null);
    if (portfolioOnly(req.user) && input.officerId && input.officerId !== req.user.id) throw forbidden('Loan officers can only capture loans for themselves');
    if (portfolioOnly(req.user)) officerId = req.user.id;
    if (officerId && officerId !== req.user.id) {
      const officer = await User.findByPk(officerId, { transaction });
      if (!officer || !officer.active || !(await portfolioRoleCodes()).includes(officer.role)) throw badRequest('Assigned officer must be an active loan officer');
      if (!companyWide(req.user) && officer.branchId !== customer.branchId) throw forbidden('Assigned officer must work in the customer\'s branch');
    }

    const loanNo = await nextNumber('loan', { prefix: 'LN', width: 7, transaction });
    const loan = await Loan.create(
      {
        ...draft,
        loanNo,
        customerId: customer.id,
        productId: product.id,
        branchId: customer.branchId,
        officerId,
        guarantorId: input.guarantorId ?? null,
        groupLoanId: input.groupLoanId ?? null,
        topUpOfLoanId: input.topUpOfLoanId ?? null,
        purpose: input.purpose ?? null,
        sector: input.sector ?? customer.sector ?? null,
        productVersion: product.currentVersion ?? null,
        ...(input.recommendation && { recommendation: input.recommendation, recommendationNotes: input.recommendationNotes ?? null, recommendedBy: req.user.id, recommendedAt: new Date() }),
        applicationDate: today(),
        requestedFirstRepaymentDate: input.firstRepaymentDate ?? null,
        status: 'PENDING',
        totalInterest: preview.totals.interest,
        totalCharges: preview.totals.instalmentCharges,
        upfrontCharges: preview.totals.upfrontCharges,
        totalRepayable: preview.totals.repayable,
        netDisbursement: preview.netDisbursement,
        affordability: assessment.affordability,
        creditScore: assessment.score.score,
        scoreDetails: { ...assessment.score, creditCheck: assessment.creditCheck, at: today() },
        createdBy: req.user.id,
      },
      { transaction },
    );
    await audit(req, 'loan.apply', 'Loan', loan.id, { loanNo, principal: input.principal, ...(input.groupLoanId && { groupLoanId: input.groupLoanId }) }, transaction);
    return loan;
  });
}

async function lockLoan(req, id, transaction, { fromGroup = false } = {}) {
  const loan = await findForUpdate(Loan, { id }, { transaction });
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  // A member's loan is approved and disbursed together with the rest of its group.
  if (loan.groupLoanId && !fromGroup) throw conflict('This loan is part of a group loan. Approve or disburse it from the group loan.', 'GROUP_LOAN');
  return loan;
}

export async function decide(req, id, { approve, notes }, { transaction: outer, fromGroup } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await lockLoan(req, id, transaction, { fromGroup });
    if (loan.status !== 'PENDING') throw conflict(`Loan is ${loan.status}, not pending`, 'INVALID_STATUS');
    if (loan.createdBy === req.user.id) throw forbidden('A loan must be approved or rejected by someone other than the person who captured it');
    if (approve) assertUpfrontPaid(loan, await getSettings(transaction)); // registration fee + collateral first, whatever the product
    const customer = await Customer.findByPk(loan.customerId, { transaction });
    await assertRelatedPartyHandler(req.user, customer, approve ? 'approve' : 'reject', transaction); // insiders: head office
    if (approve) {
      assertNotUnderReview(customer);
      await assertKycVerified(customer, transaction);
      await reassess(loan, transaction); // up-to-date score (a bureau check or ID verification may have been added)
      await assertApprovable(loan, notes, transaction); // credit check for larger loans; affordability limit
    }
    const now = new Date();
    if (approve && !fromGroup) {
      // Amount bands: above the approver's limit → head office; committee loans need two different approvers.
      const a = await recordApproval(req.user, loan.principal, loan.approvals, transaction, notes, { productId: loan.productId, branchId: loan.branchId });
      if (!a.complete) {
        await loan.update({ approvals: a.approvals }, { transaction });
        await audit(req, 'loan.approve_first', 'Loan', loan.id, { notes }, transaction);
        return loan;
      }
      await loan.update({ approvals: a.approvals }, { transaction });
    }
    if (approve) await loan.update({ status: 'APPROVED', approvedAt: now, approvedBy: req.user.id, approvalNotes: notes ?? null }, { transaction });
    else {
      await loan.update({ status: 'REJECTED', rejectedAt: now, rejectedBy: req.user.id, rejectionReason: notes }, { transaction });
      await releaseCollateral(loan, today(), transaction); // the fee is kept; the collateral can be withdrawn
    }
    await audit(req, approve ? 'loan.approve' : 'loan.reject', 'Loan', loan.id, { notes }, transaction);
    return loan;
  });
}

export async function disburse(req, id, input, { transaction: outer, fromGroup } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await lockLoan(req, id, transaction, { fromGroup });
    if (loan.status !== 'APPROVED') throw conflict(`Loan is ${loan.status}; only approved loans can be disbursed`, 'INVALID_STATUS');
    const customer = await Customer.findByPk(loan.customerId, { transaction });
    await assertKycVerified(customer, transaction); // e.g. KYC rejected after approval
    await assertRelatedPartyHandler(req.user, customer, 'disburse', transaction);
    await assertTermsAccepted(loan, transaction); // the customer accepted the key facts and agreement issued
    await assertNotApprover(req.user, loan, transaction); // optional: whoever approved may not also pay out
    const disbursementDate = toIso(input.disbursementDate ?? today());
    if (disbursementDate > today()) throw badRequest('Disbursement date cannot be in the future');
    if (disbursementDate < loan.applicationDate) throw badRequest('Disbursement date cannot be before the application date');
    assertBackdateAllowed(req.user, disbursementDate, today(), 'A disbursement dated'); 

    // Bank-paid disbursements must name the company account the money leaves from; cheques need their details.
    // A cheque payout may be split over several cheques (from one or more accounts); one cheque is the usual case.
    const chequeInput = input.method === 'CHEQUE' ? (input.cheques?.length ? input.cheques : input.cheque ? [input.cheque] : []) : [];
    if (input.method === 'CHEQUE' && (!chequeInput.length || chequeInput.some((c) => !String(c.number ?? '').trim()))) throw badRequest('Cheque number is required');
    const bankAccount = BANK_DISBURSEMENT_METHODS.includes(input.method)
      ? await resolveBankAccount(input.bankAccountId ?? chequeInput[0]?.bankAccountId, transaction, loan)
      : null;

    const calendar = await loadCalendar(transaction);
    const schedule = buildSchedule(
      engineTerms(loan, { disbursementDate, firstRepaymentDate: input.firstRepaymentDate ?? loan.requestedFirstRepaymentDate }, calendar),
      calendar,
    );
    // Top-up: settle the old loan first; the customer receives what is left.
    let settlement = 0;
    if (loan.topUpOfLoanId) {
      const { settleForTopUp } = await import('./modify.service.js');
      const { postRepayment } = await import('../repayments/repayments.service.js');
      settlement = await settleForTopUp(req, loan.topUpOfLoanId, disbursementDate, transaction, { postRepayment });
      if (settlement >= schedule.netDisbursement) throw badRequest(`The new loan pays out ${(schedule.netDisbursement / 100).toFixed(2)}, which does not cover the ${(settlement / 100).toFixed(2)} needed to settle the old loan`);
    }
    const netPaid = schedule.netDisbursement - settlement;
    const issued = [];
    if (input.method === 'CHEQUE') {
      if (chequeInput.length > 1 && chequeInput.some((c) => !c.amount)) throw badRequest('Enter the amount of each cheque');
      const amounts = chequeInput.length === 1 ? [chequeInput[0].amount ?? netPaid] : chequeInput.map((c) => c.amount);
      const total = amounts.reduce((a, x) => a + x, 0);
      if (total !== netPaid) {
        throw badRequest(`The cheques add up to ${(total / 100).toFixed(2)}, but the customer is to receive ${(netPaid / 100).toFixed(2)}`);
      }
      for (const [i, c] of chequeInput.entries()) {
        const from = c.bankAccountId && c.bankAccountId !== bankAccount.id ? await resolveBankAccount(c.bankAccountId, transaction, loan) : bankAccount;
        const cheque = await issueCheque({ loan, bankAccount: from, cheque: { ...c, date: c.date ?? disbursementDate }, amount: amounts[i], userId: req.user.id, minDate: loan.applicationDate }, transaction);
        issued.push({ cheque, bankAccount: from });
      }
    }
    const chequeNos = issued.map((x) => x.cheque.chequeNumber);
    // The loan account may already exist: it is opened when the registration fee is paid.
    const account = loan.accountId
      ? await findForUpdate(Account, { id: loan.accountId }, { transaction })
      : await openAccount({ customer, type: 'LOAN', userId: req.user.id, openedDate: disbursementDate }, transaction);

    await LoanSchedule.bulkCreate(
      schedule.rows.map((r) => ({
        loanId: loan.id,
        instalmentNo: r.instalmentNo,
        dueDate: r.dueDate,
        principalDue: r.principalDue,
        interestDue: r.interestDue,
        chargesDue: r.chargesDue,
        status: 'PENDING',
      })),
      { transaction },
    );

    // Loan account ledger: what the customer owes, booked up front (flat method).
    const base = { loanId: loan.id, txnDate: disbursementDate, userId: req.user.id, reference: loan.loanNo };
    const via = input.method === 'CHEQUE'
      ? issued.length === 1
        ? ` by cheque ${chequeNos[0]} (${bankAccount.bankName})`
        : ` by ${issued.length} cheques (${issued.map((x) => `${x.cheque.chequeNumber} ${x.bankAccount.bankName}`).join(', ')})`
      : bankAccount ? ` by transfer from ${bankAccount.bankName}` : '';
    await post(account, { ...base, type: 'DISBURSEMENT', direction: 'DEBIT', amount: loan.principal, narration: `Loan principal disbursed${via}` }, transaction);
    if (schedule.totals.interest > 0) {
      await post(account, { ...base, type: 'INTEREST', direction: 'DEBIT', amount: schedule.totals.interest, narration: loan.interestMethod === 'FLAT' ? 'Flat interest for the loan term' : 'Interest for the loan term (reducing balance)' }, transaction);
    }
    if (schedule.totals.instalmentCharges > 0) {
      await post(account, { ...base, type: 'CHARGE', direction: 'DEBIT', amount: schedule.totals.instalmentCharges, narration: 'Charges payable with instalments' }, transaction);
    }
    for (const line of schedule.charges.lines.filter((l) => l.timing.startsWith('UPFRONT') && l.total > 0)) {
      await post(account, { ...base, type: 'FEE', direction: 'DEBIT', amount: line.total, narration: line.name }, transaction);
      const how = line.timing === 'UPFRONT_DEDUCTED' ? 'deducted from disbursement' : 'paid at disbursement';
      await post(account, { ...base, type: 'FEE_PAYMENT', direction: 'CREDIT', amount: line.total, narration: `${line.name} ${how}` }, transaction);
    }

    // Net cash to the customer: credit their savings account if that is the chosen channel.
    if (input.method === 'SAVINGS') {
      const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
      if (!savings) throw badRequest('Customer has no active collateral account to receive the funds');
      const locked = await findForUpdate(Account, { id: savings.id }, { transaction });
      await post(locked, { ...base, type: 'LOAN_DISBURSEMENT', direction: 'CREDIT', amount: netPaid, narration: `Loan ${loan.loanNo} proceeds` }, transaction);
    }

    await loan.update(
      {
        status: 'ACTIVE',
        accountId: account.id,
        disbursementDate,
        disbursedBy: req.user.id,
        disbursementMethod: input.method,
        disbursementReference: input.method === 'CHEQUE' ? chequeNos.join(', ').slice(0, 100) : input.reference ?? null,
        disbursementBankAccountId: bankAccount?.id ?? null,
        netDisbursement: schedule.netDisbursement,
        graceEndDate: schedule.graceEndDate,
        firstRepaymentDate: schedule.firstDueDate,
        maturityDate: schedule.maturityDate,
        totalInterest: schedule.totals.interest,
        totalCharges: schedule.totals.instalmentCharges,
        upfrontCharges: schedule.totals.upfrontCharges,
        totalRepayable: schedule.totals.repayable,
      },
      { transaction },
    );
    await postDisbursement(
      loan,
      schedule,
      { method: input.method, bankAccountId: bankAccount?.id, date: disbursementDate, userId: req.user.id, cheques: issued.map((x) => ({ number: x.cheque.chequeNumber, amount: x.cheque.amount, bankAccountId: x.bankAccount.id })), settlement },
      transaction,
    );
    await refreshLoan(loan, today(), transaction);
    await queueSms({ customer, loan, event: 'DISBURSEMENT', values: loanValues(loan, { amount: ghs(loan.principal), instalment: ghs(schedule.rows[0].totalDue), dueDate: dmy(schedule.firstDueDate) }), createdBy: req.user.id }, transaction);
    await audit(req, 'loan.disburse', 'Loan', loan.id, { disbursementDate, net: schedule.netDisbursement, method: input.method, bankAccountId: bankAccount?.id, cheques: chequeNos.length ? chequeNos : undefined }, transaction);
    return loan;
  });
}

/** Schedule an approved loan would get if disbursed on `disbursementDate` (nothing is saved). */
export async function previewForLoan(req, id, { disbursementDate, firstRepaymentDate }) {
  const loan = await Loan.findByPk(id);
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  const calendar = await loadCalendar();
  return buildSchedule(engineTerms(loan, { disbursementDate: toIso(disbursementDate ?? today()), firstRepaymentDate: firstRepaymentDate ?? loan.requestedFirstRepaymentDate }, calendar), calendar);
}

export const toEngine = (row) => ({
  id: row.id,
  instalmentNo: row.instalmentNo,
  dueDate: row.dueDate,
  principalDue: row.principalDue,
  interestDue: row.interestDue,
  chargesDue: row.chargesDue,
  penaltyDue: row.penaltyDue,
  principalPaid: row.principalPaid,
  interestPaid: row.interestPaid,
  chargesPaid: row.chargesPaid,
  penaltyPaid: row.penaltyPaid,
  penaltyLastDate: row.penaltyLastDate,
});

/**
 * Recompute instalment statuses and the loan's denormalised position (outstanding, arrears, DPD,
 * PAR bucket, defaulter flag) as of a date. Closes the loan when nothing is outstanding.
 * Returns { position, becameDefaulted }.
 */
export async function refreshLoan(loan, asOf, transaction, rows) {
  const schedule = rows ?? (await LoanSchedule.findAll({ where: { loanId: loan.id }, order: [['instalmentNo', 'ASC']], transaction }));
  for (const row of schedule) {
    const status = instalmentStatus(toEngine(row), asOf);
    if (status !== row.status) {
      row.status = status;
      await row.save({ transaction, fields: ['status'] });
    }
  }
  const pos = loanPosition(schedule.map(toEngine), asOf);
  const threshold = loan.terms?.defaultDpdThreshold ?? 30;
  const defaulted = isDefaulter(pos.daysPastDue, threshold);
  const becameDefaulted = defaulted && !loan.isDefaulted;
  const update = {
    principalOutstanding: pos.outstanding.principal,
    interestOutstanding: pos.outstanding.interest,
    chargesOutstanding: pos.outstanding.charges,
    penaltyOutstanding: pos.outstanding.penalty,
    totalOutstanding: pos.outstanding.total,
    arrearsAmount: pos.arrears.total,
    totalPaid: pos.paid.total,
    daysPastDue: pos.daysPastDue,
    parBucket: pos.parBucket,
    isDefaulted: defaulted,
    nextDueDate: pos.nextDue?.dueDate ?? pos.oldestArrearsDate ?? null,
  };
  if (becameDefaulted) update.defaultedDate = asOf;
  if (loan.status === 'ACTIVE' && pos.outstanding.total === 0) {
    update.status = 'CLOSED';
    update.closedDate = asOf;
    update.isDefaulted = false;
    update.parBucket = 'CURRENT';
    update.nextDueDate = null;
  } else if (loan.status === 'CLOSED' && pos.outstanding.total > 0) {
    update.status = 'ACTIVE';
    update.closedDate = null;
  }
  const statusChanged = update.status && update.status !== loan.status;
  await loan.update(update, { transaction });
  if (statusChanged && update.status === 'CLOSED') await releaseCollateral(loan, asOf, transaction);
  if (statusChanged && update.status === 'ACTIVE') await relockCollateral(loan, transaction);
  if (statusChanged && loan.groupLoanId) await syncGroupLoanStatus(loan.groupLoanId, transaction);
  return { position: pos, becameDefaulted };
}

export async function writeOff(req, id, { reason }, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await lockLoan(req, id, transaction, { fromGroup: true }); // a single member's loan may be written off
    if (loan.status !== 'ACTIVE') throw conflict('Only active loans can be written off', 'INVALID_STATUS');
    await refreshLoan(loan, today(), transaction);
    const amount = loan.totalOutstanding;
    if (loan.principalOutstanding > 0) await postWriteOff(loan, loan.principalOutstanding, { date: today(), userId: req.user.id, reason }, transaction);
    if (amount > 0) {
      const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
      await post(account, { loanId: loan.id, txnDate: today(), userId: req.user.id, reference: loan.loanNo, type: 'WRITE_OFF', direction: 'CREDIT', amount, narration: `Written off: ${reason}` }, transaction);
    }
    await loan.update({ status: 'WRITTEN_OFF', writtenOffDate: today(), writtenOffBy: req.user.id, writeOffReason: reason, writeOffAmount: amount }, { transaction });
    await releaseCollateral(loan, today(), transaction);
    if (loan.groupLoanId) await syncGroupLoanStatus(loan.groupLoanId, transaction);
    await audit(req, 'loan.write_off', 'Loan', loan.id, { amount, reason }, transaction);
    return loan;
  });
}
