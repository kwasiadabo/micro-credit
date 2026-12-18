/**
 * Risk and compliance rules shared by the API and the web app: affordability, the credit score,
 * Ghana Card number format and the name matching used for sanctions / PEP screening.
 */
import { FEATURES } from './constants.js';

export const DEFAULT_COMPLIANCE_SETTINGS = Object.freeze({
  maxDtiPct: 50, // all monthly loan repayments may take at most this share of monthly income
  creditCheckFrom: null, // loans of this amount or more (minor units) need a credit bureau check before approval; null = never
  ctrThreshold: 5_000_000, // cash transactions of GH¢50,000 or more are listed for the Financial Intelligence Centre
  // Roles that must use an authenticator app to sign in. Off until an administrator turns it on, so nobody is
  // locked out by an upgrade; recommended: ADMIN, ACCOUNTANT, BRANCH_MANAGER. Anyone may turn it on for themselves.
  twoFactorRoles: [],
  idleTimeoutMinutes: 15, // a session left unused this long ends (0 = never)
  inactiveDisableDays: 90, // staff accounts not used this long are switched off at end of day (0 = never; administrators are only flagged)
  screenOnSave: true, // screen customers against the watchlists when they are created or renamed
  kycBeforeLoan: true, // a loan is approved and paid out only once the customer's KYC is verified (customer due diligence)
  kycReviewMonths: { LOW: 36, MEDIUM: 24, HIGH: 12 }, // periodic KYC review, by risk rating
  consentBeforeLoan: true,
  // Enhanced due diligence: high-risk and politically exposed customers get a loan approved or paid out only once
  // their source of wealth is recorded and a senior officer (compliance managers) has approved the relationship.
  eddBeforeLoan: true, // a loan is approved and paid out only once the customer's data-processing consent and declaration are recorded
  acceptanceBeforePayout: true, // a loan is paid out only once the customer has accepted the key facts and agreement issued to them
  relatedPartyHeadOffice: true, // loans to related parties are approved only by head office (a company-wide approver)
  // Transaction monitoring rules (checked at end of day and on demand). Amounts in minor units.
  monitoring: { windowDays: 7, largeRepaymentPct: 50, largeRepaymentFrom: 200_000, earlyPayoffPct: 25, reversalsPerStaff: 5, sharedPhone: 3, sharedAddress: 3 },
  retentionYears: 6, // customer records are kept this long after the relationship ends (AML Act: at least 5), then anonymised
  // Days to resolve a case, from the day it is received (complaints, bureau disputes, data requests, breaches).
  caseDays: { COMPLAINT: 10, BUREAU_DISPUTE: 10, DATA_REQUEST: 21, DATA_BREACH: 3 },
  // Credit scorecard: points for each factor (they add up to 100), the lowest score for each grade, and the grade
  // below which an approver must give a reason (null = no rule).
  scorecard: { weights: { history: 40, affordability: 25, bureau: 15, identity: 10, savings: 10 }, grades: { A: 80, B: 65, C: 50 }, minGrade: null },
  maxExposure: null, // the most one customer may owe us in loan principal (active, approved and applied for); null = no limit
  recommendationBeforeApproval: false, // a loan officer's recommendation is needed on an individual loan before it is approved
  // Each credit bureau's file layout: { [bureau]: { columns: [{ key, header }], dateFormat, amounts } }; none = standard.
  bureauLayouts: {},
});

export const BUREAU_DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'DD-MM-YYYY', 'YYYYMMDD'];
/** A YYYY-MM-DD date in one of the bureau date formats. */
export function formatBureauDate(iso, format = 'YYYY-MM-DD') {
  if (!iso) return null;
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return { 'YYYY-MM-DD': `${y}-${m}-${d}`, 'DD/MM/YYYY': `${d}/${m}/${y}`, 'DD-MM-YYYY': `${d}-${m}-${y}`, YYYYMMDD: `${y}${m}${d}` }[format] ?? `${y}-${m}-${d}`;
}

export const SCORE_FACTORS = ['history', 'affordability', 'bureau', 'identity', 'savings'];
export const SCORE_FACTOR_LABELS = { history: 'Repayment history', affordability: 'Affordability', bureau: 'Credit bureau', identity: 'Identity', savings: 'Cash collateral' };
/** The loan officer's recommendation on an application. */
export const RECOMMENDATIONS = ['RECOMMEND', 'RECOMMEND_REDUCED', 'NOT_RECOMMENDED'];
export const RECOMMENDATION_LABELS = { RECOMMEND: 'Recommended', RECOMMEND_REDUCED: 'Recommended for a smaller amount', NOT_RECOMMENDED: 'Not recommended' };

