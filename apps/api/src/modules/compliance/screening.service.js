/**
 * Sanctions and politically-exposed-person (PEP) screening.
 *
 * Compliance uploads each list (UN, OFAC, EU, a local PEP list ...) as a spreadsheet; uploading a list
 * replaces it and re-screens every customer. Customers are also screened when created or renamed.
 * Names are compared word by word, tolerant of spelling and word order (see shared nameMatchScore).
 * A possible match stops new loans for the customer until compliance decides:
 *   false positive → cleared (that entry is not raised again for this customer)
 *   confirmed      → a sanctions match blacklists the customer; a PEP match flags them as PEP, high risk.
 */
import { Op } from 'sequelize';
import { NAME_MATCH_THRESHOLD, nameMatchScore, nameTokens } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { sequelize, Customer, WatchlistEntry } from '../../models/index.js';
import { parseFile } from '../migration/migration.service.js';
import { complianceSettings } from './settings.js';
import { kycCurrencyProblem } from './kyc.service.js';

export const WATCHLIST_TEMPLATE = {
  title: 'Watchlist',
  columns: [
    ['name', 'Name', true, 'John Doe', 'Full name as on the list'],
    ['aliases', 'Aliases', false, 'Johnny Doe; J. Doe', 'Other names, separated by ;'],
    ['dateOfBirth', 'Date of birth', false, '1960-01-31', ''],
    ['country', 'Country', false, 'Ghana', ''],
    ['reference', 'Reference', false, 'QDi.001', 'The list\'s own reference number'],
    ['kind', 'Type', false, 'SANCTION', 'SANCTION or PEP (default: the type chosen for the list)'],
  ],
};

// Every entry with its names already split into words, kept in memory (lists are small: a few thousand names).
let cache = null;
async function entries(transaction) {
  if (cache) return cache;
  const rows = await WatchlistEntry.findAll({ attributes: ['id', 'listName', 'kind', 'name', 'aliases', 'dateOfBirth', 'country', 'reference'], raw: true, transaction });
  cache = rows.map((r) => ({ ...r, names: [r.name, ...String(r.aliases ?? '').split(';')].map((n) => n.trim()).filter(Boolean).map(nameTokens) }));
  return cache;
}

