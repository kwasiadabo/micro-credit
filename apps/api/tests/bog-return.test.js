/**
 * The full Bank of Ghana return: where ledger accounts land, and the workbook — its sheets, its figures against the
 * ledger, and balances as at a past date. Runs after accounting.test.js, which opens the books.
 */
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { Loan } from '../src/models/index.js';
import { today } from '../src/lib/time.js';
import { returnLine, monthlyRate } from '../src/modules/finance/bog-return.service.js';
import { as, api, login } from './helpers.js';

const PASS = 'Return-pass-2026';
let admin, manager, branchId;
const binary = (res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); };
async function download(client, query = '') {
  const r = await api().get(`/api/v1/reports/bog-return?format=xlsx${query}`).set('Authorization', client.token).buffer(true).parse(binary);
  expect(r.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.body);
  return { wb, name: r.headers['content-disposition'], at: (sheet, ref) => { const v = wb.getWorksheet(sheet).getCell(ref).value; return v?.formula ? (v.result ?? 0) : v; } };
}

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'BOG', name: 'Return Branch' })).body.data.id;
  const mk = async (email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name: 'Return Tester', email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('bog.manager@test.local', 'BRANCH_MANAGER');
});

describe('lines of the return', () => {
  it('places accounts by posting key, then by name, then on Others', () => {
    const line = (type, name, extra = {}) => returnLine({ type, name, code: '9999', ...extra });
    expect(line('INCOME', 'Anything', { systemKey: 'INTEREST_INCOME' })).toBe('interest');
    expect(line('INCOME', 'Interest on treasury bills')).toBe('B3');
    expect(line('INCOME', 'Sundry')).toBe('D5');
    expect(line('EXPENSE', 'Audit fees')).toBe('E4');
    expect(line('EXPENSE', 'Interest on bank loan')).toBe('C1');
    expect(line('EXPENSE', 'Corporate tax')).toBe('tax');
    expect(line('EXPENSE', 'Postage')).toBe('E9');
    expect(line('EXPENSE', 'Operating permits')).toBe('E25');
    expect(line('ASSET', 'Petty cash', { isCash: true })).toBe('petty');
    expect(line('ASSET', 'Staff advances')).toBe('receivable');
    expect(line('LIABILITY', 'Long-term loan from Fidelity')).toBe('longBorrowing');
    expect(line('EQUITY', 'Owner drawings')).toBe('drawings');
  });
  it('states every interest rate per month', () => {
    const l = { ratePct: '24', frequency: 'MONTHLY', instalments: 6 };
    expect(monthlyRate({ ...l, rateBasis: 'PER_MONTH' })).toBe(0.24);
    expect(monthlyRate({ ...l, rateBasis: 'PER_ANNUM' })).toBe(0.02);
    expect(monthlyRate({ ...l, rateBasis: 'PER_PERIOD' })).toBe(0.24);
    expect(monthlyRate({ ...l, rateBasis: 'PER_LOAN' })).toBe(0.04);
  });
});

