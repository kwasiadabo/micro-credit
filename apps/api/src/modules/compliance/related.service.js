/**
 * Related parties (BoG: insider lending and conflicts of interest): customers who are, or are close to, a director,
 * shareholder or staff member. Their loans are approved only by head office (Compliance settings), and the insider
 * they are linked to never approves, rejects or pays out their loans. The exposure report lists what they owe.
 */
import { Op } from 'sequelize';
import { companyWide } from '@mc/shared';
import { forbidden } from '../../lib/errors.js';
import { scopeWhere } from '../../middleware/auth.js';
import { Branch, Customer, Loan, User } from '../../models/index.js';
import { complianceSettings } from './settings.js';

const name = (c) => [c.firstName, c.lastName].filter(Boolean).join(' ');

/** Who may decide or pay out a related party's loan. `action`: 'approve' | 'reject' | 'disburse'. */
export async function assertRelatedPartyHandler(user, customer, action, transaction) {
  if (!customer?.relatedParty) return;
  if (customer.relatedUserId === user.id) throw forbidden(`${name(customer)} is linked to you (related party): someone else must ${action === 'disburse' ? 'pay out' : action} this loan`);
  if (action === 'approve' && !companyWide(user) && (await complianceSettings(transaction)).relatedPartyHeadOffice) {
    throw forbidden(`${name(customer)} is a related party (${customer.relatedParty.replaceAll('_', ' ').toLowerCase()}): the loan is approved by head office`);
  }
}

const ACTIVE = ['PENDING', 'APPROVED', 'ACTIVE'];

/** Every related party within reach, with what they owe; the summary compares it with the whole loan book. */
export async function relatedPartyExposure(req) {
  const scope = scopeWhere(req.user);
  const customers = await Customer.findAll({
    where: { ...scope, relatedParty: { [Op.ne]: null } },
    attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'relatedParty', 'relatedTo', 'branchId'],
    include: [
      { model: Branch, as: 'branch', attributes: ['id', 'name'] },
      { model: User, as: 'relatedUser', attributes: ['id', 'name'] },
      { model: Loan, as: 'loans', required: false, where: { status: ACTIVE }, attributes: ['id', 'loanNo', 'status', 'principal', 'principalOutstanding', 'totalOutstanding', 'arrearsAmount', 'daysPastDue', 'approvedBy'] },
    ],
    order: [['lastName', 'ASC'], ['firstName', 'ASC']],
  });
  const rows = customers.map((c) => {
    const loans = c.loans ?? [];
    return {
      customerId: c.id,
      customer: name(c),
      customerNo: c.customerNo,
      relation: c.relatedParty.replaceAll('_', ' ').toLowerCase(),
      relatedTo: c.relatedTo ?? c.relatedUser?.name ?? '',
      branch: c.branch?.name,
      loans: loans.map((l) => l.loanNo).join(', '),
      principal: loans.filter((l) => l.status === 'ACTIVE').reduce((a, l) => a + l.principal, 0),
      pending: loans.filter((l) => l.status !== 'ACTIVE').reduce((a, l) => a + l.principal, 0),
      outstanding: loans.reduce((a, l) => a + (l.status === 'ACTIVE' ? l.totalOutstanding : 0), 0),
      arrears: loans.reduce((a, l) => a + (l.arrearsAmount ?? 0), 0),
      dpd: loans.reduce((a, l) => Math.max(a, l.daysPastDue ?? 0), 0),
    };
  });
  const book = (await Loan.sum('principalOutstanding', { where: { ...scope, status: 'ACTIVE' } })) ?? 0;
  const related = rows.reduce((a, r) => a + r.outstanding, 0);
  const relatedPrincipal = (await Loan.sum('principalOutstanding', { where: { ...scope, status: 'ACTIVE', customerId: customers.map((c) => c.id).concat(-1) } })) ?? 0;
  return {
    key: 'related-party-exposure',
    title: 'Related-party exposure',
    summary: [
      { label: 'Related parties', value: rows.length, type: 'int' },
      { label: 'With loans', value: rows.filter((r) => r.outstanding > 0 || r.pending > 0).length, type: 'int' },
      { label: 'Owed by related parties', value: related, type: 'money' },
      { label: 'Share of the principal outstanding', value: book ? Math.round((Number(relatedPrincipal) / Number(book)) * 10000) / 100 : 0, type: 'pct' },
    ],
    columns: [
      { key: 'customer', label: 'Customer', type: 'text' },
      { key: 'customerNo', label: 'Customer no.', type: 'text' },
      { key: 'relation', label: 'Related as', type: 'text' },
      { key: 'relatedTo', label: 'Related to', type: 'text' },
      { key: 'branch', label: 'Branch', type: 'text' },
      { key: 'loans', label: 'Loans', type: 'text' },
      { key: 'pending', label: 'Applied / approved', type: 'money' },
      { key: 'principal', label: 'Principal lent', type: 'money' },
      { key: 'outstanding', label: 'Outstanding', type: 'money' },
      { key: 'arrears', label: 'Arrears', type: 'money' },
      { key: 'dpd', label: 'Days late', type: 'int' },
    ],
    rows,
    totals: { customer: 'Total', pending: rows.reduce((a, r) => a + r.pending, 0), principal: rows.reduce((a, r) => a + r.principal, 0), outstanding: related, arrears: rows.reduce((a, r) => a + r.arrears, 0) },
  };
}
