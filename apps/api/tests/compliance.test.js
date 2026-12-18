/**
 * Regulatory, risk and growth features: reducing-balance products, cost-of-credit disclosure (APR) and the
 * key facts / offer / agreement documents, affordability and credit score, the collateral register,
 * two-step sign-in, KYC / AML screening, credit bureau checks and reporting, and savings products.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { FEATURES } from '@mc/shared';
import { api, as, login } from './helpers.js';
import { dropBills, fakePaystack } from './vendor-cleanup.js';
import { codeAt, currentStep } from '../src/lib/totp.js';

const PASS = 'Comp-pass-2026!';
let admin, manager, officer, cashier, accountantClient;
const accountant = () => accountantClient;
let branchId, flatId, reducingId;
let seq = 0;
const phone = () => `024${String(3000000 + (seq += 1) * 7919).padStart(7, '0')}`;

async function customer(first, extra = {}) {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Comply', gender: 'MALE', phone: phone(), occupation: 'Tailor', ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
}

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'CMP', name: 'Compliance Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Cora Manager', 'c.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Cobby Officer', 'c.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Cleo Cashier', 'c.cashier@test.local', 'CASHIER');
  expect((await admin.post('/users', { mustChangePassword: false, name: 'Ama Accounts', email: 'c.accountant@test.local', role: 'ACCOUNTANT', password: PASS })).status).toBe(201);
  accountantClient = as(await login('c.accountant@test.local', PASS));
  const product = (code, interestMethod, extra = {}) => admin.post('/products', {
    code, name: code, minPrincipal: '100', maxPrincipal: '200000', minInstalments: 1, maxInstalments: 36, frequencies: ['MONTHLY', 'WEEKLY'],
    interestMethod, ratePct: '24', rateBasis: 'PER_ANNUM', requireGuarantor: false, ...extra,
  });
  const f = await product('CMP-FLAT', 'FLAT');
  expect(f.status, JSON.stringify(f.body)).toBe(201);
  flatId = f.body.data.id;
  const rd = await product('CMP-RED', 'REDUCING');
  expect(rd.status, JSON.stringify(rd.body)).toBe(201);
  reducingId = rd.body.data.id;
});

describe('reducing balance and disclosure', () => {
  it('refuses a reducing-balance product with one rate for the whole loan', async () => {
    const r = await admin.post('/products', { code: 'CMP-BAD', name: 'Bad', minPrincipal: '100', maxPrincipal: '1000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], interestMethod: 'REDUCING', ratePct: '20', rateBasis: 'PER_LOAN' });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/Reducing-balance/);
  });

  it('previews a reducing-balance schedule with its APR, cheaper than flat at the same rate', async () => {
    const body = { principal: '12000', instalments: 12, frequency: 'MONTHLY' };
    const red = (await officer.post('/loans/preview-schedule', { ...body, productId: reducingId })).body.data;
    const flat = (await officer.post('/loans/preview-schedule', { ...body, productId: flatId })).body.data;
    expect(red.rows[0].interestDue).toBe(24_000); // 2% of 12,000 in month one
    expect(red.rows.at(-1).interestDue).toBeLessThan(red.rows[0].interestDue);
    expect(red.totals.interest).toBeLessThan(flat.totals.interest);
    expect(red.disclosure.apr).toBeGreaterThan(23);
    expect(red.disclosure.apr).toBeLessThan(25);
    expect(flat.disclosure.apr).toBeGreaterThan(40);
    expect(flat.disclosure.totalCostOfCredit).toBe(flat.totals.costOfCredit + flat.disclosure.processingFee);
  });

  it('a reducing-balance loan is disbursed with the declining schedule, and its documents print', async () => {
    const c = await customer('Kweku');
    const a = await officer.post('/loans', { customerId: c.id, productId: reducingId, principal: '6000', instalments: 6, frequency: 'MONTHLY', purpose: 'Sewing machine' });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const id = a.body.data.id;
    const pre = (await officer.get(`/loans/${id}/disclosure`)).body.data;
    expect(pre.estimated).toBe(true);
    expect(pre.apr).toBeGreaterThan(20);
    for (const kind of ['key-facts', 'offer', 'agreement']) {
      const r = await api().get(`/api/v1/loans/${id}/documents/${kind}`).set('Authorization', officer.token).buffer(true).parse((res, cb) => { const b = []; res.on('data', (x) => b.push(x)); res.on('end', () => cb(null, Buffer.concat(b))); });
      expect(r.status, kind).toBe(200);
      expect(r.headers['content-type']).toBe('application/pdf');
      expect(r.body.subarray(0, 4).toString()).toBe('%PDF');
    }
    expect((await officer.get(`/loans/${id}/documents/other`)).status).toBe(422);
    expect((await manager.post(`/loans/${id}/approve`)).status).toBe(200);
    const d = await cashier.post(`/loans/${id}/disburse`, { method: 'CASH' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    const rows = (await officer.get(`/loans/${id}/schedule`)).body.data;
    expect(rows[0].interestDue).toBe(12_000);
    expect(rows[5].interestDue).toBeLessThan(rows[0].interestDue);
    expect(rows.reduce((s, r) => s + r.principalDue, 0)).toBe(600_000);
    const post = (await officer.get(`/loans/${id}/disclosure`)).body.data;
    expect(post.estimated).toBe(false);
  });
});

describe('affordability and credit score', () => {
  it('scores the application and holds approval above the debt-to-income limit until a reason is given', async () => {
    const c = await customer('Yaa', { monthlyIncome: '1000', monthlyExpenses: '300' });
    const a = await officer.post('/loans', { customerId: c.id, productId: flatId, principal: '6000', instalments: 6, frequency: 'MONTHLY', otherDebts: '100' });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const loan = a.body.data;
    expect(loan.affordability.known).toBe(true);
    expect(loan.affordability.dtiPct).toBeGreaterThan(100); // GH¢1,120 a month on GH¢1,000 income
    expect(loan.affordability.withinLimit).toBe(false);
    expect(loan.creditScore).toBeGreaterThanOrEqual(0);
    expect(loan.scoreDetails.factors).toHaveLength(5);
    const r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('OVER_AFFORDABILITY_LIMIT');
    expect((await manager.post(`/loans/${loan.id}/approve`, { notes: 'Seasonal income: cocoa harvest covers it' })).body.data.status).toBe('APPROVED');
    const s = (await officer.get(`/loans/${loan.id}/assessment`)).body.data;
    expect(s.score.grade).toMatch(/^[ABCD]$/);
  });

  it('needs a recent credit bureau check for larger loans, with the customer\'s consent', async () => {
    expect((await admin.put('/compliance/settings', { creditCheckFrom: '5000' })).status).toBe(200);
    const c = await customer('Kojo');
    const loan = (await officer.post('/loans', { customerId: c.id, productId: flatId, principal: '8000', instalments: 8, frequency: 'MONTHLY' })).body.data;
    const r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.body.error?.code).toBe('CREDIT_CHECK_REQUIRED');
    expect((await officer.post(`/compliance/customers/${c.id}/credit-checks`, { bureau: 'XDS', consentGiven: false, result: 'CLEAR' })).status).toBe(400);
    const ck = await officer.post(`/compliance/customers/${c.id}/credit-checks`, { bureau: 'XDS', consentGiven: true, result: 'CLEAR', bureauScore: 680, activeLoans: 1, monthlyRepayments: '150', loanId: loan.id });
    expect(ck.status, JSON.stringify(ck.body)).toBe(201);
    const ok = await manager.post(`/loans/${loan.id}/approve`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.scoreDetails.creditCheck.result).toBe('CLEAR');
    expect(ok.body.data.affordability.otherLenders).toBe(15_000);
    expect((await officer.get(`/compliance/customers/${c.id}/credit-checks`)).body.data).toHaveLength(1);
    await admin.put('/compliance/settings', { creditCheckFrom: null });
  });
});

describe('collateral register and guarantor exposure', () => {
  it('records collateral, shows coverage and releases it only with a reason while the loan runs', async () => {
    const c = await customer('Ekow');
    const loan = (await officer.post('/loans', { customerId: c.id, productId: flatId, principal: '5000', instalments: 5, frequency: 'MONTHLY' })).body.data;
    expect((await officer.post('/compliance/collateral', { customerId: c.id, loanId: loan.id, type: 'VEHICLE', description: 'Toyota Corolla 2012', identifier: 'GR 1234-20', documentsHeld: 'Original DVLA registration', storageLocation: 'Branch safe', marketValue: '30000', forcedSaleValue: '40000' })).status).toBe(400);
    const add = await officer.post('/compliance/collateral', { customerId: c.id, loanId: loan.id, type: 'VEHICLE', description: 'Toyota Corolla 2012', identifier: 'GR 1234-20', documentsHeld: 'Original DVLA registration', storageLocation: 'Branch safe', marketValue: '30000', forcedSaleValue: '20000' });
    expect(add.status, JSON.stringify(add.body)).toBe(201);
    expect(add.body.data.collateralNo).toMatch(/^COL\d{6}$/);
    const sec = (await officer.get(`/compliance/loans/${loan.id}/security`)).body.data;
    expect(sec.forcedSaleValue).toBe(2_000_000);
    expect(sec.coveragePct).toBe(400);
    await manager.post(`/loans/${loan.id}/approve`);
    expect((await officer.post(`/compliance/collateral/${add.body.data.id}/close`, { action: 'RELEASE' })).status).toBe(403);
    expect((await manager.post(`/compliance/collateral/${add.body.data.id}/close`, { action: 'RELEASE' })).body.error.code).toBe('LOAN_RUNNING');
    const rel = await manager.post(`/compliance/collateral/${add.body.data.id}/close`, { action: 'RELEASE', notes: 'Replaced by a land title, see COL file' });
    expect(rel.body.data.status).toBe('RELEASED');
    expect((await officer.get(`/compliance/collateral?customerId=${c.id}`)).body.data).toHaveLength(1);
  });

  it('adds up everything a guarantor stands behind', async () => {
    const gPhone = '0209990001';
    let loanId;
    for (const n of ['Akua', 'Esi']) {
      const c = (await officer.post('/customers', { branchId, firstName: n, lastName: 'Guaranteed', phone: phone(), guarantors: [{ name: 'Nana Guarantor', phone: gPhone }] })).body.data;
      const full = (await officer.get(`/customers/${c.id}`)).body.data;
      const l = await officer.post('/loans', { customerId: c.id, productId: flatId, principal: '1000', instalments: 4, frequency: 'MONTHLY', guarantorId: full.guarantors[0].id });
      expect(l.status).toBe(201);
      loanId = l.body.data.id;
    }
    // Shown with a loan's security: everything its guarantor stands behind.
    const e = (await officer.get(`/compliance/loans/${loanId}/security`)).body.data.guarantor.exposure;
    expect(e.guaranteed).toHaveLength(2);
    expect(e.guaranteedTotal).toBe(200_000);
  });
});

describe('KYC and anti-money laundering', () => {
  it('one person, one record: a Ghana Card already registered is refused; a phone already in use is asked first', async () => {
    const first = await customer('Dede', { idNumber: 'GHA-555000111-2', phone: '0207001122', altPhone: '0547001122' });
    // Same Ghana Card (any case), on a new customer or on an edit: refused, naming the customer.
    const dup = await officer.post('/customers', { branchId, firstName: 'Dede', lastName: 'Again', phone: phone(), idNumber: 'gha-555000111-2' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'DUPLICATE_ID', details: { customer: { id: first.id, customerNo: first.customerNo } } });
    expect(dup.body.error.message).toMatch(/Ghana Card GHA-555000111-2 is already registered to Dede Comply/);
    expect((await officer.post('/customers', { branchId, firstName: 'Dede', lastName: 'Again', phone: phone(), idNumber: 'GHA-555000111-2', confirmDuplicate: true })).status, 'confirming does not get round it').toBe(409);
    const other = await customer('Esi', { idNumber: 'GHA-555000111-3' });
    expect((await officer.put(`/customers/${other.id}`, { idNumber: 'GHA-555000111-2' })).body.error.code).toBe('DUPLICATE_ID');
    expect((await officer.put(`/customers/${first.id}`, { idNumber: 'GHA-555000111-2', occupation: 'Baker' })).status, 'its own number is fine').toBe(200);

    // Same phone, however typed, as phone or alternative phone: asked, then saved when confirmed.
    for (const p of ['+233 20 700 1122', '233547001122', '020-700-1122']) {
      const r = await officer.post('/customers', { branchId, firstName: 'Kafui', lastName: 'Share', phone: p });
      expect(r.status, p).toBe(409);
      expect(r.body.error).toMatchObject({ code: 'POSSIBLE_DUPLICATE', details: { customers: [{ id: first.id }], dialog: { yes: 'Save anyway' } } });
    }
    const alt = await officer.post('/customers', { branchId, firstName: 'Kafui', lastName: 'Share', phone: phone(), altPhone: '0207001122' });
    expect(alt.body.error.code).toBe('POSSIBLE_DUPLICATE');
    const ok = await officer.post('/customers', { branchId, firstName: 'Kafui', lastName: 'Share', phone: '0207001122', confirmDuplicate: true });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    // An edit that doesn't change the phone isn't asked again.
    expect((await officer.put(`/customers/${ok.body.data.id}`, { occupation: 'Seamstress' })).status).toBe(200);
    expect((await officer.put(`/customers/${other.id}`, { phone: '0547001122' })).body.error.code).toBe('POSSIBLE_DUPLICATE');
  });

  it('checks the Ghana Card format and records the verification by someone else', async () => {
    expect((await officer.post('/customers', { branchId, firstName: 'Bad', lastName: 'Card', phone: phone(), idType: 'GHANA_CARD', idNumber: 'GHA-12' })).status).toBe(400);
    const c = await customer('Afia', { idNumber: 'gha-987654321-5' });
    expect(c.idNumber).toBe('GHA-987654321-5');
    expect((await officer.post(`/compliance/customers/${c.id}/verify-id`, { method: 'IN_PERSON', result: 'MATCH' })).status).toBe(403);
    const v = await manager.post(`/compliance/customers/${c.id}/verify-id`, { method: 'NIA_VERIFIER', result: 'MATCH', reference: 'NIA-REF-1' });
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    expect(v.body.data.idVerifiedAt).toBeTruthy();
    // Changing the number clears the verification
    const u = await officer.put(`/customers/${c.id}`, { idNumber: 'GHA-987654321-6' });
    expect(u.body.data.idVerifiedAt).toBeNull();
  });

  it('screens names against an uploaded list and stops loans until compliance decides', async () => {
    const csv = 'Name,Aliases,Date of birth,Country,Reference,Type\nViktor Sanctionov,Victor Sanktionov,1970-02-01,Nowhere,UN-001,\nHonourable Kwabena Politic,,,Ghana,PEP-7,PEP\n';
    const up = await api().post('/api/v1/compliance/watchlists').set('Authorization', admin.token).field('listName', 'UN TEST').field('kind', 'SANCTION').attach('file', Buffer.from(csv), 'list.csv');
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.data).toMatchObject({ saved: true, entries: 2 });
    expect((await officer.post('/compliance/watchlists', {})).status).toBe(403);

    const hit = await customer('Victor', { lastName: 'Sanctionov' });
    expect((await admin.get(`/customers/${hit.id}`)).body.data.amlStatus).toBe('POSSIBLE_MATCH');
    const app = await officer.post('/loans', { customerId: hit.id, productId: flatId, principal: '1000', instalments: 2, frequency: 'MONTHLY' });
    expect(app.body.error?.code).toBe('COMPLIANCE_REVIEW');
    expect((await admin.get('/compliance/review-queue')).body.data.map((c) => c.id)).toContain(hit.id);
    const r = await admin.post(`/compliance/customers/${hit.id}/review-match`, { decision: 'CONFIRMED', notes: 'Same date of birth as the UN listing' });
    expect(r.body.data).toMatchObject({ amlStatus: 'CONFIRMED_MATCH', status: 'BLACKLISTED', riskRating: 'HIGH' });

    const pep = await customer('Kwabena', { lastName: 'Politic' });
    expect((await admin.get(`/customers/${pep.id}`)).body.data.amlStatus).toBe('POSSIBLE_MATCH');
    const p = await admin.post(`/compliance/customers/${pep.id}/review-match`, { decision: 'CONFIRMED', notes: 'Is the district chief executive' });
    expect(p.body.data).toMatchObject({ amlStatus: 'CLEAR', isPep: true, riskRating: 'HIGH', status: 'ACTIVE' });

    const clean = await customer('Abena', { lastName: 'Ordinary' });
    expect((await admin.get(`/customers/${clean.id}`)).body.data.amlStatus).toBe('CLEAR');
    expect((await admin.get('/compliance/watchlists')).body.data.lists).toEqual([expect.objectContaining({ listName: 'UN TEST', entries: 1 }), expect.objectContaining({ listName: 'UN TEST', entries: 1 })]);
    expect((await api().delete('/api/v1/compliance/watchlists/UN%20TEST').set('Authorization', admin.token)).body.data.removed).toBe(2);
  });

  it('suspicious reports are seen only by compliance; large cash is listed for the FIC', async () => {
    const c = await customer('Kwesi');
    const s = await cashier.post('/compliance/suspicious', { customerId: c.id, grounds: 'Paid a large loan off in cash with no known source of income' });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(s.body.data).toEqual({ id: expect.any(Number), reportNo: expect.stringMatching(/^STR/) });
    expect((await manager.get('/compliance/suspicious')).status).toBe(403);
    const list = (await admin.get('/compliance/suspicious')).body.data;
    expect(list[0].reportNo).toBe(s.body.data.reportNo);
    expect((await admin.put(`/compliance/suspicious/${s.body.data.id}`, { status: 'SUBMITTED', decision: 'Reported to FIC' })).status).toBe(400);
    expect((await admin.put(`/compliance/suspicious/${s.body.data.id}`, { status: 'SUBMITTED', decision: 'Reported to FIC', ficReference: 'FIC/2026/123' })).body.data.status).toBe('SUBMITTED');

    await admin.put('/compliance/settings', { ctrThreshold: '1500' });
    const acct = (await officer.post('/accounts', { customerId: c.id, type: 'SAVINGS' })).body.data;
    await cashier.post(`/accounts/${acct.id}/deposit`, { amount: '1000' });
    await cashier.post(`/accounts/${acct.id}/deposit`, { amount: '900' });
    const T = new Date().toISOString().slice(0, 10);
    const ctr = (await admin.get(`/compliance/cash-transactions?from=2026-01-01&to=2099-12-31`)).body.data;
    const row = ctr.rows.find((r) => r.customerId === c.id);
    expect(row).toMatchObject({ amount: 190_000, count: 2, basis: '2 transactions combined', direction: 'Cash in' });
    const x = await api().get('/api/v1/compliance/cash-transactions?from=2026-01-01&to=2099-12-31&format=xlsx').set('Authorization', admin.token);
    expect(x.status).toBe(200);
    await admin.put('/compliance/settings', { ctrThreshold: '50000' });
    expect(T).toBeTruthy();
  });

  it('produces the monthly credit bureau file', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const r = (await admin.get(`/compliance/bureau-file?month=${month}`)).body.data;
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows[0]).toHaveProperty('classification');
    const csv = await api().get(`/api/v1/compliance/bureau-file?month=${month}&format=csv`).set('Authorization', admin.token);
    expect(csv.status).toBe(200);
    expect(csv.text.split('\r\n')[0]).toMatch(/^﻿?Reporting month,Customer number,Surname/);
    expect((await officer.get(`/compliance/bureau-file?month=${month}`)).status).toBe(403);
  });

  it('gives each bureau its own columns, headings, dates and amounts', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const std = (await admin.get(`/compliance/bureau-file?month=${month}&bureau=XDS`)).body.data;
    expect(std).toMatchObject({ layout: null });
    expect(std.columns.length).toBe(std.standardColumns.length);
    expect((await admin.put('/compliance/bureau-layouts/XDS', { columns: [{ key: 'nope', header: 'X' }] })).status).toBe(422);
    const put = await admin.put('/compliance/bureau-layouts/XDS', { columns: [{ key: 'loanNo', header: 'ACCOUNT_NO' }, { key: 'idNumber', header: 'NATIONAL_ID' }, { key: 'disbursementDate', header: 'DATE_OPENED' }, { key: 'outstanding', header: 'CUR_BAL' }], dateFormat: 'DD/MM/YYYY', amounts: 'PESEWAS' });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const r = (await admin.get(`/compliance/bureau-file?month=${month}&bureau=XDS`)).body.data;
    expect(r.columns.map((c) => c.label)).toEqual(['ACCOUNT_NO', 'NATIONAL_ID', 'DATE_OPENED', 'CUR_BAL']);
    expect(Object.keys(r.rows[0])).toEqual(['loanNo', 'idNumber', 'disbursementDate', 'outstanding']);
    expect(r.rows[0].disbursementDate).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    const csv = await api().get(`/api/v1/compliance/bureau-file?month=${month}&bureau=XDS&format=csv`).set('Authorization', admin.token);
    const [head, first] = csv.text.replace(/^\uFEFF/, '').split('\r\n');
    expect(head).toBe('ACCOUNT_NO,NATIONAL_ID,DATE_OPENED,CUR_BAL');
    expect(first.split(',')[3]).toMatch(/^\d+$/); // pesewas, no decimal point
    // Other bureaus keep the standard layout; a reset brings XDS back to it.
    expect((await admin.get(`/compliance/bureau-file?month=${month}&bureau=DNB`)).body.data.columns.length).toBe(std.standardColumns.length);
    await admin.put('/compliance/bureau-layouts/XDS', { columns: null });
    expect((await admin.get(`/compliance/bureau-file?month=${month}&bureau=XDS`)).body.data.layout).toBeNull();
  });
});

describe('two-step sign-in', () => {
  const signIn = (email, password) => api().post('/api/v1/auth/login').send({ username: email, password });
  const raw = (path, body, token) => { const r = api().post(`/api/v1${path}`); if (token) r.set('Authorization', token); return r.send(body); };

  it('a user turns it on with an authenticator app, then needs a code to sign in', async () => {
    const email = 'c.twostep@test.local';
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Tess Twostep', email, role: 'CASHIER', branchId, password: PASS })).status).toBe(201);
    const t = as(await login(email, PASS));
    const [setup, twin] = await Promise.all([raw('/auth/mfa/setup', {}, t.token), raw('/auth/mfa/setup', {}, t.token)]);
    expect(twin.body.data.secret).toBe(setup.body.data.secret); // simultaneous requests get the same secret
    expect(setup.status, JSON.stringify(setup.body)).toBe(200);
    expect(setup.body.data.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const secret = setup.body.data.secret.replace(/ /g, '');
    expect((await raw('/auth/mfa/enable', { code: '000000' }, t.token)).status).toBe(400); // signed in: not signed out for a typo
    expect((await raw('/auth/mfa/setup', {}, t.token)).body.data.secret).toBe(setup.body.data.secret); // same pending secret
    const en = await raw('/auth/mfa/enable', { code: codeAt(secret, currentStep()) }, t.token);
    expect(en.status, JSON.stringify(en.body)).toBe(200);
    expect(en.body.data.recoveryCodes).toHaveLength(8);
    expect((await t.get('/auth/me')).body.data.totpEnabled).toBe(true);
    expect(JSON.stringify((await t.get('/auth/me')).body)).not.toMatch(/totpSecret|recoveryCodes|passwordHash/);

    const first = await signIn(email, PASS);
    expect(first.body.data).toEqual({ mfa: 'VERIFY', mfaToken: expect.any(String) });
    // The ticket is not a session
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${first.body.data.mfaToken}`)).status).toBe(401);
    const code = codeAt(secret, currentStep() + 1);
    const ok1 = await raw('/auth/mfa/verify', { mfaToken: first.body.data.mfaToken, code });
    expect(ok1.status, JSON.stringify(ok1.body)).toBe(200);
    expect(ok1.body.data.token).toBeTruthy();
    // The same code can't be used twice
    const again = await signIn(email, PASS);
    expect((await raw('/auth/mfa/verify', { mfaToken: again.body.data.mfaToken, code })).status).toBe(401);
    // A recovery code works once
    const rc = en.body.data.recoveryCodes[0];
    const viaRc = await raw('/auth/mfa/verify', { mfaToken: again.body.data.mfaToken, code: rc });
    expect(viaRc.body.data).toMatchObject({ usedRecovery: true, recoveryCodesLeft: 7 });
    const third = await signIn(email, PASS);
    expect((await raw('/auth/mfa/verify', { mfaToken: third.body.data.mfaToken, code: rc })).status).toBe(401);

    // An administrator resets it (lost phone); the user signs in with the password alone again
    const users = (await admin.get('/users')).body.data;
    const u = users.find((x) => x.email === email);
    expect((await raw(`/users/${u.id}/reset-two-step`, {}, admin.token)).status).toBe(200);
    expect((await signIn(email, PASS)).body.data.token).toBeTruthy();
  });

  it('roles that must use it are taken through the set-up at sign-in', async () => {
    const email = 'c.mustenrol@test.local';
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Mo Mustenrol', email, role: 'ACCOUNTANT', password: PASS })).status).toBe(201);
    expect((await admin.put('/compliance/settings', { twoFactorRoles: ['ACCOUNTANT'] })).status).toBe(200);
    try {
      const first = await signIn(email, PASS);
      expect(first.body.data.mfa).toBe('ENROL');
      const ticket = first.body.data.mfaToken;
      const setup = await raw('/auth/mfa/setup', { mfaToken: ticket });
      const secret = setup.body.data.secret.replace(/ /g, '');
      const en = await raw('/auth/mfa/enable', { mfaToken: ticket, code: codeAt(secret, currentStep()) });
      expect(en.status, JSON.stringify(en.body)).toBe(200);
      expect(en.body.data.token).toBeTruthy();
      expect(en.body.data.recoveryCodes).toHaveLength(8);
      expect(en.body.data.user.mfaRequired).toBe(true);
      // It can't be switched off by the user while the role requires it
      const tok = `Bearer ${en.body.data.token}`;
      expect((await raw('/auth/mfa/disable', { password: PASS, code: codeAt(secret, currentStep() + 1) }, tok)).status).toBe(403);
    } finally {
      await admin.put('/compliance/settings', { twoFactorRoles: [] });
    }
  });
});

describe('savings products, fixed deposits and susu', () => {
  let saver;
  it('pays monthly interest on the lowest balance, once per month', async () => {
    const p = await admin.post('/savings/products', { code: 'SAV5', name: 'Smart Savings', kind: 'SAVINGS', ratePct: 12, minBalance: '50' });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    saver = await customer('Saver');
    const acct = await officer.post('/accounts', { customerId: saver.id, type: 'SAVINGS', savingsProductId: p.body.data.id });
    expect(acct.status, JSON.stringify(acct.body)).toBe(201);
    await cashier.post(`/accounts/${acct.body.data.id}/deposit`, { amount: '1000' });
    expect((await cashier.post(`/accounts/${acct.body.data.id}/withdraw`, { amount: '960' })).body.error.message).toMatch(/minimum balance/);
    // Interest only for a month that is over
    const thisMonth = new Date().toISOString().slice(0, 7);
    expect((await admin.post('/savings/interest', { period: thisMonth })).status).toBe(400);
    // Pretend the account existed last month by back-dating its opening and transactions
    const { Account, AccountTransaction } = await import('../src/models/index.js');
    const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
    const last = d.toISOString().slice(0, 7);
    await Account.update({ openedDate: `${last}-01` }, { where: { id: acct.body.data.id } });
    await AccountTransaction.update({ txnDate: `${last}-05` }, { where: { accountId: acct.body.data.id } });
    // Opened on the 1st, deposit on the 5th: the balance was 0 for four days → no interest.
    expect((await admin.get(`/savings/interest/preview?period=${last}`)).body.data.lines.find((l) => l.accountId === acct.body.data.id)).toBeUndefined();
    await AccountTransaction.update({ txnDate: `${last}-01` }, { where: { accountId: acct.body.data.id } });
    const pre2 = (await admin.get(`/savings/interest/preview?period=${last}`)).body.data;
    expect(pre2.lines.find((l) => l.accountId === acct.body.data.id)).toMatchObject({ lowestBalance: 100_000, interest: 1_000 }); // 1,000 × 12% ÷ 12
    const run = await admin.post('/savings/interest', { period: last });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    expect((await admin.post('/savings/interest', { period: last })).status).toBe(409);
    expect((await Account.findByPk(acct.body.data.id)).balance).toBe(101_000);
  });

  it.runIf(!FEATURES.fixedDeposits)('fixed deposits are switched off: no new products or deposits', async () => {
    expect((await admin.post('/savings/products', { code: 'FDX', name: 'Fixed Deposit X', kind: 'FIXED_DEPOSIT', ratePct: 20, terms: '3,6' })).status).toBe(422);
    expect((await admin.get('/savings/products')).body.data.some((p) => p.kind === 'FIXED_DEPOSIT')).toBe(false);
    const refused = await cashier.post('/savings/fixed-deposits', { customerId: saver.id, productId: 1, amount: '600', termMonths: 6, fundedFrom: 'CASH' });
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toMatch(/no longer offered/);
  });

  it.skipIf(!FEATURES.fixedDeposits)('opens a fixed deposit from savings and pays it out early with the break penalty', async () => {
    const p = await admin.post('/savings/products', { code: 'FD', name: 'Fixed Deposit', kind: 'FIXED_DEPOSIT', ratePct: 20, minBalance: '500', terms: '3, 6,12', breakPenaltyPct: 50 });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(p.body.data.terms).toBe('3,6,12');
    expect((await cashier.post('/savings/fixed-deposits', { customerId: saver.id, productId: p.body.data.id, amount: '600', termMonths: 9, fundedFrom: 'CASH' })).status).toBe(400);
    const fd = await cashier.post('/savings/fixed-deposits', { customerId: saver.id, productId: p.body.data.id, amount: '600', termMonths: 6, fundedFrom: 'CASH' });
    expect(fd.status, JSON.stringify(fd.body)).toBe(201);
    expect(fd.body.data.depositNo).toMatch(/^FD\d{7}$/);
    expect(fd.body.data.interestAtMaturity).toBeGreaterThan(5_800); // ≈ 600 × 20% × ½ year
    expect(fd.body.data.interestAtMaturity).toBeLessThan(6_100);
    const q = (await officer.get(`/savings/fixed-deposits/${fd.body.data.id}/quote`)).body.data;
    expect(q).toMatchObject({ matured: false, earned: 0, interest: 0, total: 60_000 });
    const closed = await cashier.post(`/savings/fixed-deposits/${fd.body.data.id}/close`, { paidTo: 'SAVINGS' });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(closed.body.data.deposit.status).toBe('BROKEN');
    expect((await cashier.post(`/savings/fixed-deposits/${fd.body.data.id}/close`, { paidTo: 'SAVINGS' })).status).toBe(409);
  });

  it.skipIf(!FEATURES.susu)('collects susu every day and keeps one day as commission at the end of the cycle', async () => {
    const p = await admin.post('/savings/products', { code: 'SUSU', name: 'Daily Susu', kind: 'SUSU', susuCycleDays: 31, susuCommissionDays: 1 });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const c = await customer('Susu');
    expect((await officer.post('/accounts', { customerId: c.id, type: 'SUSU', savingsProductId: p.body.data.id })).status).toBe(400);
    const a = await officer.post('/accounts', { customerId: c.id, type: 'SUSU', savingsProductId: p.body.data.id, susuDailyAmount: '20' });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.data.accountNo).toMatch(/^SU/);
    const sheet = (await officer.get('/savings/susu/sheet')).body.data;
    expect(sheet.find((s) => s.id === a.body.data.id)).toMatchObject({ dailyAmount: 2_000, cycleDay: 1, cycleDays: 31, product: 'Daily Susu' });
    const col = await officer.post('/savings/susu/collect', { clientRef: 'agent-1-day-1', items: [{ accountId: a.body.data.id, amount: '20' }] });
    expect(col.status, JSON.stringify(col.body)).toBe(201);
    const again = await officer.post('/savings/susu/collect', { clientRef: 'agent-1-day-1', items: [{ accountId: a.body.data.id, amount: '20' }] });
    expect(again.body.data[0].duplicate).toBe(true);
    // Move the cycle back so it has ended, then run the commission
    const { Account, AccountTransaction } = await import('../src/models/index.js');
    const start = new Date(Date.now() - 32 * 86_400_000).toISOString().slice(0, 10);
    await Account.update({ susuCycleStart: start, openedDate: start }, { where: { id: a.body.data.id } });
    await AccountTransaction.update({ txnDate: start }, { where: { accountId: a.body.data.id } });
    await officer.post('/savings/susu/collect', { items: [{ accountId: a.body.data.id, amount: '20' }] });
    const { susuCommission } = await import('../src/modules/savings/savings.service.js');
    const r = await susuCommission(new Date().toISOString().slice(0, 10));
    expect(r.lines.find((l) => l.accountId === a.body.data.id)).toMatchObject({ commission: 2_000 });
    const acct = (await Account.findByPk(a.body.data.id)).get({ plain: true });
    expect(acct.balance).toBe(2_000); // 2 × 20 contributed, 20 commission
    expect(acct.susuCycleStart > start).toBe(true);
    expect((await officer.post('/savings/products', { code: 'X', name: 'Nope', kind: 'SAVINGS' })).status).toBe(403);
  });
});

describe('the SikaDesk plan and the vendor bill', () => {
  it('charges no software fee on loans and bills the price band for the active loans monthly', async () => {
    const { vendorDaily, raiseInvoice, invoiceDetail } = await import('../src/modules/vendor/vendor.service.js');
    const { activeLoansNow } = await import('../src/modules/vendor/plan.js');
    const { bandFor } = await import('@mc/shared');
    const { GlAccount, Journal, JournalLine, SmsMessage, VendorInvoice, VendorPayment } = await import('../src/models/index.js');
    const env = (await import('../src/config/env.js')).default;
    const like = (await import('sequelize')).Op.like;
    const period = new Date().toISOString().slice(0, 7);
    try {
      // Applicants pay only the registration fee (and collateral): no software fee.
      expect((await admin.put('/calendar/settings', { registrationFee: '25' })).status).toBe(200);
      expect((await admin.get('/calendar/settings')).body.data).not.toHaveProperty('softwareSupportFee');
      const c = await customer('Vendorfee');
      const loan = (await officer.post('/loans', { customerId: c.id, productId: flatId, principal: '1000', instalments: 2, frequency: 'MONTHLY' })).body.data;
      expect(loan.upfront).toMatchObject({ required: true, registrationFee: 2_500, supportFee: 0, fee: 2_500, total: 2_500 });
      const paid = await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' });
      expect(paid.status, JSON.stringify(paid.body)).toBe(201);
      expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);

      // This month so far: the band for today's active loans.
      const active = await activeLoansNow();
      const band = bandFor(active);
      const status0 = (await admin.get('/vendor')).body.data;
      expect(status0.vendor).not.toHaveProperty('feePerLoan');
      expect(status0.thisMonth).toMatchObject({ period, activeLoans: active, band: { code: band.code }, listFee: band.fee, discount: 0, fee: band.fee });
      // Branch managers and administrators see what is owed this month (amounts only); loan officers don't.
      const due0 = (await manager.get('/vendor/due')).body.data;
      expect(due0.thisMonth).toMatchObject({ period, activeLoans: active, band: { code: band.code }, fee: band.fee });
      expect(due0.vendor).toMatchObject({ name: 'Variable-X Solutions', momoNumber: '0500008001' });
      expect((await officer.get('/vendor/due')).status).toBe(403);

      // On the 1st of next month the bill is raised and the administrators are reminded by text.
      const d = new Date(`${period}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1);
      const first = d.toISOString().slice(0, 10);
      expect((await admin.post('/users', { mustChangePassword: false, name: 'Phone Admin', email: 'c.phoneadmin@test.local', role: 'ADMIN', phone: '0241112233', password: PASS })).status).toBe(201);
      await dropBills({ period });
      const inv = await vendorDaily(first);
      expect(inv).toMatchObject({ period, status: 'DUE', activeLoans: active, band: band.code, planListFee: band.fee, planDiscount: 0, planFee: band.fee, textsIncluded: band.texts });
      expect(inv.amount).toBe(band.fee + inv.textsAmount);
      expect(inv.dueDate).toBe(`${first.slice(0, 7)}-12`);
      const reminders = () => SmsMessage.count({ where: { event: 'VENDOR_BILL', phone: { [like]: '%241112233' } } });
      expect(await reminders()).toBe(1);
      await vendorDaily(first); // same day again: no second reminder
      expect(await reminders()).toBe(1);
      const sms = await SmsMessage.findOne({ where: { event: 'VENDOR_BILL', phone: { [like]: '%241112233' } } });
      expect(sms.body).toContain(`invoice VX-${period.replace('-', '')}`);
      expect(sms.body).toContain(`(${active} active loans)`);

      // The invoice: one plan line, no loans list.
      const detail = await invoiceDetail(inv.id);
      expect(detail).toMatchObject({ invoiceNo: `VX-${period.replace('-', '')}`, vendor: { name: 'Variable-X Solutions', momoNumber: '0500008001' } });
      expect(detail.lines[0]).toMatchObject({ plan: true, band: { code: band.code }, activeLoans: active, amount: band.fee });
      expect(detail.bill).toMatchObject({ planBand: { code: band.code }, fees: 0, feeEach: null });
      const pdf = await admin.get(`/vendor/bills/${inv.id}/invoice`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect((await manager.get(`/vendor/bills/${inv.id}/invoice`)).status).toBe(403);

      // An agreed discount shows as its own line.
      env.PLAN_DISCOUNT_PCT = 10;
      await dropBills({ period });
      const disc = await raiseInvoice(period);
      expect(disc).toMatchObject({ planListFee: band.fee, planDiscount: Math.round(band.fee / 10), planFee: band.fee - Math.round(band.fee / 10) });
      expect((await invoiceDetail(disc.id)).lines[1]).toMatchObject({ discount: true, amount: -Math.round(band.fee / 10) });

      const status = (await admin.get('/vendor')).body.data;
      expect(status.open.find((b) => b.period === period)).toMatchObject({ totalDue: disc.amount, overdue: false });
      const due = (await manager.get('/vendor/due')).body.data;
      expect(due.open.find((b) => b.period === period)).toMatchObject({ invoiceNo: `VX-${period.replace('-', '')}`, totalDue: disc.amount, overdue: false });
      expect(due.owing).toBeGreaterThanOrEqual(disc.amount);
      expect(due.open[0]).not.toHaveProperty('momoReference');
      expect((await manager.get('/vendor')).status).toBe(403);
      expect((await accountant().get('/vendor')).status).toBe(200);
      // Paid through Paystack, Variable-X's account; off until it is set up.
      expect((await accountant().post(`/vendor/bills/${disc.id}/paystack`)).status).toBe(403);
      expect((await admin.post(`/vendor/bills/${disc.id}/paystack`)).body.error.code).toBe('PAYSTACK_OFF');
      Object.assign(env, { PAYSTACK_SECRET_KEY: 'sk_test_0123456789abcdef', PAYSTACK_CHARGE_PCT: 1.95, VENDOR_ALERT_PHONE: '0241119999' });
      const ps = await fakePaystack();
      // Paystack needs a real email for its receipt: not a sign-in like admin@company.local.
      if (!(await admin.get('/calendar/settings')).body.data?.email) {
        const noEmail = await admin.post(`/vendor/bills/${disc.id}/paystack`);
        expect(noEmail.status).toBe(400);
        expect(noEmail.body.error.message).toMatch(/company email under Settings/);
        expect(ps.started).toHaveLength(0);
      }
      env.PAYSTACK_EMAIL = 'accounts@company.com';
      expect((await admin.get('/vendor')).body.data.vendor).toMatchObject({ paystack: true, chargePct: 1.95 });
      const start = async () => {
        const r = await admin.post(`/vendor/bills/${disc.id}/paystack`);
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        return r.body.data;
      };
      const check = (reference) => admin.post('/vendor/payments/check', { reference });

      // Started: Paystack's charge on top, so that the vendor receives the whole bill.
      const gross = Math.ceil(disc.amount / (1 - 0.0195));
      const s0 = await start();
      expect(s0).toMatchObject({ billAmount: disc.amount, penalty: 0, charge: gross - disc.amount, amount: gross, checkoutUrl: `https://checkout.paystack.test/${s0.reference}` });
      expect(s0.reference).toMatch(new RegExp(`^VXP-${disc.id}-[0-9a-f]{12}$`));
      expect(ps.started.at(-1)).toMatchObject({ amount: gross, email: 'accounts@company.com', callbackUrl: expect.stringMatching(/\/admin\/vendor$/), metadata: { invoiceNo: `VX-${period.replace('-', '')}` } });
      // Not paid yet: the bill stays due. Not paid in 2 days: the daily run marks the payment abandoned.
      expect((await check(s0.reference)).body.data).toMatchObject({ status: 'STARTED', paystackStatus: 'ongoing', bill: { status: 'DUE' } });
      expect((await check(`VXP-${disc.id}-000000000000`)).status).toBe(404);
      expect((await check('not-ours')).status).toBe(422);
      await VendorPayment.update({ createdAt: new Date(Date.now() - 3 * 86_400_000) }, { where: { reference: s0.reference }, silent: true });
      const { checkStartedPayments } = await import('../src/modules/vendor/vendor.service.js');
      await checkStartedPayments(); // every minute: only payments started in the last hour
      expect((await VendorPayment.findOne({ where: { reference: s0.reference } })).status).toBe('STARTED');
      await checkStartedPayments({ daily: true });
      expect((await VendorPayment.findOne({ where: { reference: s0.reference } })).status).toBe('ABANDONED');

      // Paystack took a different amount than asked: not applied; the bill stays due.
      const s1 = await start();
      ps.pay(s1.reference, { amount: gross - 100 });
      expect((await check(s1.reference)).body.data).toMatchObject({ status: 'FAILED', bill: { status: 'DUE' }, gatewayResponse: expect.stringContaining('expected GHS') });
      // Declined: recorded, the bill stays due.
      const sd = await start();
      ps.pay(sd.reference, { status: 'failed', gateway_response: 'Declined by the subscriber' });
      expect((await check(sd.reference)).body.data).toMatchObject({ status: 'FAILED', bill: { status: 'DUE' } });

      // Two checkouts open at once; the first is paid and Paystack's webhook says so.
      const s2 = await start();
      const s3 = await start();
      ps.pay(s2.reference);
      const event = JSON.stringify({ event: 'charge.success', data: { reference: s2.reference, amount: 1 } });
      const hook = (sig) => api().post('/api/v1/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sig).send(event);
      expect((await hook('0'.repeat(128))).status, 'not signed with the secret key').toBe(401);
      expect((await VendorInvoice.findByPk(disc.id)).status).toBe('DUE');
      const crypto = await import('node:crypto');
      expect((await hook(crypto.createHmac('sha512', env.PAYSTACK_SECRET_KEY).update(event).digest('hex'))).status).toBe(200);
      const paidBill = await VendorInvoice.findByPk(disc.id);
      expect(paidBill).toMatchObject({ status: 'PAID', paidAmount: disc.amount, penaltyPaid: 0, paymentCharge: gross - disc.amount, momoReference: s2.reference });
      expect(paidBill.confirmedAt).toBeTruthy();
      expect(await VendorPayment.findOne({ where: { reference: s2.reference } })).toMatchObject({ status: 'SUCCESS', channel: 'mobile_money', fees: Math.round(gross * 0.0195), duplicate: false });
      expect((await check(s2.reference)).body.data, 'checking again changes nothing').toMatchObject({ status: 'SUCCESS', bill: { status: 'PAID' } });
      expect((await admin.post(`/vendor/bills/${disc.id}/paystack`)).body.error.code).toBe('NOT_DUE');
      const vjournals = await Journal.findAll({ where: { sourceType: 'VENDOR', sourceId: String(disc.id) } });
      expect(vjournals.length).toBeLessThanOrEqual(1);
      if (vjournals.length) { // only when the books are open
        const lines = await JournalLine.findAll({ where: { journalId: vjournals[0].id }, include: [{ model: GlAccount, as: 'account' }] });
        expect(lines.find((l) => l.account.systemKey === 'BANK_CHARGES')).toMatchObject({ debit: gross - disc.amount });
        expect(lines.find((l) => l.account.systemKey === 'MOMO')).toMatchObject({ credit: gross });
      }
      // The vendor gets a text; texts to the vendor don't use the company's allowance.
      const alert = await SmsMessage.findOne({ where: { event: 'VENDOR_ALERT', phone: { [like]: '%241119999' } }, order: [['id', 'DESC']] });
      expect(alert.body).toContain(`VX-${period.replace('-', '')}`);
      expect(alert.body).toContain(`through Paystack (mobile_money), ref ${s2.reference}`);
      const { textsSent } = await import('../src/modules/sms/allowance.js');
      const before = await textsSent(period);
      await SmsMessage.create({ phone: '233241119999', event: 'VENDOR_ALERT', body: 'x', status: 'SENT', sentAt: new Date(), parts: 3 });
      expect(await textsSent(period)).toBe(before);
      // The second checkout paid too: the bill stays as it is, and the vendor is told to refund it.
      ps.pay(s3.reference);
      expect((await check(s3.reference)).body.data).toMatchObject({ status: 'SUCCESS', duplicate: true, bill: { status: 'PAID', momoReference: s2.reference } });
      expect((await SmsMessage.findOne({ where: { event: 'VENDOR_ALERT', dedupeKey: `vendor-paid:${s3.reference}` } })).body).toMatch(/paid AGAIN.*refund/);
      expect(await Journal.count({ where: { sourceType: 'VENDOR', sourceId: String(disc.id) } })).toBe(vjournals.length);

      // The dashboard: from the 25th, and while a bill is not confirmed paid; off once confirmed until the 25th.
      const { vendorDue } = await import('../src/modules/vendor/vendor.service.js');
      const tenth = await vendorDue(`${period}-10`);
      expect(tenth.show).toBe(tenth.open.length + tenth.awaiting.length > 0);
      expect(tenth.open.concat(tenth.awaiting).some((b) => b.id === disc.id)).toBe(false);
      expect((await vendorDue(`${period}-25`)).show).toBe(true);
      const journal = await Journal.findOne({ where: { sourceType: 'VENDOR', sourceId: String(disc.id) } });
      if (journal) { // only when the books are open
        const lines = await JournalLine.findAll({ where: { journalId: journal.id }, include: [{ model: GlAccount, as: 'account' }] });
        const debits = lines.filter((l) => ['SOFTWARE_SUBSCRIPTION', 'SOFTWARE_FEES_PAYABLE'].includes(l.account.systemKey)).reduce((t, l) => t + Number(l.debit), 0);
        expect(debits).toBe(disc.planFee);
      }
    } finally {
      env.PLAN_DISCOUNT_PCT = 0;
      for (const k of ['PAYSTACK_SECRET_KEY', 'PAYSTACK_CHARGE_PCT', 'PAYSTACK_EMAIL', 'VENDOR_ALERT_PHONE']) delete env[k];
      (await import('../src/modules/vendor/paystack.js')).usePaystack(null);
      await dropBills({ period });
      await admin.put('/calendar/settings', { registrationFee: '0' }); // back to the test default (0)
    }
  });
});

describe('the yearly plan', () => {
  it('12 months for the price of 10: asked for, paid through Paystack, covering the monthly plan fee; lapsed, monthly again', async () => {
    const svc = await import('../src/modules/vendor/vendor.service.js');
    const { GlAccount, Journal, JournalLine, SmsMessage, VendorInvoice } = await import('../src/models/index.js');
    const env = (await import('../src/config/env.js')).default;
    const { Op } = await import('sequelize');
    const { addDays } = await import('@mc/shared');
    const period = new Date().toISOString().slice(0, 7);
    const yearPeriod = `Y${period.replace('-', '')}`;
    const prev = (() => { const d = new Date(`${period}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
    const plus11 = (() => { const d = new Date(`${period}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 11); return d.toISOString().slice(0, 7); })();
    const hadPrev = !!(await VendorInvoice.findOne({ where: { period: prev } }));
    const clean = async () => {
      await VendorInvoice.update({ coveredById: null }, { where: { coveredById: { [Op.ne]: null } } });
      await dropBills({ period: [period, yearPeriod, ...(hadPrev ? [] : [prev])] });
    };
    await clean();
    Object.assign(env, { PAYSTACK_SECRET_KEY: 'sk_test_0123456789abcdef', PAYSTACK_CHARGE_PCT: 1.95, PAYSTACK_EMAIL: 'accounts@company.com', VENDOR_ALERT_PHONE: '0241118888' });
    const ps = await fakePaystack();
    try {
      const q = await svc.yearQuote();
      expect(q).toMatchObject({ months: 12, monthsCharged: 10, freeMonths: 2, amount: q.monthlyFee * 10, saving: q.monthlyFee * 2 });
      expect((await manager.get('/vendor/due')).body.data.yearQuote).toMatchObject({ amount: q.amount, saving: q.saving });

      // Asked for: due within 12 days, no late charge; one at a time; only whoever pays the bill.
      expect((await accountant().post('/vendor/year')).status).toBe(403);
      const asked = await admin.post('/vendor/year');
      expect(asked.status, JSON.stringify(asked.body)).toBe(201);
      const y = asked.body.data;
      expect(y).toMatchObject({ kind: 'YEAR', invoiceNo: `VX-${yearPeriod}`, status: 'DUE', amount: q.amount, totalDue: q.amount, yearMonthlyFee: q.monthlyFee, overdue: false, coversFrom: null });
      expect(y.dueDate).toBe(addDays(new Date().toISOString().slice(0, 10), 12));
      expect((await admin.post('/vendor/year')).body.error.code).toBe('YEAR_PENDING');
      const due = (await manager.get('/vendor/due')).body.data;
      expect(due.open.find((b) => b.id === y.id)).toMatchObject({ kind: 'YEAR', totalDue: q.amount });
      expect(due.show).toBe(true);
      const detail = await svc.invoiceDetail(y.id);
      expect(detail.lines).toMatchObject([{ year: true, count: 12, fee: q.monthlyFee, amount: q.monthlyFee * 12 }, { free: true, count: 2, amount: -q.monthlyFee * 2 }]);
      expect((await admin.get(`/vendor/bills/${y.id}/invoice`)).status).toBe(200);

      // Withdrawn, then asked for again (the same invoice number).
      expect((await admin.post(`/vendor/bills/${y.id}/cancel`)).body.data.status).toBe('CANCELLED');
      expect((await admin.post(`/vendor/bills/${y.id}/paystack`)).body.error.code).toBe('NOT_DUE');
      const again = (await admin.post('/vendor/year')).body.data;
      expect(again).toMatchObject({ id: y.id, status: 'DUE' });

      // Not paid by its date: the offer lapses.
      await VendorInvoice.update({ dueDate: addDays(new Date().toISOString().slice(0, 10), -1) }, { where: { id: y.id } });
      await svc.vendorDaily();
      expect((await VendorInvoice.findByPk(y.id)).status).toBe('CANCELLED');
      expect((await admin.post('/vendor/year')).status).toBe(201);

      // Paid through Paystack: 12 months from this month, booked as a prepayment (Paystack's charge to Bank charges).
      const started = await admin.post(`/vendor/bills/${y.id}/paystack`);
      expect(started.status, JSON.stringify(started.body)).toBe(200);
      expect(started.body.data).toMatchObject({ billAmount: q.amount, penalty: 0, amount: Math.ceil(q.amount / (1 - 0.0195)) });
      ps.pay(started.body.data.reference);
      const paid = await admin.post('/vendor/payments/check', { reference: started.body.data.reference });
      expect(paid.status, JSON.stringify(paid.body)).toBe(200);
      expect(paid.body.data.bill).toMatchObject({ status: 'PAID', paidAmount: q.amount, penaltyPaid: 0, paymentCharge: started.body.data.charge, coversFrom: period, coversTo: plus11 });
      const journal = await Journal.findOne({ where: { sourceType: 'VENDOR', sourceId: String(y.id) } });
      if (journal) {
        const lines = await JournalLine.findAll({ where: { journalId: journal.id }, include: [{ model: GlAccount, as: 'account' }] });
        expect(lines.find((l) => l.account.systemKey === 'PREPAID_SOFTWARE')).toMatchObject({ debit: q.amount });
        expect(lines.some((l) => l.account.systemKey === 'SOFTWARE_SUBSCRIPTION')).toBe(false);
      }
      const status = (await admin.get('/vendor')).body.data;
      expect(status.thisMonth).toMatchObject({ fee: 0, coveredBy: { id: y.id, coversFrom: period, coversTo: plus11 } });
      expect(status.year).toMatchObject({ id: y.id, status: 'PAID' });

      // The month's bill charges only the extra texts.
      const month = await svc.raiseInvoice(period);
      expect(month).toMatchObject({ planFee: 0, coveredById: y.id, amount: month.textsAmount });
      expect((await svc.invoiceDetail(month.id)).lines.find((l) => l.covered)).toMatchObject({ invoiceNo: `VX-${yearPeriod}`, amount: -(month.planListFee - month.planDiscount) });
      expect((await admin.get(`/vendor/bills/${month.id}/invoice`)).status).toBe(200);
      // ...and takes a twelfth of the prepayment to the expense.
      const share = await Journal.findOne({ where: { sourceType: 'VENDOR_PREPAID', sourceId: String(month.id) } });
      if (journal) {
        const lines = await JournalLine.findAll({ where: { journalId: share.id }, include: [{ model: GlAccount, as: 'account' }] });
        expect(lines.find((l) => l.account.systemKey === 'SOFTWARE_SUBSCRIPTION')).toMatchObject({ debit: Math.round(q.amount / 12) });
        expect(lines.find((l) => l.account.systemKey === 'PREPAID_SOFTWARE')).toMatchObject({ credit: Math.round(q.amount / 12) });
      }

      const text = await SmsMessage.findOne({ where: { event: 'VENDOR_ALERT', phone: { [Op.like]: '%241118888' } }, order: [['id', 'DESC']] });
      expect(text.body).toContain(`yearly plan, ${period} to ${plus11}`);
      expect((await admin.post('/vendor/year')).status, 'one yearly plan a month').toBe(409);
    } finally {
      for (const k of ['PAYSTACK_SECRET_KEY', 'PAYSTACK_CHARGE_PCT', 'PAYSTACK_EMAIL', 'VENDOR_ALERT_PHONE']) delete env[k];
      ps.off();
      await clean();
    }
  });
});

describe('texts above the monthly allowance', () => {
  it('are added to the month\'s bill at the company\'s price and booked to Communication when paid', async () => {
    const { raiseInvoice, invoiceDetail } = await import('../src/modules/vendor/vendor.service.js');
    const { textsSent } = await import('../src/modules/sms/allowance.js');
    const { GlAccount, Journal, JournalLine, SmsMessage, VendorInvoice } = await import('../src/models/index.js');
    const env = (await import('../src/config/env.js')).default;
    const period = new Date().toISOString().slice(0, 7);
    try {
      expect((await admin.get('/ops/sms/texts')).body.data).toMatchObject({ limited: true });
      await SmsMessage.create({ phone: '233240000001', event: 'TEST', body: 'x', status: 'SENT', sentAt: new Date(), parts: 4 });
      const used = await textsSent(period);
      Object.assign(env, { SMS_ALLOWANCE: used - 3, SMS_EXTRA_RATE: 0.05 });
      expect((await admin.get('/ops/sms/texts')).body.data).toMatchObject({ limited: true, allowance: used - 3, used, includedLeft: 0, extra: 3, rate: 5, extraCost: 15, over: true });

      await dropBills({ period });
      const inv = await raiseInvoice(period);
      expect(inv).toMatchObject({ status: 'DUE', textsIncluded: used - 3, textsSent: used, extraTexts: 3, textRate: 5, textsAmount: 15 });
      const detail = await invoiceDetail(inv.id);
      expect(detail.lines.at(-1)).toMatchObject({ texts: true, count: 3, fee: 5, amount: 15 });
      expect(detail.bill).toMatchObject({ amount: inv.amount });
      expect(inv.amount).toBe(inv.planFee + 15);
      expect((await admin.get(`/vendor/bills/${inv.id}/invoice`)).status).toBe(200);

      Object.assign(env, { PAYSTACK_SECRET_KEY: 'sk_test_0123456789abcdef', PAYSTACK_CHARGE_PCT: 1.95, PAYSTACK_EMAIL: 'accounts@company.com' });
      const ps = await fakePaystack();
      const started = (await admin.post(`/vendor/bills/${inv.id}/paystack`)).body.data;
      ps.pay(started.reference);
      expect((await admin.post('/vendor/payments/check', { reference: started.reference })).body.data.bill.status).toBe('PAID');
      const journal = await Journal.findOne({ where: { sourceType: 'VENDOR', sourceId: String(inv.id) } });
      if (journal) { // only when the books are open
        const lines = await JournalLine.findAll({ where: { journalId: journal.id }, include: [{ model: GlAccount, as: 'account' }] });
        expect(lines.find((l) => l.account.systemKey === 'COMMUNICATION')).toMatchObject({ debit: 15 });
      }
    } finally {
      env.SMS_ALLOWANCE = undefined;
      for (const k of ['PAYSTACK_SECRET_KEY', 'PAYSTACK_CHARGE_PCT', 'PAYSTACK_EMAIL']) delete env[k];
      (await import('../src/modules/vendor/paystack.js')).usePaystack(null);
      await dropBills({ period });
    }
  });
});

describe('savings while a loan is being repaid', () => {
  it('no withdrawals or fixed deposits from savings until the loan is paid off', async () => {
    const c = await customer('Kwaku');
    const sav = (await officer.post('/accounts', { customerId: c.id, type: 'SAVINGS' })).body.data;
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '500' })).status).toBe(201);
    const loan = (await officer.post('/loans', { customerId: c.id, productId: flatId, principal: '200', instalments: 1, frequency: 'MONTHLY' })).body.data;
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
    expect((await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status).toBe(200);

    const w = await cashier.post(`/accounts/${sav.id}/withdraw`, { amount: '10' });
    expect(w.status).toBe(409);
    expect(w.body.error.message).toMatch(/repaying a loan \(LN\d+\)/);
    if (FEATURES.fixedDeposits) {
      const fdProduct = (await officer.get('/savings/products')).body.data.find((p) => p.kind === 'FIXED_DEPOSIT');
      const fd = await cashier.post('/savings/fixed-deposits', { customerId: c.id, productId: fdProduct.id, amount: '500', termMonths: Number(fdProduct.terms.split(',')[0]), fundedFrom: 'SAVINGS' });
      expect(fd.body.error?.code).toBe('LOAN_IN_PROGRESS');
    }
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '50' })).status).toBe(201); // deposits are fine

    // Paying the loan off from savings is allowed, and then withdrawals are too.
    const owed = (await officer.get(`/loans/${loan.id}`)).body.data.totalOutstanding;
    expect((await cashier.post(`/loans/${loan.id}/repayments`, { amount: (owed / 100).toFixed(2), method: 'SAVINGS' })).status).toBe(201);
    expect((await officer.get(`/loans/${loan.id}`)).body.data.status).toBe('CLOSED');
    expect((await cashier.post(`/accounts/${sav.id}/withdraw`, { amount: '10' })).status).toBe(201);
  });
});

describe('customer list report', () => {
  it('lists customers with savings and loans, filters, respects reach, and downloads as PDF and Excel', async () => {
    const c = await customer('Listed', { idNumber: 'GHA-555666777-1' });
    const sav = (await officer.post('/accounts', { customerId: c.id, type: 'SAVINGS' })).body.data;
    await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '75' });

    const r = (await manager.get(`/reports/customers?branchId=${branchId}`)).body.data;
    const row = r.rows.find((x) => x.customerNo === c.customerNo);
    expect(row).toMatchObject({ name: 'Listed Comply', idNumber: 'GHA-555666777-1', kyc: 'Pending', status: 'Active', savings: 7_500, activeLoans: 0, owed: 0, officer: 'Cobby Officer' });
    expect(r.summary.find((s) => s.label === 'Customers').value).toBe(r.rows.length);

    // Filters
    expect((await manager.get('/reports/customers?kycStatus=VERIFIED')).body.data.rows.some((x) => x.customerNo === c.customerNo)).toBe(false);
    expect((await manager.get('/reports/customers?customerStatus=ACTIVE')).body.data.rows.some((x) => x.customerNo === c.customerNo)).toBe(true);
    expect((await manager.get('/reports/customers?customerStatus=WRONG')).status).toBe(422);

    // Reach: the officer sees only their own customers
    const mine = (await officer.get('/reports/customers')).body.data.rows;
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((x) => x.officer === 'Cobby Officer')).toBe(true);

    const bin = (res, cb) => { const b = []; res.on('data', (x) => b.push(x)); res.on('end', () => cb(null, Buffer.concat(b))); };
    const pdf = await api().get('/api/v1/reports/customers?format=pdf').set('Authorization', manager.token).buffer(true).parse(bin);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
    const xlsx = await api().get('/api/v1/reports/customers?format=xlsx').set('Authorization', manager.token).buffer(true).parse(bin);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    expect(xlsx.headers['content-disposition']).toMatch(/customers\.xlsx/);
  });
});

describe('verify every pending customer at once', () => {
  it('marks pending customers KYC verified with a reason; blacklisted, rejected and name matches are left out', async () => {
    const { Customer } = await import('../src/models/index.js');
    const admin = as(await login('admin@microcredit.local', 'Admin@12345'));
    const counts = (await admin.get('/customers/kyc/bulk-verify')).body.data;
    expect(counts).toMatchObject({ toVerify: expect.any(Number), leftOut: expect.any(Object) });
    // One customer under name-match review stays pending.
    const pending = await Customer.findAll({ where: { kycStatus: 'PENDING', status: 'ACTIVE' }, limit: 1 });
    let held;
    let heldAml;
    if (pending.length) {
      held = pending[0];
      heldAml = held.amlStatus;
      await held.update({ amlStatus: 'POSSIBLE_MATCH' });
    }
    const before = (await admin.get('/customers/kyc/bulk-verify')).body.data;
    expect((await admin.post('/customers/kyc/bulk-verify', { reason: 'short', expected: before.toVerify })).status).toBe(422);
    expect((await admin.post('/customers/kyc/bulk-verify', { reason: 'All Ghana Cards checked at the branch', expected: before.toVerify + 1 })).body.error.message).toMatch(/number has changed/);
    const idChecked = await Customer.count({ where: { idVerifiedAt: { [(await import('sequelize')).Op.ne]: null } } });
    const r = await admin.post('/customers/kyc/bulk-verify', { reason: 'All Ghana Cards checked at the branch', expected: before.toVerify });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.verified).toBe(before.toVerify);
    const after = (await admin.get('/customers/kyc/bulk-verify')).body.data;
    expect(after.toVerify).toBe(0);
    // Only the KYC status changes: Ghana Card checks are not recorded for anyone.
    expect(await Customer.count({ where: { idVerifiedAt: { [(await import('sequelize')).Op.ne]: null } } })).toBe(idChecked);
    if (held) {
      expect((await held.reload()).kycStatus).toBe('PENDING');
      await held.update({ amlStatus: heldAml }); // leave the customer as other tests expect it
    }
    const log = (await admin.get('/audit?q=kyc_bulk_verify')).body.data[0];
    expect(log.details).toMatchObject({ count: before.toVerify, reason: 'All Ghana Cards checked at the branch' });
  });
});

describe('credit bureau submissions log', () => {
  const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
  it('records sending, the acknowledgement with rejected records, and the resubmission', async () => {
    const month = lastMonth();
    expect((await officer.post('/compliance/bureau-submissions', { month, bureau: 'XDS' })).status, 'accountant or admin only').toBe(403);
    expect((await admin.post('/compliance/bureau-submissions', { month: new Date().toISOString().slice(0, 7), bureau: 'XDS' })).status, 'month not ended').toBe(400);
    const s = await admin.post('/compliance/bureau-submissions', { month, bureau: 'XDS', fileName: `bureau-${month}.csv` });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(s.body.data).toMatchObject({ status: 'SENT', month, bureau: 'XDS', records: expect.any(Number) });
    expect((await admin.put(`/compliance/bureau-submissions/${s.body.data.id}`, { status: 'PARTLY_REJECTED', rejectedRecords: 2 })).status, 'errors needed').toBe(400);
    const ack = await admin.put(`/compliance/bureau-submissions/${s.body.data.id}`, { status: 'PARTLY_REJECTED', rejectedRecords: 2, errors: 'Two records without a Ghana Card number', acknowledgementRef: 'XDS-ACK-1' });
    expect(ack.body.data).toMatchObject({ status: 'PARTLY_REJECTED', rejectedRecords: 2 });
    const re = await admin.post('/compliance/bureau-submissions', { month, bureau: 'XDS', resubmissionOfId: s.body.data.id });
    expect(re.status).toBe(201);
    await admin.put(`/compliance/bureau-submissions/${re.body.data.id}`, { status: 'ACCEPTED' });
    const o = (await admin.get('/compliance/bureau-submissions')).body.data;
    expect(o.months[0]).toMatchObject({ month, byBureau: { XDS: { id: re.body.data.id, status: 'ACCEPTED' } } });
    expect((await admin.post('/compliance/bureau-submissions', { month, bureau: 'DNB', resubmissionOfId: s.body.data.id })).status, 'same bureau').toBe(400);
  });
});

describe('report access log', () => {
  it('logs reports viewed and exported, with filters, format and who', async () => {
    expect((await admin.get('/compliance/related-parties')).status).toBe(200);
    expect((await admin.get('/compliance/related-parties?format=xlsx')).status).toBe(200);
    expect((await admin.get('/customers?pageSize=1')).status).toBe(200); // not a report: not logged
    const log = (await admin.get('/audit?entityType=Report&pageSize=10')).body.data;
    expect(log[0]).toMatchObject({ action: 'report.export', entityId: 'compliance/related-parties', details: { format: 'EXCEL', path: '/compliance/related-parties' }, user: { name: expect.any(String) } });
    expect(log[1]).toMatchObject({ action: 'report.view', details: { format: 'SCREEN' } });
    expect(log.some((a) => a.details.path === '/customers')).toBe(false);
  });
});