/** Economic sector of the customer's business and of each loan (Bank of Ghana sector classification). */
export const BUSINESS_SECTORS = ['AGRICULTURE', 'MINING', 'MANUFACTURING', 'CONSTRUCTION', 'UTILITIES', 'COMMERCE', 'IMPORT_TRADE', 'EXPORT_TRADE', 'TRANSPORT', 'SERVICES', 'MISCELLANEOUS'];
export const SECTOR_LABELS = {
  AGRICULTURE: 'Agriculture, forestry and fishing',
  MINING: 'Mining and quarrying',
  MANUFACTURING: 'Manufacturing',
  CONSTRUCTION: 'Construction',
  UTILITIES: 'Electricity, gas and water',
  COMMERCE: 'Commerce and finance (trading)',
  IMPORT_TRADE: 'Import trade',
  EXPORT_TRADE: 'Export trade',
  TRANSPORT: 'Transport, storage and communication',
  SERVICES: 'Services',
  MISCELLANEOUS: 'Miscellaneous (personal and consumer)',
};

export const EMPLOYMENT_TYPES = ['SELF_EMPLOYED', 'SALARIED', 'CASUAL', 'FARMER', 'RETIRED', 'STUDENT', 'UNEMPLOYED', 'OTHER'];
/** What the customer agrees to. The first two are needed before a loan (consentBeforeLoan). */
export const CONSENT_KINDS = ['DATA_PROCESSING', 'DECLARATION', 'CREDIT_BUREAU', 'SMS'];
export const REQUIRED_CONSENTS = ['DATA_PROCESSING', 'DECLARATION'];
export const CONSENT_LABELS = {
  DATA_PROCESSING: 'Use of personal data (Data Protection Act)',
  DECLARATION: 'Declaration that the information given is true',
  CREDIT_BUREAU: 'Credit bureau checks and reporting',
  SMS: 'Text messages about their account',
};
export const CONSENT_METHODS = ['SIGNED_FORM', 'THUMBPRINT', 'VERBAL', 'ELECTRONIC'];

/** Next periodic KYC review: `from` (YYYY-MM-DD) plus the months for the risk rating. */
export function kycReviewDate(from, riskRating, months = DEFAULT_COMPLIANCE_SETTINGS.kycReviewMonths) {
  const m = months?.[riskRating] ?? DEFAULT_COMPLIANCE_SETTINGS.kycReviewMonths[riskRating] ?? 12;
  const [y, mo, d] = String(from).slice(0, 10).split('-').map(Number);
  const last = new Date(Date.UTC(y, mo - 1 + m + 1, 0)).getUTCDate(); // stay inside the month (31 Jan + 1 → 28/29 Feb)
  return new Date(Date.UTC(y, mo - 1 + m, Math.min(d, last))).toISOString().slice(0, 10);
}

/** High-risk and politically exposed customers need enhanced due diligence. */
export const needsEdd = (c) => !!c && (!!c.isPep || c.riskRating === 'HIGH');

/**
 * Where the customer's KYC stands, worked out from their record:
 *   RESTRICTED       – KYC rejected, on a sanctions list or awaiting a name-match review, blacklisted, ID expired
 *                      or review overdue: no new loans
 *   INCOMPLETE       – not verified yet and the ID, date of birth or address is missing
 *   PENDING          – complete, waiting to be verified
 *   ENHANCED_REVIEW  – verified, but high risk or PEP and enhanced due diligence not approved yet
 *   VERIFIED
 */
