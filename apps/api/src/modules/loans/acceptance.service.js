/**
 * Proof of the terms presented and accepted (BoG consumer protection): the key facts statement, offer letter and
 * loan agreement are kept exactly as issued (PDF, SHA-256, the terms shown), and the customer's acceptance is
 * recorded against the issued key facts and agreement: when, how (signed, thumbprint, electronic), the witness
 * and the signed copy. With "acceptance before payout" a loan is paid out only once its current terms are accepted.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import env from '../../config/env.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { Customer, CustomerDocument, LoanDocument, User } from '../../models/index.js';
import { complianceSettings } from '../compliance/settings.js';
import { pdfBuffer } from '../reports/export.js';

const dir = path.resolve(env.UPLOAD_DIR, 'loan-documents');
export const ISSUED_KINDS = { 'key-facts': 'KEY_FACTS', offer: 'OFFER', agreement: 'AGREEMENT' };

/** The terms that matter for what the customer agreed to; a change means the documents must be issued again. */
export const termsOf = (loan) => ({
  principal: loan.principal,
  ratePct: Number(loan.ratePct),
  rateBasis: loan.rateBasis,
  interestMethod: loan.interestMethod,
  instalments: loan.instalments,
  frequency: loan.frequency,
  productId: loan.productId,
});
const KEYS = Object.keys(termsOf({}));
export const sameTerms = (a, b) => !!a && !!b && KEYS.every((k) => String(a[k]) === String(b[k]));

/** Make the document, keep its bytes and fingerprint, and return the record. */
export async function issueDocument(req, loan, kind, { draw, disclosure }) {
  const docType = ISSUED_KINDS[kind];
  const bytes = await pdfBuffer(`${kind}-${loan.loanNo}.pdf`, draw);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  await fs.mkdir(dir, { recursive: true });
  const storedName = `${loan.loanNo}-${docType}-${sha256.slice(0, 16)}-${Date.now()}.pdf`;
  await fs.writeFile(path.join(dir, storedName), bytes);
  const c = disclosure.cost;
  const doc = await LoanDocument.create({
    loanId: loan.id, docType, storedName, sha256, size: bytes.length, issuedBy: req.user.id,
    terms: { ...termsOf(loan), apr: c.apr, totalCostOfCredit: c.totalCostOfCredit, totalRepayable: c.totalRepayable, amountReceived: c.amountReceived },
  });
  await audit(req, 'loan.document_issue', 'Loan', loan.id, { docType, sha256, documentId: doc.id });
  return doc;
}

/** Every document issued for the loan, newest first, marked current when it shows the loan's present terms. */
export async function issuedDocuments(loan) {
  const rows = await LoanDocument.findAll({ where: { loanId: loan.id }, include: [{ model: User, as: 'issuer', attributes: ['id', 'name'] }], order: [['id', 'DESC']] });
  const now = termsOf(loan);
  return rows.map((d) => ({ ...d.get({ plain: true }), current: sameTerms(d.terms, now) }));
}

export async function issuedFile(loan, docId) {
  const d = await LoanDocument.findByPk(docId);
  if (!d || d.loanId !== loan.id) throw notFound('Document');
  const bytes = await fs.readFile(path.join(dir, d.storedName));
  return { doc: d, bytes };
}

/** Latest issued key facts and agreement showing the loan's current terms. */
async function currentIssued(loan, transaction) {
  const rows = await LoanDocument.findAll({ where: { loanId: loan.id, docType: ['KEY_FACTS', 'AGREEMENT'] }, order: [['id', 'DESC']], transaction });
  const now = termsOf(loan);
  const pick = (t) => rows.find((d) => d.docType === t && sameTerms(d.terms, now));
  return { keyFacts: pick('KEY_FACTS'), agreement: pick('AGREEMENT') };
}

export async function recordAcceptance(req, loan, { method, acceptedDate = today(), witnessName, signedDocumentId, notes }) {
  if (!['PENDING', 'APPROVED'].includes(loan.status)) throw conflict(`The loan is ${loan.status.toLowerCase()}: acceptance is recorded before it is paid out`, 'INVALID_STATUS');
  if (acceptedDate > today()) throw badRequest('The date can\'t be in the future');
  if (acceptedDate < loan.applicationDate) throw badRequest('The terms can\'t be accepted before the application date');
  const { keyFacts, agreement } = await currentIssued(loan);
  if (!keyFacts || !agreement) throw conflict('Issue the key facts statement and the loan agreement for the current terms first (Disclosure tab → Issue)', 'NOT_ISSUED');
  if (keyFacts.createdAt.toISOString().slice(0, 10) > acceptedDate) throw badRequest('The key facts were issued after that date: the customer must see them before accepting');
  if (method !== 'ELECTRONIC' && !witnessName) throw badRequest('Name the staff member who witnessed the signature or thumbprint');
  if (signedDocumentId) {
    const d = await CustomerDocument.findByPk(signedDocumentId);
    if (!d || d.customerId !== loan.customerId) throw badRequest('That document is not one of this customer\'s');
  }
  const acceptance = { method, acceptedDate, witnessName: witnessName ?? null, signedDocumentId: signedDocumentId ?? null, keyFactsDocId: keyFacts.id, agreementDocId: agreement.id, keyFactsSha256: keyFacts.sha256, agreementSha256: agreement.sha256, notes: notes ?? null, by: req.user.name, byId: req.user.id };
  await loan.update({ termsAcceptedAt: new Date(), termsAcceptance: acceptance });
  await audit(req, 'loan.terms_accept', 'Loan', loan.id, acceptance);
  return loan;
}

/** Before paying out: the customer accepted the documents issued for the loan's current terms. */
export async function assertTermsAccepted(loan, transaction) {
  if (!(await complianceSettings(transaction)).acceptanceBeforePayout) return;
  const a = loan.termsAcceptance;
  if (loan.termsAcceptedAt && a) {
    const docs = await LoanDocument.findAll({ where: { id: [a.keyFactsDocId, a.agreementDocId] }, transaction });
    if (docs.length === 2 && docs.every((d) => sameTerms(d.terms, termsOf(loan)))) return;
  }
  const c = await Customer.findByPk(loan.customerId, { attributes: ['firstName', 'lastName'], transaction });
  throw conflict(`${c.firstName} ${c.lastName} has not accepted the loan terms yet (${loan.loanNo}). Issue the key facts and agreement, then record their acceptance (Disclosure tab).`, 'TERMS_NOT_ACCEPTED');
}