const fullName = (c) => [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ');

/** Possible matches for a name (best score per entry), highest first. `skip`: entry ids already dismissed. */
export async function findMatches(name, { skip = [], transaction } = {}) {
  const tokens = nameTokens(name);
  if (tokens.length === 0) return [];
  const out = [];
  for (const e of await entries(transaction)) {
    if (skip.includes(e.id)) continue;
    let best = 0;
    for (const n of e.names) best = Math.max(best, nameMatchScore(tokens, n));
    if (best >= NAME_MATCH_THRESHOLD) out.push({ entryId: e.id, listName: e.listName, kind: e.kind, name: e.name, dateOfBirth: e.dateOfBirth, country: e.country, reference: e.reference, score: best });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 10);
}

/** Screen one customer and save the result. Returns the customer's AML status. */
export async function screenCustomer(customer, transaction) {
  if (customer.amlStatus === 'CONFIRMED_MATCH') return customer.amlStatus;
  const dismissed = (customer.amlMatches ?? []).filter((m) => m.dismissed).map((m) => m.entryId);
  const matches = await findMatches(fullName(customer), { skip: dismissed, transaction });
  const kept = (customer.amlMatches ?? []).filter((m) => m.dismissed);
  await customer.update({ amlStatus: matches.length ? 'POSSIBLE_MATCH' : 'CLEAR', amlCheckedAt: new Date(), amlMatches: [...matches, ...kept] }, { transaction });
  return customer.amlStatus;
}

/** Customers waiting for a compliance decision can't take new loans. */
/** Customer due diligence first: no loan is approved or paid out until the customer's KYC is verified (setting kycBeforeLoan). */
export async function assertKycVerified(customer, transaction) {
  if (!(await complianceSettings(transaction)).kycBeforeLoan) return;
  if (customer.kycStatus === 'VERIFIED') {
    const problem = await kycCurrencyProblem(customer, transaction); // ID expired, review overdue, consent missing
    if (problem) throw conflict(problem.message, problem.code);
    return;
  }
  const name = [customer.firstName, customer.lastName].filter(Boolean).join(' ');
  throw conflict(
    customer.kycStatus === 'REJECTED' ? `${name}'s KYC was rejected: no loan can be approved or paid out` : `${name}'s KYC is not verified yet. A manager must verify their identity before the loan can be approved or paid out.`,
    'KYC_NOT_VERIFIED',
  );
}

export function assertNotUnderReview(customer) {
  if (customer.amlStatus === 'POSSIBLE_MATCH') throw conflict('This customer\'s name is similar to one on a sanctions or PEP list. Compliance must review it before a loan can be given.', 'COMPLIANCE_REVIEW');
  if (customer.amlStatus === 'CONFIRMED_MATCH') throw conflict('This customer is on a sanctions list: no loans may be given.', 'SANCTIONED');
}

/** Replace a list from an uploaded file, then screen every customer again. */
export async function uploadList(req, { listName, kind, file }) {
  const rows = await parseFile('watchlist', file, WATCHLIST_TEMPLATE);
  const errors = [];
  const data = rows.map((r) => {
    const name = String(r.name ?? '').trim();
    if (nameTokens(name).length === 0) errors.push({ row: r._row, message: 'Name is required' });
    const k = String(r.kind ?? '').trim().toUpperCase() || kind;
    if (!['SANCTION', 'PEP'].includes(k)) errors.push({ row: r._row, message: `Type "${r.kind}" must be SANCTION or PEP` });
    const aliases = String(r.aliases ?? '').trim().slice(0, 1000) || null;
    return { listName, kind: k, name: name.slice(0, 200), aliases, dateOfBirth: String(r.dateOfBirth ?? '').trim().slice(0, 30) || null, country: String(r.country ?? '').trim().slice(0, 80) || null, reference: String(r.reference ?? '').trim().slice(0, 80) || null, tokens: nameTokens(name).join(' ').slice(0, 400) };
  });
  if (errors.length) return { saved: false, errors: errors.slice(0, 50) };
  await sequelize.transaction(async (transaction) => {
    await WatchlistEntry.destroy({ where: { listName }, transaction });
    for (let i = 0; i < data.length; i += 500) await WatchlistEntry.bulkCreate(data.slice(i, i + 500), { transaction });
    await audit(req, 'compliance.watchlist_upload', 'WatchlistEntry', null, { listName, kind, entries: data.length }, transaction);
  });
  cache = null;
  const result = await rescreenAll();
  return { saved: true, entries: data.length, ...result };
}

export async function removeList(req, listName) {
  const n = await WatchlistEntry.destroy({ where: { listName } });
  if (!n) throw notFound('List');
  cache = null;
  await audit(req, 'compliance.watchlist_remove', 'WatchlistEntry', null, { listName, entries: n });
  return { removed: n, ...(await rescreenAll()) };
}

export async function listSummary() {
  const rows = await WatchlistEntry.findAll({ attributes: ['listName', 'kind', [sequelize.fn('COUNT', sequelize.col('id')), 'entries'], [sequelize.fn('MAX', sequelize.col('createdAt')), 'uploadedAt']], group: ['listName', 'kind'], raw: true });
  return rows.map((r) => ({ ...r, entries: Number(r.entries) }));
}

/** Screen every customer that is not already confirmed (after a list changes). */
export async function rescreenAll() {
  let screened = 0;
  let possible = 0;
  let lastId = 0;
  for (;;) {
    const batch = await Customer.findAll({ where: { id: { [Op.gt]: lastId }, amlStatus: { [Op.ne]: 'CONFIRMED_MATCH' } }, order: [['id', 'ASC']], limit: 500 });
    if (!batch.length) break;
    for (const c of batch) {
      if ((await screenCustomer(c)) === 'POSSIBLE_MATCH') possible += 1;
      screened += 1;
    }
    lastId = batch.at(-1).id;
  }
  return { screened, possibleMatches: possible };
}

/** Compliance decision on a customer's possible match(es). */
export async function reviewMatch(req, customerId, { decision, notes }) {
  return sequelize.transaction(async (transaction) => {
    const c = await Customer.findByPk(customerId, { transaction });
    if (!c) throw notFound('Customer');
    if (c.amlStatus !== 'POSSIBLE_MATCH') throw badRequest('There is no possible match to review for this customer');
    const open = (c.amlMatches ?? []).filter((m) => !m.dismissed);
    if (decision === 'FALSE_POSITIVE') {
      await c.update({ amlStatus: 'CLEAR', amlMatches: (c.amlMatches ?? []).map((m) => ({ ...m, dismissed: true })), amlReviewedBy: req.user.id, amlReviewNotes: notes }, { transaction });
    } else {
      const sanction = open.some((m) => m.kind === 'SANCTION');
      await c.update({
        amlStatus: sanction ? 'CONFIRMED_MATCH' : 'CLEAR',
        isPep: c.isPep || open.some((m) => m.kind === 'PEP'),
        riskRating: 'HIGH',
        status: sanction ? 'BLACKLISTED' : c.status,
        amlMatches: sanction ? c.amlMatches : (c.amlMatches ?? []).map((m) => ({ ...m, dismissed: true, confirmed: !m.dismissed })),
        amlReviewedBy: req.user.id,
        amlReviewNotes: notes,
      }, { transaction });
    }
    await audit(req, 'compliance.match_review', 'Customer', c.id, { decision, notes, matches: open.map((m) => `${m.listName}:${m.reference ?? m.name}`) }, transaction);
    return c;
  });
}
