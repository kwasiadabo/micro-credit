/**
 * Ongoing customer due diligence (BoG): ID expiry, periodic KYC reviews by risk rating, and the customer's
 * consents and declarations (Data Protection Act, 2012 (Act 843)).
 *
 *   - A customer's next review date is set when their KYC is verified, and moved on at each review:
 *     review date + the months for their risk rating (Compliance settings, default Low 36, Medium 24, High 12).
 *   - Consents are kept as rows, one per change: the latest row of a kind is the current choice.
 *   - Loans wait (see assertKycVerified) while the ID has expired, the review is overdue or, with
 *     consentBeforeLoan, the data-processing consent or the declaration is missing.
 */
import { Op } from 'sequelize';
import { CONSENT_LABELS, REQUIRED_CONSENTS, addDays, currentConsents, kycReviewDate } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { withTx } from '../../lib/tx.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import { Branch, Customer, CustomerConsent, CustomerDocument, KycReview, User } from '../../models/index.js';
import { complianceSettings } from './settings.js';

const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/**
 * Fill in the next review date on a customer save (`data` is changed in place):
 * KYC becoming verified → from today; a new risk rating on a verified customer → from the last review.
 */
export async function setReviewDue(data, existing, transaction) {
  const status = data.kycStatus ?? existing?.kycStatus ?? 'PENDING';
  const risk = data.riskRating ?? existing?.riskRating ?? 'LOW';
  if (status !== 'VERIFIED') return;
  const becameVerified = existing?.kycStatus !== 'VERIFIED';
  const riskChanged = existing && data.riskRating && data.riskRating !== existing.riskRating;
  if (!becameVerified && !riskChanged && existing?.kycReviewDue) return;
  const { kycReviewMonths } = await complianceSettings(transaction);
  const from = (!becameVerified && dayOf(existing?.kycReviewedAt ?? existing?.idVerifiedAt)) || today();
  data.kycReviewDue = kycReviewDate(from, risk, kycReviewMonths);
}

/** After a bulk KYC verify: give the newly verified customers their review date, by risk rating. */
export async function setReviewDueFor(ids, transaction) {
  if (!ids.length) return;
  const { kycReviewMonths } = await complianceSettings(transaction);
  for (const risk of ['LOW', 'MEDIUM', 'HIGH']) {
    await Customer.update({ kycReviewDue: kycReviewDate(today(), risk, kycReviewMonths) }, { where: { id: ids, riskRating: risk, kycReviewDue: null }, transaction });
  }
}

/** A periodic (or event-driven) KYC review of one customer. */
export async function reviewKyc(req, customerId, { outcome, riskRating, idExpiryDate, notes }) {
  return withTx(null, async (transaction) => {
    const c = await Customer.findByPk(customerId, { transaction });
    if (!c) throw notFound('Customer');
    assertInScope(req.user, c);
    if (c.kycStatus === 'PENDING') throw badRequest('Verify the customer\'s KYC first; reviews are for verified customers');
    if (outcome !== 'REJECTED' && idExpiryDate && idExpiryDate < today()) throw badRequest('The ID has expired: see the customer\'s new ID, record its number and expiry date, then review');
    const { kycReviewMonths } = await complianceSettings(transaction);
    const nextReviewDate = outcome === 'REJECTED' ? null : kycReviewDate(today(), riskRating, kycReviewMonths);
    await c.update({
      riskRating,
      ...(idExpiryDate !== undefined && { idExpiryDate }),
      kycReviewedAt: new Date(),
      kycReviewedBy: req.user.id,
      kycReviewDue: nextReviewDate,
      ...(outcome === 'REJECTED' && { kycStatus: 'REJECTED' }),
      ...(outcome !== 'REJECTED' && c.kycStatus === 'REJECTED' && { kycStatus: 'VERIFIED' }),
    }, { transaction });
    const review = await KycReview.create({ customerId: c.id, outcome, riskRating, idExpiryDate: idExpiryDate ?? c.idExpiryDate, nextReviewDate, notes, reviewedBy: req.user.id }, { transaction });
    await audit(req, 'customer.kyc_review', 'Customer', c.id, { outcome, riskRating, idExpiryDate, nextReviewDate, notes }, transaction);
    return review;
  });
}

export async function kycReviews(req, customerId) {
  const c = await Customer.findByPk(customerId);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  return KycReview.findAll({ where: { customerId }, include: [{ model: User, as: 'reviewer', attributes: ['id', 'name'] }], order: [['id', 'DESC']] });
}

