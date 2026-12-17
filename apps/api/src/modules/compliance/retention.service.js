/**
 * Data retention and secure disposal (Data Protection Act, 2012 (Act 843); Anti-Money Laundering Act: records kept
 * at least five years after the relationship ends). A customer whose last activity is older than the retention
 * period (Compliance settings), with nothing open and no money held, can be anonymised: their personal data,
 * documents and photos are removed for good; the customer number and every financial record stay, so the books
 * and reports still add up.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { Op } from 'sequelize';
import { addMonths } from '@mc/shared';
import env from '../../config/env.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { scopeWhere } from '../../middleware/auth.js';
import { sequelize, Account, AccountTransaction, Branch, Case, Customer, CustomerConsent, CustomerDocument, Guarantor, Loan } from '../../models/index.js';
import { complianceSettings } from './settings.js';

const OPEN_LOANS = ['PENDING', 'APPROVED', 'ACTIVE'];
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** The customer's last activity: latest loan date, account transaction or registration. */
async function lastActivity(c, transaction) {
  const loans = await Loan.findAll({ where: { customerId: c.id }, attributes: ['applicationDate', 'disbursementDate', 'closedDate', 'writtenOffDate', 'lastRepaymentDate', 'status'], raw: true, transaction });
  const accounts = await Account.findAll({ where: { customerId: c.id }, attributes: ['id', 'balance', 'status'], raw: true, transaction });
  const lastTxn = accounts.length ? await AccountTransaction.max('txnDate', { where: { accountId: accounts.map((a) => a.id) }, transaction }) : null;
  const dates = [day(c.createdAt), lastTxn, ...loans.flatMap((l) => [l.applicationDate, l.disbursementDate, l.closedDate, l.writtenOffDate, l.lastRepaymentDate])].filter(Boolean).map(String);
  return {
    last: dates.sort().at(-1),
    openLoans: loans.filter((l) => OPEN_LOANS.includes(l.status)).length,
    moneyHeld: accounts.reduce((a, x) => a + Math.max(0, Number(x.balance)), 0),
  };
}

/** Customers within reach whose retention period has ended and who can be anonymised. */
export async function retentionDue(req) {
  const { retentionYears } = await complianceSettings();
  const cutoff = addMonths(today(), -12 * retentionYears);
  const candidates = await Customer.findAll({
    where: { ...scopeWhere(req.user), anonymisedAt: null, createdAt: { [Op.lt]: new Date(`${cutoff}T00:00:00Z`) } },
    attributes: ['id', 'customerNo', 'firstName', 'lastName', 'status', 'createdAt', 'branchId'],
    include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }],
    order: [['id', 'ASC']],
    limit: 5000,
  });
  const out = [];
  for (const c of candidates) {
    const a = await lastActivity(c);
    if (a.last >= cutoff || a.openLoans || a.moneyHeld) continue;
    const openCases = await Case.count({ where: { customerId: c.id, status: ['OPEN', 'IN_PROGRESS'] } });
    if (openCases) continue;
    out.push({ id: c.id, customerNo: c.customerNo, name: `${c.firstName} ${c.lastName}`, status: c.status, branch: c.branch?.name, lastActivity: a.last });
  }
  return { retentionYears, cutoff, customers: out };
}

/** Remove the customer's personal data for good; keep the customer number and the financial records. */
export async function anonymiseCustomer(req, id, { reason, confirmCustomerNo }) {
  const { retentionYears } = await complianceSettings();
  const cutoff = addMonths(today(), -12 * retentionYears);
  const files = [];
  const c = await sequelize.transaction(async (transaction) => {
    const c = await Customer.findByPk(id, { transaction });
    if (!c) throw notFound('Customer');
    if (c.anonymisedAt) throw badRequest('Already anonymised');
    if (confirmCustomerNo !== c.customerNo) throw badRequest('Type the customer number to confirm');
    const a = await lastActivity(c, transaction);
    if (a.openLoans || a.moneyHeld) throw conflict('The customer still has an open loan or money held', 'STILL_ACTIVE');
    if (a.last >= cutoff) throw conflict(`The retention period has not ended: the last activity was on ${a.last}; records are kept ${retentionYears} years`, 'RETENTION_NOT_ENDED');
    const docs = await CustomerDocument.findAll({ where: { customerId: c.id }, transaction });
    files.push(...docs.map((d) => d.storedName));
    await CustomerConsent.update({ documentId: null }, { where: { customerId: c.id }, transaction });
    await CustomerDocument.destroy({ where: { customerId: c.id }, transaction });
    await Guarantor.update({ name: 'Removed', phone: 'REMOVED', idNumber: null, address: null, occupation: null, relationship: null }, { where: { customerId: c.id }, transaction });
    await c.update({
      firstName: 'Removed', lastName: c.customerNo, otherNames: null, gender: null, dateOfBirth: null, phone: 'REMOVED', altPhone: null, email: null,
      idNumber: null, idExpiryDate: null, address: null, city: null, occupation: null, businessName: null, businessAddress: null, employer: null, sourceOfFunds: null,
      monthlyIncome: null, monthlyExpenses: null, notes: null, idVerification: null, amlMatches: null, amlReviewNotes: null, relatedTo: null,
      smsOptOut: true, status: 'INACTIVE', anonymisedAt: new Date(), anonymisedBy: req.user.id,
    }, { transaction });
    await audit(req, 'customer.anonymise', 'Customer', c.id, { customerNo: c.customerNo, reason, lastActivity: a.last, retentionYears, documentsRemoved: files.length }, transaction);
    return c;
  });
  const dir = path.resolve(env.UPLOAD_DIR, 'customers');
  for (const f of files) await fs.rm(path.join(dir, path.basename(f)), { force: true }).catch(() => {});
  return { id: c.id, customerNo: c.customerNo, documentsRemoved: files.length };
}