describe('the workbook', () => {
  it('has the sheets of the MCAG file and agrees with the ledger', async () => {
    const committee = [{ name: 'Efua Chair', designation: 'Chairperson', appointed: '2024-02-01', meetings: 3 }];
    const saved = await admin.put('/finance/settings', { bog: { proprietor: 'Ama Owner', membershipNo: 'MCAG-TEST-1', region: 'Ashanti', town: 'Kumasi', committee } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const { wb, name, at } = await download(admin);
    expect(name).toMatch(/bog-return-\d{4}-\d\d-\d\d-to-\d{4}-\d\d-\d\d\.xlsx/);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Institutional Profile Data', 'SUMMARY INCOME STATEMENT', 'SUMMARY BALANCE SHEET', 'CASH AND BANK', 'INVESTMENT ASSETS', 'ratio', 'ACC RECEIVABLES & OTHER ASSETS', 'FIXED ASSET REGISTER',
      'BORROWINGS', 'ACC PAYABLES & OTHER LIABILITIE', 'LOAN DISBURSED', 'LOANS OUSTANDING', 'LOAN CLASSIFICATION', 'MANAGEMENT STAFF PROFILE', 'ADVISORY COMMITTEE PROFILE',
    ]);
    expect(at('Institutional Profile Data', 'B8')).toBe('MCAG-TEST-1');
    expect(at('ADVISORY COMMITTEE PROFILE', 'B3')).toBe('Efua Chair');

    const summary = async (key) => Object.fromEntries((await admin.get(`/reports/${key}`)).body.data.summary.map((s) => [s.label, s.value]));
    const [is, bs] = [await summary('income-statement'), await summary('balance-sheet')];
    expect(is.Income).toBeGreaterThan(0);
    expect(at('SUMMARY INCOME STATEMENT', 'C24')).toBeCloseTo(is['Net profit'] / 100, 2);
    // Earlier suites close the books through today, so some postings are dated tomorrow: the return reports that gap.
    const gap = (await summary('bog-return'))['Loan portfolio in the ledger less the loans listed'] ?? 0;
    const ledger = (await admin.get('/accounting/status')).body.data.control.checks.find((c) => c.key === 'portfolio');
    expect(at('SUMMARY BALANCE SHEET', 'C7')).toBeCloseTo(ledger.records / 100, 2);
    expect(at('SUMMARY BALANCE SHEET', 'C33')).toBeCloseTo(bs['Liabilities + equity'] / 100, 2);
    expect(at('SUMMARY BALANCE SHEET', 'C15')).toBeCloseTo((bs['Total assets'] - gap) / 100, 2);
    expect(at('LOAN CLASSIFICATION', 'C12')).toBeCloseTo(at('SUMMARY BALANCE SHEET', 'C7'), 2);
  });

  it('names the management and staff typed in, completed from payroll', async () => {
    const emp = async (b) => { const r = await admin.post('/finance/employees', { basicSalary: '1000', ...b }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.data; };
    await emp({ firstName: 'Rita', lastName: 'Returnhead', position: 'Branch Manager', ghanaCard: 'GHA-1', startDate: '2024-01-05' });
    await emp({ firstName: 'Teller', lastName: 'Returnson', position: 'Teller', startDate: '2024-01-05' });
    await emp({ firstName: 'Gone', lastName: 'Returnleft', position: 'Clerk', active: false, endDate: '2025-01-31' });
    const profile = async (who = admin) => (await who.get('/finance/bog-profile')).body.data;
    const find = (d, name) => d.staff.find((p) => p.name === name);
    expect(find(await profile(), 'Rita Returnhead')).toMatchObject({ entry: null, management: true });

    const staff = [
      { name: 'Rita R. Returnhead', card: 'gha 1', designation: 'General Manager', qualification: 'MBA', management: true },
      { name: 'Gone Returnleft', qualification: 'HND' },
      { name: 'Olu Owner', designation: 'Proprietor', appointed: '2020-01-01', management: true },
    ];
    expect((await manager.put('/finance/settings', { bog: { staff } })).status).toBe(403);
    const r = await admin.put('/finance/settings', { bog: { staff } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.bog.staff).toBeUndefined();
    const d = await profile();
    expect(d.committee.map((m) => m.name)).toEqual(['Efua Chair']); // saving one list leaves the others
    expect(d.proprietor).toBe('Ama Owner');
    const { companyName } = (await admin.get('/branding')).body.data;
    expect(companyName).toBeTruthy();
    expect(d.company.name).toBe(companyName);
    expect(find(d, 'Rita Returnhead')).toBeUndefined(); // matched by card, not listed twice
    expect(find(d, 'Gone Returnleft').left).toBe(true);
    expect(find(d, 'Teller Returnson')).toMatchObject({ entry: null, management: false });
    expect((await profile(manager)).staff).toBeNull();
    expect((await manager.get('/finance/settings')).body.data.bog.staff).toBeUndefined();

    const { wb, at } = await download(admin);
    expect(at('Institutional Profile Data', 'B2')).toBe(companyName);
    const sheet = wb.getWorksheet('MANAGEMENT STAFF PROFILE');
    expect([at('MANAGEMENT STAFF PROFILE', 'B3'), at('MANAGEMENT STAFF PROFILE', 'D3'), at('MANAGEMENT STAFF PROFILE', 'B4'), at('MANAGEMENT STAFF PROFILE', 'B5')]).toEqual(['Rita R. Returnhead', 'MBA', 'Olu Owner', null]);
    const names = sheet.getColumn(2).values;
    expect(names).toContain('Teller Returnson');
    expect(names).not.toContain('Gone Returnleft');
  });

  it("carries the return's own error checks", async () => {
    // A branch with nothing recorded: the figures the return insists on are flagged.
    const { wb, at } = await download(manager);
    const flags = (sheet, refs) => refs.map((ref) => at(sheet, ref));
    expect(flags('SUMMARY INCOME STATEMENT', ['C12', 'D12', 'C16', 'D16', 'D1', 'E1'])).toEqual([null, 'Error!', null, 'Error!', 2, 'Error!']);
    expect(flags('SUMMARY BALANCE SHEET', ['D5', 'D8', 'D12', 'D13', 'D27'])).toEqual(Array(5).fill('Error!'));
    expect(flags('SUMMARY BALANCE SHEET', ['D1', 'E1'])).toEqual([7, 'Errors']); // no loans and no total either; it does balance
    expect(flags('CASH AND BANK', ['E1', 'F1'])).toEqual([1, 'Error!']);
    expect(wb.getWorksheet('SUMMARY BALANCE SHEET').getCell('E7').value.formula).toContain('MUST be equal to the Loan Classification');
    // The company has cash and loans: no flags there.
    const company = await download(admin);
    expect(company.at('SUMMARY BALANCE SHEET', 'D5') || null).toBeNull();
    expect(company.at('CASH AND BANK', 'E1')).toBe(0);
  });

  it('shows the same figures on screen, with the accounts behind them', async () => {
    const r = (await admin.get('/reports/bog-return')).body.data;
    expect(r.workbook).toBeUndefined();
    expect(r.rows.find((x) => x.item === 'Individual').source).toContain('Interest income');
    expect((await api().get('/api/v1/reports/bog-return?format=pdf').set('Authorization', admin.token)).status).toBe(200);
  });

  it('gives loan balances as they stood on a past date', async () => {
    const officer = (await admin.post('/users', { mustChangePassword: false, name: 'Return Officer', email: 'bog.officer@test.local', role: 'LOAN_OFFICER', branchId, password: PASS })).body.data;
    const p = await admin.post('/products', { code: 'BOG-W', name: 'Return Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12, frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0 });
    const c = await manager.post('/customers', { branchId, firstName: 'Past', lastName: 'Balance', gender: 'FEMALE', phone: '0261234987', occupation: 'Trader', officerId: officer.id });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const loan = await manager.post('/loans', { customerId: c.body.data.id, productId: p.body.data.id, principal: '1000', instalments: 4, frequency: 'WEEKLY' });
    expect(loan.status, JSON.stringify(loan.body)).toBe(201);
    const id = loan.body.data.id;
    const upfront = await admin.post(`/loans/${id}/upfront-payment`, { method: 'CASH' });
    expect([201, 400, 409], JSON.stringify(upfront.body)).toContain(upfront.status);
    expect((await admin.post(`/loans/${id}/approve`)).status).toBe(200);
    const start = addDays(today(), -20);
    await Loan.update({ applicationDate: start }, { where: { id } }); // as if applied for then
    const paidOut = await admin.post(`/loans/${id}/disburse`, { method: 'CASH', disbursementDate: start });
    expect(paidOut.status, JSON.stringify(paidOut.body)).toBe(200);
    const paid = await admin.post(`/loans/${id}/repayments`, { amount: '400', method: 'CASH', paymentDate: today() });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);

    // As at 3 days after the first due date (read from the schedule: a holiday or weekend moves it, e.g. Farmers' Day).
    const firstDue = (await admin.get(`/loans/${id}/schedule`)).body.data.find((r) => r.instalmentNo === 1).dueDate;
    const asAt = addDays(firstDue, 3);
    expect(asAt < today()).toBe(true);
    const now = await download(manager);
    const before = await download(manager, `&from=${start}&to=${asAt}`);
    expect(before.at('LOANS OUSTANDING', 'B3')).toBe('Past Balance');
    expect(before.at('LOANS OUSTANDING', 'G3')).toBe(1000);
    expect(before.at('LOAN CLASSIFICATION', 'C6')).toBe(1000); // the first instalment was 3 days late then
    expect(now.at('LOANS OUSTANDING', 'G3')).toBeLessThan(1000);
    expect(before.at('LOAN DISBURSED', 'B3')).toBe('Past Balance');
    // A branch manager doesn't see payroll: the staff list is left blank.
    expect(now.at('MANAGEMENT STAFF PROFILE', 'B3')).toBeNull();
  });

  it('refuses a period that has not ended', async () => {
    expect((await admin.get(`/reports/bog-return?to=${addDays(today(), 1)}`)).status).toBe(400);
  });
});