export const KYC_STAGES = ['INCOMPLETE', 'PENDING', 'ENHANCED_REVIEW', 'RESTRICTED', 'VERIFIED'];
export const KYC_STAGE_LABELS = { INCOMPLETE: 'Incomplete', PENDING: 'Awaiting verification', ENHANCED_REVIEW: 'Enhanced review', RESTRICTED: 'Restricted', VERIFIED: 'Verified' };
export function kycStage(c, asOf) {
  const t = asOf ?? new Date().toISOString().slice(0, 10);
  if (c.kycStatus === 'REJECTED' || c.status === 'BLACKLISTED' || ['POSSIBLE_MATCH', 'CONFIRMED_MATCH'].includes(c.amlStatus)) return 'RESTRICTED';
  if (c.kycStatus === 'VERIFIED' && ((c.idExpiryDate && String(c.idExpiryDate).slice(0, 10) < t) || (c.kycReviewDue && String(c.kycReviewDue).slice(0, 10) < t))) return 'RESTRICTED';
  if (c.kycStatus !== 'VERIFIED') return !c.idNumber || !c.dateOfBirth || !c.address ? 'INCOMPLETE' : 'PENDING';
  if (needsEdd(c) && !c.eddApprovedAt) return 'ENHANCED_REVIEW';
  return 'VERIFIED';
}

/** The customer's current consents from their consent rows (latest per kind wins). */
export function currentConsents(rows = []) {
  const out = {};
  for (const r of [...rows].sort((a, b) => a.id - b.id)) out[r.kind] = r;
  return out;
}

/** Cases register: kinds, and the categories of each. */
export const CASE_KINDS = ['COMPLAINT', 'BUREAU_DISPUTE', 'DATA_REQUEST', 'DATA_BREACH'];
export const CASE_KIND_LABELS = { COMPLAINT: 'Complaint', BUREAU_DISPUTE: 'Credit bureau dispute', DATA_REQUEST: 'Data protection request', DATA_BREACH: 'Data breach' };
export const CASE_CATEGORIES = {
  COMPLAINT: ['CHARGES_INTEREST', 'REPAYMENT_POSTING', 'LOAN_TERMS', 'STAFF_CONDUCT', 'DEBT_COLLECTION', 'SERVICE_DELAY', 'SAVINGS', 'FRAUD', 'OTHER'],
  BUREAU_DISPUTE: ['WRONG_BALANCE', 'WRONG_STATUS', 'NOT_MINE', 'WRONG_PERSONAL_DETAILS', 'OTHER'],
  DATA_REQUEST: ['ACCESS', 'CORRECTION', 'DELETION', 'OBJECTION', 'OTHER'],
  DATA_BREACH: ['LOST_DEVICE', 'UNAUTHORISED_ACCESS', 'WRONG_RECIPIENT', 'SYSTEM_ATTACK', 'LOST_PAPERS', 'OTHER'],
};
export const CASE_CHANNELS = ['WALK_IN', 'PHONE', 'SMS', 'EMAIL', 'LETTER', 'BUREAU', 'REGULATOR', 'STAFF', 'OTHER'];
export const CASE_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

/** Related parties: insiders, and people close to them. */
export const RELATED_PARTY_TYPES = ['DIRECTOR', 'SHAREHOLDER', 'STAFF', 'DIRECTOR_RELATIVE', 'SHAREHOLDER_RELATIVE', 'STAFF_RELATIVE', 'OTHER'];

export const ACCEPTANCE_METHODS = ['SIGNED', 'THUMBPRINT', 'ELECTRONIC'];

export const MONITORING_RULES = ['STRUCTURING', 'LARGE_REPAYMENT', 'EARLY_PAYOFF', 'FREQUENT_REVERSALS', 'SHARED_PHONE', 'SHARED_ADDRESS'];
export const MONITORING_RULE_LABELS = {
  STRUCTURING: 'Cash split under the reporting threshold',
  LARGE_REPAYMENT: 'Unusually large repayment',
  EARLY_PAYOFF: 'Loan paid off very early',
  FREQUENT_REVERSALS: 'Frequent reversals by one staff member',
  SHARED_PHONE: 'Phone shared by several customers',
  SHARED_ADDRESS: 'Address shared by several customers',
};

export const COLLATERAL_TYPES = ['VEHICLE', 'LAND', 'BUILDING', 'EQUIPMENT', 'STOCK', 'HOUSEHOLD', 'SAVINGS_BOOK', 'OTHER'];
export const BUREAUS = ['XDS', 'HUDSON_PRICE', 'DNB', 'OTHER'];
export const BUREAU_LABELS = { XDS: 'XDS Data Ghana', HUDSON_PRICE: 'Hudson Price Data Solutions', DNB: 'Dun & Bradstreet Ghana', OTHER: 'Other' };
export const BUREAU_RESULTS = ['CLEAR', 'MINOR_ISSUES', 'ADVERSE', 'NO_RECORD'];
export const RECOMMENDED_TWO_FACTOR_ROLES = ['ADMIN', 'ACCOUNTANT', 'BRANCH_MANAGER'];
export const SAVINGS_KINDS = ['SAVINGS', 'FIXED_DEPOSIT', 'SUSU'];
/** The kinds of savings product that can be set up now (susu only while it is switched on). */
export const OFFERED_SAVINGS_KINDS = SAVINGS_KINDS.filter((k) => (k !== 'SUSU' || FEATURES.susu) && (k !== 'FIXED_DEPOSIT' || FEATURES.fixedDeposits));

