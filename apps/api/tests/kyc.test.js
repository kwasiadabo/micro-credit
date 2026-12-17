/**
 * Ongoing due diligence: ID expiry, periodic KYC reviews by risk rating, and consents. With "KYC before a loan" on,
 * a loan waits while the ID has expired, the review is overdue or (consent before a loan) the consent is missing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { kycReviewDate } from '@mc/shared';
import { as, login } from './helpers.js';
import { Customer } from '../src/models/index.js';
import { today } from '../src/lib/time.js';

const PASS = 'Kyc-pass-2026';
let admin, manager, officer;
let branchId, productId;
let seq = 0;

const register = async (first, extra = {}) => {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Kyc', phone: `024${String(6100000 + (seq += 1) * 7717).padStart(7, '0')}`, ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const apply = async (customerId) => {
  const r = await officer.post('/loans', { customerId, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'KYC', name: 'KYC Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Kofi Manager', 'k.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Kate Officer', 'k.officer@test.local', 'LOAN_OFFICER');
  const p = await admin.post('/products', {
    code: 'KYC-W', name: 'KYC Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
  expect((await admin.put('/compliance/settings', { kycBeforeLoan: true, consentBeforeLoan: true })).status).toBe(200);
});

afterAll(async () => {
  await admin.put('/compliance/settings', { kycBeforeLoan: false, consentBeforeLoan: false }); // other suites lend freely
});

describe('periodic KYC review', () => {
  it('verifying KYC sets the next review date by risk rating; a new rating moves it', async () => {
    const c = await register('Abena', { idExpiryDate: '2031-05-31', employmentType: 'SELF_EMPLOYED', sourceOfFunds: 'Trading profits' });
    expect(c).toMatchObject({ idExpiryDate: '2031-05-31', employmentType: 'SELF_EMPLOYED', sourceOfFunds: 'Trading profits', kycReviewDue: null });
    const v = await manager.put(`/customers/${c.id}`, { kycStatus: 'VERIFIED' });
    expect(v.body.data.kycReviewDue).toBe(kycReviewDate(today(), 'LOW')); // 36 months
    const h = await manager.put(`/customers/${c.id}`, { riskRating: 'HIGH' });
    expect(h.body.data.kycReviewDue).toBe(kycReviewDate(today(), 'HIGH')); // 12 months
  });

  it('a review records who, what and when, and moves the next one on; only managers review', async () => {
    const c = await register('Yaa');
    expect((await officer.post(`/compliance/customers/${c.id}/kyc-review`, { outcome: 'CONFIRMED', riskRating: 'LOW', notes: 'Saw her at the shop' })).status).toBe(403);
    expect((await manager.post(`/compliance/customers/${c.id}/kyc-review`, { outcome: 'CONFIRMED', riskRating: 'LOW', notes: 'Not verified yet' })).status).toBe(400);
    await manager.put(`/customers/${c.id}`, { kycStatus: 'VERIFIED' });
    expect((await manager.post(`/compliance/customers/${c.id}/kyc-review`, { outcome: 'CONFIRMED', riskRating: 'LOW', idExpiryDate: '2020-01-01', notes: 'Old card' })).status, 'expired ID').toBe(400);
    const r = await manager.post(`/compliance/customers/${c.id}/kyc-review`, { outcome: 'UPDATED', riskRating: 'MEDIUM', idExpiryDate: '2032-01-31', notes: 'New business, larger stock' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ outcome: 'UPDATED', riskRating: 'MEDIUM', nextReviewDate: kycReviewDate(today(), 'MEDIUM') });
    const after = (await admin.get(`/customers/${c.id}`)).body.data;
    expect(after).toMatchObject({ riskRating: 'MEDIUM', idExpiryDate: '2032-01-31', kycReviewDue: kycReviewDate(today(), 'MEDIUM') });
    const list = (await admin.get(`/compliance/customers/${c.id}/kyc-reviews`)).body.data;
    expect(list[0]).toMatchObject({ outcome: 'UPDATED', reviewer: { name: 'Kofi Manager' } });
    const rej = await manager.post(`/compliance/customers/${c.id}/kyc-review`, { outcome: 'REJECTED', riskRating: 'HIGH', notes: 'Address is false' });
    expect(rej.body.data.nextReviewDate).toBeNull();
    expect((await admin.get(`/customers/${c.id}`)).body.data.kycStatus).toBe('REJECTED');
  });

  it('lists expired IDs, overdue reviews and verified customers without a review date', async () => {
    const expired = await register('Kojo', { idExpiryDate: '2024-01-01' });
    const overdue = await register('Kwesi');
    await manager.put(`/customers/${overdue.id}`, { kycStatus: 'VERIFIED' });
    await Customer.update({ kycReviewDue: '2025-06-30' }, { where: { id: overdue.id } });
    const old = await register('Akos');
    await manager.put(`/customers/${old.id}`, { kycStatus: 'VERIFIED' });
    await Customer.update({ kycReviewDue: null }, { where: { id: old.id } }); // verified before review dates existed
    const r = await manager.get('/compliance/kyc-due?within=30');
    expect(r.status).toBe(200);
    const by = Object.fromEntries(r.body.data.map((x) => [x.id, x.reasons]));
    expect(by[expired.id]).toEqual(['ID_EXPIRED']);
    expect(by[overdue.id]).toEqual(['REVIEW_OVERDUE']);
    expect(by[old.id]).toEqual(['NO_REVIEW_DATE']);
    expect((await officer.get('/compliance/kyc-due')).status).toBe(403);
  });
});

describe('consents', () => {
  it('are recorded at registration and later, and can be withdrawn; SMS consent follows the texts switch', async () => {
    const c = await register('Efua', { consent: { kinds: ['DATA_PROCESSING', 'DECLARATION', 'SMS'], method: 'SIGNED_FORM' } });
    let k = (await officer.get(`/compliance/customers/${c.id}/consents`)).body.data;
    expect(k.missing).toEqual([]);
    expect(k.current.SMS).toMatchObject({ given: true, method: 'SIGNED_FORM' });
    const w = await officer.post(`/compliance/customers/${c.id}/consents`, { kinds: ['SMS'], given: false, method: 'VERBAL', notes: 'Asked at the branch' });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    expect(w.body.data.current.SMS.given).toBe(false);
    expect(w.body.data.history).toHaveLength(4);
    expect((await admin.get(`/customers/${c.id}`)).body.data.smsOptOut).toBe(true);
    k = (await officer.post(`/compliance/customers/${c.id}/consents`, { kinds: ['DATA_PROCESSING'], given: false, method: 'SIGNED_FORM' })).body.data;
    expect(k.missing).toEqual(['DATA_PROCESSING']);
  });
});

describe('a loan waits for current KYC', () => {
  it('missing consent, an expired ID and an overdue review each stop approval', async () => {
    const c = await register('Ato', { idExpiryDate: '2030-12-31' });
    await manager.put(`/customers/${c.id}`, { kycStatus: 'VERIFIED' });
    const loan = await apply(c.id);

    let r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({ code: 'CONSENT_MISSING', message: expect.stringMatching(/use of personal data/) });
    await officer.post(`/compliance/customers/${c.id}/consents`, { kinds: ['DATA_PROCESSING', 'DECLARATION'], method: 'THUMBPRINT' });

    await Customer.update({ idExpiryDate: '2025-01-31' }, { where: { id: c.id } });
    r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.body.error).toMatchObject({ code: 'KYC_ID_EXPIRED' });
    await Customer.update({ idExpiryDate: '2033-01-31', kycReviewDue: '2025-01-31' }, { where: { id: c.id } });
    r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.body.error).toMatchObject({ code: 'KYC_REVIEW_OVERDUE' });

    expect((await manager.post(`/compliance/customers/${c.id}/kyc-review`, { outcome: 'CONFIRMED', riskRating: 'LOW', notes: 'Visited the business' })).status).toBe(201);
    r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  });

  it('consent before a loan can be switched off', async () => {
    expect((await admin.put('/compliance/settings', { consentBeforeLoan: false })).body.data.consentBeforeLoan).toBe(false);
    const c = await register('Nana');
    await manager.put(`/customers/${c.id}`, { kycStatus: 'VERIFIED' });
    const loan = await apply(c.id);
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
    await admin.put('/compliance/settings', { consentBeforeLoan: true });
  });

  it('review months are set in Compliance settings', async () => {
    const r = await admin.put('/compliance/settings', { kycReviewMonths: { LOW: 24, MEDIUM: 12, HIGH: 6 } });
    expect(r.body.data.kycReviewMonths).toEqual({ LOW: 24, MEDIUM: 12, HIGH: 6 });
    const c = await register('Esi');
    expect((await manager.put(`/customers/${c.id}`, { kycStatus: 'VERIFIED', riskRating: 'HIGH' })).body.data.kycReviewDue).toBe(kycReviewDate(today(), 'HIGH', { HIGH: 6 }));
    await admin.put('/compliance/settings', { kycReviewMonths: { LOW: 36, MEDIUM: 24, HIGH: 12 } });
  });
});

describe('retention and secure disposal', () => {
  it('lists customers past the retention period and anonymises them, keeping the customer number', async () => {
    const { sequelize } = await import('../src/models/index.js');
    const old = await register('Kwabena', { consent: { kinds: ['DATA_PROCESSING'], method: 'SIGNED_FORM' }, idNumber: 'GHA-123456780-1', address: 'Plot 4, Market Road' });
    const recent = await register('Kakra');
    await sequelize.query('UPDATE [Customers] SET [createdAt] = DATEADD(year, -8, [createdAt]) WHERE [id] IN (:ids)', { replacements: { ids: [old.id, recent.id] } });
    await apply(recent.id); // an open application: kept
    expect((await manager.get('/compliance/retention')).status, 'compliance only').toBe(403);
    const due = (await admin.get('/compliance/retention')).body.data;
    expect(due.retentionYears).toBe(6);
    expect(due.customers.map((c) => c.id)).toContain(old.id);
    expect(due.customers.map((c) => c.id)).not.toContain(recent.id);

    expect((await admin.post(`/compliance/customers/${old.id}/anonymise`, { reason: 'Retention period ended', confirmCustomerNo: 'X' })).status).toBe(400);
    expect((await admin.post(`/compliance/customers/${recent.id}/anonymise`, { reason: 'Retention period ended', confirmCustomerNo: recent.customerNo })).body.error).toMatchObject({ code: 'STILL_ACTIVE' });
    const r = await admin.post(`/compliance/customers/${old.id}/anonymise`, { reason: 'Retention period ended', confirmCustomerNo: old.customerNo });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const after = (await admin.get(`/customers/${old.id}`)).body.data;
    expect(after).toMatchObject({ customerNo: old.customerNo, firstName: 'Removed', idNumber: null, address: null, phone: 'REMOVED', status: 'INACTIVE', anonymisedAt: expect.any(String) });
    expect((await admin.get('/compliance/retention')).body.data.customers.map((c) => c.id)).not.toContain(old.id);
    expect((await admin.put('/compliance/settings', { retentionYears: 3 })).status, 'at least 5 years').toBe(422);
  });
});

describe('enhanced due diligence and KYC stages', () => {
  it('a PEP\'s loan waits for source of wealth and a compliance manager\'s approval', async () => {
    const c = await register('Afua', { idNumber: 'GHA-123456789-1', dateOfBirth: '1980-02-01', address: 'Hse 4, Adum' });
    expect((await manager.get(`/customers/${c.id}`)).body.data.kycStage).toBe('PENDING');
    await manager.put(`/customers/${c.id}`, { kycStatus: 'VERIFIED', isPep: true });
    await officer.post(`/compliance/customers/${c.id}/consents`, { kinds: ['DATA_PROCESSING', 'DECLARATION'], method: 'SIGNED_FORM' });
    expect((await manager.get(`/customers/${c.id}`)).body.data.kycStage).toBe('ENHANCED_REVIEW');
    const loan = await apply(c.id);
    let r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('EDD_REQUIRED');
    const due = await manager.get('/compliance/kyc-due');
    expect(due.body.data.find((x) => x.id === c.id).reasons).toContain('EDD_PENDING');

    const body = { notes: 'Met the customer; checked land title and business records' };
    expect((await manager.post(`/compliance/customers/${c.id}/edd`, { ...body, sourceOfWealth: 'Inheritance' })).status, 'senior: compliance managers').toBe(403);
    expect((await admin.post(`/compliance/customers/${c.id}/edd`, body)).status, 'source of wealth needed').toBe(400);
    r = await admin.post(`/compliance/customers/${c.id}/edd`, { ...body, sourceOfWealth: 'Family cocoa farms (inherited)' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const after = (await manager.get(`/customers/${c.id}`)).body.data;
    expect(after).toMatchObject({ kycStage: 'VERIFIED', sourceOfWealth: 'Family cocoa farms (inherited)', eddApprover: { name: expect.any(String) } });
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);

    // Becoming high risk later needs a fresh approval.
    await manager.put(`/customers/${c.id}`, { isPep: false });
    expect((await manager.get(`/customers/${c.id}`)).body.data.eddApprovedAt).not.toBeNull();
    await manager.put(`/customers/${c.id}`, { riskRating: 'HIGH' });
    expect((await manager.get(`/customers/${c.id}`)).body.data).toMatchObject({ eddApprovedAt: null, kycStage: 'ENHANCED_REVIEW' });
  });

  it('stages: incomplete details, and restricted when KYC is rejected', async () => {
    const c = await register('Yaa');
    expect((await manager.get(`/customers/${c.id}`)).body.data.kycStage).toBe('INCOMPLETE');
    await manager.put(`/customers/${c.id}`, { kycStatus: 'REJECTED' });
    expect((await manager.get(`/customers/${c.id}`)).body.data.kycStage).toBe('RESTRICTED');
    expect((await admin.post(`/compliance/customers/${c.id}/edd`, { notes: 'Not needed at all here', sourceOfWealth: 'Salary' })).status).toBe(400);
  });
});
