/** A credit product can include a processing fee (a % of the principal or a fixed sum) taken out of the amount disbursed. */
import PDFDocument from 'pdfkit';
import { beforeAll, describe, expect, it } from 'vitest';
import { today } from '../src/lib/time.js';
import { schedulePdf } from '../src/modules/reports/documents.js';
import { api, as, login } from './helpers.js';

let admin;
const product = (code, charges, extra = {}) =>
  admin.post('/products', { code, name: `Fee test ${code}`, minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', charges, ...extra });
const preview = (productId) => admin.post('/loans/preview-schedule', { productId, principal: '1000', instalments: 4, frequency: 'MONTHLY', disbursementDate: today() });
const fee = (calc) => ({ code: 'PROC', name: 'Processing fee', timing: 'UPFRONT_DEDUCTED', ...calc });

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
});

describe('processing fee', () => {
  it('a percentage of the principal comes off the payout; the customer repays the full principal', async () => {
    const p = await product('PF-PCT', [fee({ calcType: 'PERCENT', ratePct: '3' })]);
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(p.body.data.charges).toMatchObject([{ code: 'PROC', calcType: 'PERCENT', timing: 'UPFRONT_DEDUCTED' }]);
    const r = await preview(p.body.data.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.netDisbursement).toBe(970_00);
    expect(r.body.data.rows.reduce((a, x) => a + x.principalDue, 0)).toBe(1000_00);
  });

  it('a fixed fee comes off the payout', async () => {
    const p = await product('PF-FIX', [fee({ calcType: 'FIXED', amount: '25' })]);
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect((await preview(p.body.data.id)).body.data.netDisbursement).toBe(975_00);
  });

  it('a product without one pays out the full principal, and the fee can be switched on later', async () => {
    const p = await product('PF-NONE', []);
    expect((await preview(p.body.data.id)).body.data.netDisbursement).toBe(1000_00);
    const on = await admin.put(`/products/${p.body.data.id}`, { charges: [fee({ calcType: 'PERCENT', ratePct: '2' })] });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect((await preview(p.body.data.id)).body.data.netDisbursement).toBe(980_00);
  });

  it('is always deducted, only once, and never the whole loan', async () => {
    expect((await product('PF-BAD1', [fee({ calcType: 'PERCENT', ratePct: '2', timing: 'CAPITALISED' })])).status).toBe(422);
    expect((await product('PF-BAD2', [fee({ calcType: 'PERCENT', ratePct: '2' }), fee({ calcType: 'FIXED', amount: '5' })])).status).toBe(422);
    const all = await product('PF-BAD3', [fee({ calcType: 'FIXED', amount: '100' })]);
    expect(all.status).toBe(400);
    expect(all.body.error.message).toMatch(/smallest loan/);
  });
});

/** Everything written on the schedule PDF, by drawing it into a document that records its text. */
function scheduleText(loan, rows, opts) {
  const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
  doc.resume();
  const words = [];
  const text = doc.text.bind(doc);
  doc.text = (s, ...rest) => { words.push(String(s)); return text(s, ...rest); };
  schedulePdf(doc, loan, rows, { companyName: 'Variable-X Credit' }, opts);
  doc.end();
  return words.join(' | ');
}

describe('repayment schedule for the customer', () => {
  let productId, loanId, branchId;
  const binary = (res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); };
  const pdf = (id) => api().get(`/api/v1/loans/${id}/schedule?format=pdf`).set('Authorization', admin.token).buffer(true).parse(binary);

  beforeAll(async () => {
    branchId = (await admin.get('/branches')).body.data[0].id;
    productId = (await product('PF-SCH', [fee({ calcType: 'PERCENT', ratePct: '2' })])).body.data.id;
    const officer = await admin.post('/users', { mustChangePassword: false, name: 'Sam Schedule', email: 'sam.schedule@test.local', role: 'LOAN_OFFICER', branchId, password: 'Schedule-pass-2026!' });
    expect(officer.status, JSON.stringify(officer.body)).toBe(201);
    const c = await admin.post('/customers', { branchId, officerId: officer.body.data.id, firstName: 'Akua', lastName: 'Schedule', phone: '0501234987' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const booker = as(await login('sam.schedule@test.local', 'Schedule-pass-2026!'));
    const l = await booker.post('/loans', { customerId: c.body.data.id, productId, principal: '1000', instalments: 4, frequency: 'MONTHLY' });
    expect(l.status, JSON.stringify(l.body)).toBe(201);
    loanId = l.body.data.id;
  });

  it('prints before the loan is paid out, as a proposed schedule', async () => {
    const r = await pdf(loanId);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/pdf');
    expect(r.headers['content-disposition']).toMatch(/schedule-.+\.pdf/);
    expect(r.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('shows the processing fee, the cash received and each instalment', async () => {
    const loan = (await admin.get(`/loans/${loanId}`)).body.data;
    const plan = (await admin.get(`/loans/${loanId}/preview-schedule`)).body.data;
    const proposed = scheduleText(loan, plan.rows, { plan, proposed: true, asOf: today() });
    expect(proposed).toContain('Proposed Repayment Schedule');
    expect(proposed).toContain('Processing fee');
    expect(proposed).toMatch(/20\.00 \(deducted from the payout\)/);
    expect(proposed).toContain('Cash to customer');
    expect(proposed).toContain('980.00');
    expect(proposed).toContain('Amount to pay');
    expect(proposed).toContain("Customer's signature");
    expect(proposed).not.toContain('Status');

    const booked = scheduleText({ ...loan, disbursementDate: today(), netDisbursement: 98000 }, plan.rows.map((x) => ({ ...x, penaltyDue: 0, principalPaid: 0, interestPaid: 0, chargesPaid: 0, penaltyPaid: 0, status: 'PENDING' })), { plan, asOf: today() });
    expect(booked).toContain('Loan Repayment Schedule');
    expect(booked).toContain('Balance');
  });

  it('is not printed for a rejected application', async () => {
    const r = await admin.post(`/loans/${loanId}/reject`, { notes: 'Test rejection' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await pdf(loanId)).status).toBe(400);
  });
});