/** Ghana Card PIN: GHA-123456789-0 (nine digits and a check digit). Returns a message, or null when valid. */
export function ghanaCardProblem(pin) {
  if (!pin) return 'Enter the Ghana Card number';
  return /^GHA-\d{9}-\d$/.test(String(pin).trim().toUpperCase()) ? null : 'A Ghana Card number looks like GHA-123456789-0';
}

/** Average number of instalments in a month, to turn any repayment frequency into a monthly amount. */
const PER_MONTH = { DAILY: 261 / 12, WEEKLY: 52 / 12, BIWEEKLY: 26 / 12, MONTHLY: 1 };
export const monthlyEquivalent = (amount, frequency) => Math.round(amount * (PER_MONTH[frequency] ?? 1));

/**
 * Affordability (all minor units a month): debt-to-income = (other lenders' repayments + this loan's
 * instalment) ÷ income. Disposable = income − living / business expenses − all repayments.
 */
export function affordability({ income, expenses = 0, otherDebts = 0, instalmentMonthly }, maxDtiPct = DEFAULT_COMPLIANCE_SETTINGS.maxDtiPct) {
  if (!income || income <= 0) return { known: false, instalmentMonthly };
  const dtiPct = Math.round(((otherDebts + instalmentMonthly) / income) * 10000) / 100;
  const disposable = income - expenses - otherDebts - instalmentMonthly;
  return { known: true, income, expenses, otherDebts, instalmentMonthly, dtiPct, disposable, maxDtiPct, withinLimit: dtiPct <= maxDtiPct && disposable >= 0 };
}

/**
 * Credit score 0–100 from what the company knows, with the reason for every point:
 *   repayment history 40 · affordability 25 · credit bureau 15 · identity checked 10 · savings 10.
 * history: { loans, instalments, paidLate, worstDpd, writtenOff } over past loans (null = first loan).
 * `card` (Compliance settings → scorecard) changes each factor's points and the grade cut-offs: each factor is
 * worked out on the standard scale above and then scaled to its points.
 */
