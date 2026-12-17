/**
 * Business sector on customers and loans with the sector concentration report, and the AML/CFT activity report.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';
import { Customer } from '../src/models/index.js';

const PASS = 'Sector-pass-2026';
let admin, manager, officer, cashier;
let branchId, productId;
let seq = 0;

const loanFor = async (first, sector, loanSector) => {
  const c = await officer.post('/customers', { branchId, firstName: first, lastName: 'Sector', phone: `026${String(7100000 + (seq += 1) * 7919).padStart(7, '0')}`, sector });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const l = await officer.post('/loans', { customerId: c.body.data.id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY', ...(loanSector && { sector: loanSector }) });
  expect(l.status, JSON.stringify(l.body)).toBe(201);
  await manager.post(`/loans/${l.body.data.id}/approve`);
  expect((await cashier.post(`/loans/${l.body.data.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  return l.body.data;
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'SEC', name: 'Sector Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Sector Manager', 'sector.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Sector Officer', 'sector.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Sector Cashier', 'sector.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'SEC-W', name: 'Sector Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  productId = p.body.data.id;
});

describe('loans by sector', () => {
  it('a loan takes the customer\'s sector unless one is chosen, and the report flags concentration', async () => {
    expect((await officer.post('/customers', { branchId, firstName: 'Bad', lastName: 'Sector', phone: '0267999001', sector: 'BANKING' })).status).toBe(422);
    const a = await loanFor('Akua', 'COMMERCE');
    const b = await loanFor('Yaw', 'COMMERCE');
    const c = await loanFor('Esi', 'COMMERCE', 'AGRICULTURE');
    expect(a.sector).toBe('COMMERCE');
    expect(c.sector).toBe('AGRICULTURE');
    expect((await officer.get(`/loans/${b.id}`)).body.data.sector).toBe('COMMERCE');

    const r = (await admin.get(`/reports/sector-concentration?branchId=${branchId}`)).body.data;
    const row = (label) => r.rows.find((x) => x.sector === label);
    expect(row('Commerce and finance (trading)')).toMatchObject({ borrowers: 2, loans: 2, ofPortfolio: 66.67, flag: 'Above the limit' });
    expect(row('Agriculture, forestry and fishing')).toMatchObject({ loans: 1, flag: 'Above the limit' }); // 33% > 25%
    expect(r.totals.ofPortfolio).toBe(100);
    expect((await admin.put('/finance/settings', { prudential: { sectorConcentrationPct: 70 } })).status).toBe(200);
    expect((await admin.get(`/reports/sector-concentration?branchId=${branchId}`)).body.data.summary.find((s) => s.label === 'Sectors above the limit').value).toBe(0);
    await admin.put('/finance/settings', { prudential: { sectorConcentrationPct: 25 } });
  });
});

describe('AML/CFT activity report', () => {
  it('counts screening, higher-risk customers and suspicious reports; compliance only', async () => {
    const c = await officer.post('/customers', { branchId, firstName: 'Kwame', lastName: 'Watch', phone: '0267999002' });
    await Customer.update({ amlStatus: 'POSSIBLE_MATCH', amlCheckedAt: new Date(), isPep: true }, { where: { id: c.body.data.id } });
    expect((await officer.post('/compliance/suspicious', { customerId: c.body.data.id, grounds: 'Cash deposits far above declared income' })).status).toBe(201);

    expect((await manager.get(`/reports/aml-activity?branchId=${branchId}`)).status).toBe(403);
    const r = (await admin.get(`/reports/aml-activity?branchId=${branchId}`)).body.data;
    const v = (m) => r.rows.find((x) => x.measure === m)?.count;
    expect(v('New customers taken on')).toBe(4);
    expect(v('Possible matches still waiting for a decision')).toBe(1);
    expect(v('Politically exposed persons')).toBe(1);
    expect(v('Suspicious transaction reports raised')).toBe(1);
    expect(v('Suspicious transaction reports still open')).toBe(1);
    const pdf = await admin.get(`/reports/aml-activity?branchId=${branchId}&format=pdf`);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
  });
});