/** Record consents given (or withdrawn) together, the same way (signed form, thumbprint ...). */
export async function recordConsents(req, customer, { kinds, given = true, method, documentId, notes }, outer) {
  return withTx(outer, async (transaction) => {
    if (documentId) {
      const doc = await CustomerDocument.findByPk(documentId, { transaction });
      if (!doc || doc.customerId !== customer.id) throw badRequest('That document is not one of this customer\'s');
    }
    const rows = [];
    for (const kind of [...new Set(kinds)]) {
      rows.push(await CustomerConsent.create({ customerId: customer.id, kind, given, method, documentId: documentId ?? null, notes: notes ?? null, recordedBy: req.user.id }, { transaction }));
    }
    await audit(req, given ? 'customer.consent' : 'customer.consent_withdraw', 'Customer', customer.id, { kinds, method, documentId, notes }, transaction);
    // The customer's choice about text messages follows their SMS consent.
    if (kinds.includes('SMS')) await customer.update({ smsOptOut: !given, smsChangedAt: new Date(), smsChangedBy: req.user.name, smsChangeReason: given ? 'Consent recorded' : 'Consent withdrawn' }, { transaction });
    return rows;
  });
}

/** Every consent row of a customer (newest first) and the current state per kind. */
export async function customerConsents(req, customerId) {
  const c = await Customer.findByPk(customerId);
  if (!c) throw notFound('Customer');
  assertInScope(req.user, c);
  const rows = await CustomerConsent.findAll({ where: { customerId }, include: [{ model: User, as: 'recorder', attributes: ['id', 'name'] }, { model: CustomerDocument, as: 'document', attributes: ['id', 'fileName', 'docType'] }], order: [['id', 'DESC']] });
  const current = currentConsents(rows.map((r) => r.get({ plain: true })));
  return { history: rows, current, missing: REQUIRED_CONSENTS.filter((k) => !current[k]?.given) };
}

/** The required consents the customer has not given (or has withdrawn). */
export async function missingConsents(customerId, transaction) {
  const rows = await CustomerConsent.findAll({ where: { customerId, kind: REQUIRED_CONSENTS }, attributes: ['id', 'kind', 'given'], raw: true, transaction });
  const current = currentConsents(rows);
  return REQUIRED_CONSENTS.filter((k) => !current[k]?.given);
}

/** Why the customer's KYC is out of date for a new loan, or null. */
export async function kycCurrencyProblem(customer, transaction) {
  const name = [customer.firstName, customer.lastName].filter(Boolean).join(' ');
  const t = today();
  if (customer.idExpiryDate && customer.idExpiryDate < t) return { code: 'KYC_ID_EXPIRED', message: `${name}'s ID expired on ${customer.idExpiryDate}. Record their new ID (number and expiry date) and review their KYC before the loan can go ahead.` };
  if (customer.kycReviewDue && customer.kycReviewDue < t) return { code: 'KYC_REVIEW_OVERDUE', message: `${name}'s KYC review was due on ${customer.kycReviewDue}. A manager must review it before the loan can go ahead.` };
  if ((await complianceSettings(transaction)).consentBeforeLoan) {
    const missing = await missingConsents(customer.id, transaction);
    if (missing.length) return { code: 'CONSENT_MISSING', message: `${name} has not given: ${missing.map((k) => CONSENT_LABELS[k].toLowerCase()).join('; ')}. Record their signed consent on the customer page first.` };
  }
  return null;
}

/**
 * KYC needing attention, within the user's reach: IDs expired or expiring, reviews overdue or due within
 * `within` days, and verified customers with no review date yet.
 */
export async function kycDue(req, { within = 30, branchId } = {}) {
  const t = today();
  const soon = addDays(t, within);
  const where = {
    ...scopeWhere(req.user),
    ...(branchId && { branchId }),
    status: { [Op.ne]: 'INACTIVE' },
    kycStatus: { [Op.ne]: 'REJECTED' },
    [Op.or]: [{ idExpiryDate: { [Op.lte]: soon } }, { kycReviewDue: { [Op.lte]: soon } }, { kycStatus: 'VERIFIED', kycReviewDue: null }],
  };
  const rows = await Customer.findAll({
    where,
    attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'phone', 'idType', 'idNumber', 'idExpiryDate', 'kycStatus', 'riskRating', 'kycReviewDue', 'kycReviewedAt', 'branchId'],
    include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }, { model: User, as: 'officer', attributes: ['id', 'name'] }],
    order: [['kycReviewDue', 'ASC'], ['idExpiryDate', 'ASC']],
    limit: 2000,
  });
  return rows.map((c) => {
    const reasons = [];
    if (c.idExpiryDate && c.idExpiryDate < t) reasons.push('ID_EXPIRED');
    else if (c.idExpiryDate && c.idExpiryDate <= soon) reasons.push('ID_EXPIRING');
    if (c.kycReviewDue && c.kycReviewDue < t) reasons.push('REVIEW_OVERDUE');
    else if (c.kycReviewDue && c.kycReviewDue <= soon) reasons.push('REVIEW_DUE');
    if (!c.kycReviewDue && c.kycStatus === 'VERIFIED') reasons.push('NO_REVIEW_DATE');
    return { ...c.get({ plain: true }), reasons };
  });
}