export function creditScore({ history, dtiPct, bureau, idVerified, kycVerified, savingsRatio = 0 }, card = DEFAULT_COMPLIANCE_SETTINGS.scorecard) {
  const factors = [];
  // Repayment history
  let h;
  let hNote;
  if (!history || !history.instalments) {
    h = 20;
    hNote = 'First loan: no repayment history yet';
  } else if (history.writtenOff) {
    h = 0;
    hNote = 'A previous loan was written off';
  } else {
    const onTime = 1 - history.paidLate / history.instalments;
    h = Math.round(40 * onTime);
    if (history.worstDpd > 90) h = Math.min(h, 10);
    else if (history.worstDpd > 30) h = Math.min(h, 25);
    hNote = `${history.loans} past loan${history.loans === 1 ? '' : 's'}: ${Math.round(onTime * 100)}% of ${history.instalments} instalments on time${history.worstDpd ? `, worst ${history.worstDpd} days late` : ''}`;
  }
  factors.push({ key: 'history', label: 'Repayment history', points: h, max: 40, note: hNote });

  // Affordability
  let a;
  let aNote;
  if (dtiPct == null) {
    a = 8;
    aNote = 'Income not recorded';
  } else {
    a = dtiPct <= 30 ? 25 : dtiPct <= 40 ? 18 : dtiPct <= 50 ? 10 : 0;
    aNote = `Repayments take ${dtiPct}% of income`;
  }
  factors.push({ key: 'affordability', label: 'Affordability', points: a, max: 25, note: aNote });

  // Credit bureau
  const b = { CLEAR: 15, NO_RECORD: 10, MINOR_ISSUES: 7, ADVERSE: 0 }[bureau] ?? 5;
  factors.push({ key: 'bureau', label: 'Credit bureau', points: b, max: 15, note: bureau ? `Latest check: ${bureau.replace('_', ' ').toLowerCase()}` : 'No credit bureau check' });

  // Identity
  const i = (idVerified ? 6 : 0) + (kycVerified ? 4 : 0);
  factors.push({ key: 'identity', label: 'Identity', points: i, max: 10, note: [idVerified ? 'Ghana Card verified' : 'ID not verified', kycVerified ? 'KYC approved' : 'KYC not approved'].join(' · ') });

  // Savings
  const s = savingsRatio >= 0.2 ? 10 : savingsRatio >= 0.1 ? 7 : savingsRatio >= 0.05 ? 4 : 0;
  factors.push({ key: 'savings', label: 'Cash collateral', points: s, max: 10, note: `Collateral equal to ${Math.round(savingsRatio * 100)}% of the loan` });

  const weights = { ...DEFAULT_COMPLIANCE_SETTINGS.scorecard.weights, ...(card?.weights ?? {}) };
  for (const f of factors) {
    const w = Number(weights[f.key]);
    if (Number.isFinite(w) && w !== f.max) {
      f.points = f.max ? Math.round((f.points * w) / f.max) : 0;
      f.max = w;
    }
  }
  const cut = { ...DEFAULT_COMPLIANCE_SETTINGS.scorecard.grades, ...(card?.grades ?? {}) };
  const score = factors.reduce((t, f) => t + f.points, 0);
  const grade = score >= cut.A ? 'A' : score >= cut.B ? 'B' : score >= cut.C ? 'C' : 'D';
  const advice = { A: 'Low risk: suitable for fast-track approval', B: 'Acceptable risk', C: 'Higher risk: check carefully, consider a smaller amount or more security', D: 'High risk: approval not recommended without strong security' }[grade];
  return { score, grade, advice, factors };
}

// ---- Name matching for sanctions / PEP screening ----------------------------------------------------

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'hon', 'rev', 'prof', 'alhaji', 'hajia', 'nana', 'sir', 'madam', 'jr', 'sr']);

/** Lower-case words without accents, punctuation or titles. */
export function nameTokens(name) {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length > 1 && !TITLES.has(t));
}

/** Jaro–Winkler similarity (0–1): tolerant of small spelling differences (Mohammed / Mohamed). */
export function jaroWinkler(a, b) {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (!la || !lb) return 0;
  const range = Math.max(0, Math.floor(Math.max(la, lb) / 2) - 1);
  const ma = new Array(la).fill(false);
  const mb = new Array(lb).fill(false);
  let m = 0;
  for (let i = 0; i < la; i += 1) {
    for (let j = Math.max(0, i - range); j < Math.min(lb, i + range + 1); j += 1) {
      if (!mb[j] && a[i] === b[j]) {
        ma[i] = mb[j] = true;
        m += 1;
        break;
      }
    }
  }
  if (!m) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < la; i += 1) {
    if (!ma[i]) continue;
    while (!mb[k]) k += 1;
    if (a[i] !== b[k]) t += 1;
    k += 1;
  }
  const jaro = (m / la + m / lb + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < 4 && a[p] === b[p]) p += 1;
  return jaro + p * 0.1 * (1 - jaro);
}

/**
 * How closely a customer's name matches a listed name (0–1): the share of the shorter name's words that
 * have a close match (≥ 0.9) in the other, in any order. A single shared word never counts as a match.
 */
export function nameMatchScore(a, b) {
  const x = Array.isArray(a) ? a : nameTokens(a);
  const y = Array.isArray(b) ? b : nameTokens(b);
  if (!x.length || !y.length) return 0;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const used = new Set();
  let total = 0;
  let matched = 0;
  for (const t of short) {
    let best = 0;
    let bestJ = -1;
    long.forEach((u, j) => {
      if (used.has(j)) return;
      const s = jaroWinkler(t, u);
      if (s > best) {
        best = s;
        bestJ = j;
      }
    });
    if (best >= 0.9) {
      used.add(bestJ);
      matched += 1;
      total += best;
    }
  }
  if (matched < Math.min(2, short.length) || (short.length === 1 && long.length > 2)) return 0;
  return Math.round((total / short.length) * 100) / 100;
}

/** A score at or above this is shown to compliance as a possible match. */
export const NAME_MATCH_THRESHOLD = 0.88;
