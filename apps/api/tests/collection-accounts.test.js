/** Daily accounts: what a loan officer hands over, checked against what was recorded. */
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, FEATURES } from '@mc/shared';
import { today } from '../src/lib/time.js';
import { as, login } from './helpers.js';

const PASS = 'Daily-pass-2026!';
const T = today();
let admin, manager, accountant, officer, officer2, cashier, otherManager;
let officerId, officer2Id, loan, loan2;

const detail = async (who = manager, id = officerId) => (await who.get(`/collections/accounts/${id}?date=${T}`)).body.data;
const row = async (id = officerId, who = manager) => (await who.get(`/collections/accounts?date=${T}`)).body.data.rows.find((r) => r.officerId === id);
const take = (who, body, id = officerId) => who.put(`/collections/accounts/${id}`, { date: T, declared: {}, ...body });
const pay = async (who, l, amount, method = 'CASH') => {
  const r = await who.post(`/loans/${l.id}/repayments`, { amount, method, paymentDate: T });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  const branch = async (code) => (await admin.post('/branches', { code, name: `${code} Branch` })).body.data.id;
  const b1 = await branch('DA1');
  const b2 = await branch('DA2');
  const mk = async (name, email, role, branchId) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, ...(branchId && { branchId }), password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return [as(await login(email, PASS)), r.body.data.id];
  };
  [manager] = await mk('Dede Manager', 'da.manager@test.local', 'BRANCH_MANAGER', b1);
  [otherManager] = await mk('Other Manager', 'da.manager2@test.local', 'BRANCH_MANAGER', b2);
  [accountant] = await mk('Abena Accountant', 'da.accountant@test.local', 'ACCOUNTANT');
  [officer, officerId] = await mk('Dela Officer', 'da.officer@test.local', 'LOAN_OFFICER', b1);
  [officer2, officer2Id] = await mk('Dzifa Officer', 'da.officer2@test.local', 'LOAN_OFFICER', b1);
  [cashier] = await mk('Dan Cashier', 'da.cashier@test.local', 'CASHIER', b1);
  const p = await admin.post('/products', {
    code: 'DA-W', name: 'Daily Accounts Weekly', minPrincipal: '100', maxPrincipal: '100000', minInstalments: 2, maxInstalments: 52, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN',
    requireGuarantor: false, defaultDpdThreshold: 30, penaltyMode: 'FIXED_ONCE', penaltyAmount: '20', penaltyGraceDays: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  const active = async (who, phone) => {
    const c = await who.post('/customers', { branchId: b1, firstName: 'Yaa', lastName: 'Daily', gender: 'FEMALE', phone, occupation: 'Trader' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const a = await who.post('/loans', { customerId: c.body.data.id, productId: p.body.data.id, principal: '1000', instalments: 8, frequency: 'WEEKLY' });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect((await manager.post(`/loans/${a.body.data.id}/approve`)).status).toBe(200);
    const d = await cashier.post(`/loans/${a.body.data.id}/disburse`, { method: 'CASH' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    return d.body.data;
  };
  loan = await active(officer, '0244100201');
  loan2 = await active(officer2, '0244100202');
});

describe('daily accounts', () => {
  let cashReceipt, officeReceipt;

  it('lists what each officer recorded, with payments entered by the office apart', async () => {
    expect((await row()).status).toBe('NONE');
    cashReceipt = await pay(officer, loan, '100');
    await pay(officer, loan, '50', 'MOBILE_MONEY');
    officeReceipt = await pay(cashier, loan, '30');
    await pay(officer2, loan2, '70');
    expect(await row()).toMatchObject({ status: 'WAITING', recorded: 15_000, receipts: 2, byOthers: 3_000, declared: null, loans: 15_000, savings: 0, methods: { CASH: 10_000, MOBILE_MONEY: 5_000, BANK_TRANSFER: 0, CHEQUE: 0 } });
    expect(await row(officer2Id)).toMatchObject({ status: 'WAITING', recorded: 7_000, byOthers: 0 });
    const one = (await manager.get(`/collections/accounts?date=${T}&officerId=${officerId}`)).body.data;
    expect(one.rows.map((r) => r.officerId)).toEqual([officerId]);
    expect(one.totals).toMatchObject({ recorded: 15_000, waiting: 1, methods: { CASH: 10_000, MOBILE_MONEY: 5_000 } });
    expect((await otherManager.get(`/collections/accounts?date=${T}&officerId=${officerId}`)).body.data.rows).toEqual([]);
    const d = await detail();
    expect(d.receipts.map((r) => r.amount)).toEqual([10_000, 5_000]);
    expect(d.others).toEqual([expect.objectContaining({ repaymentId: officeReceipt.id, recordedBy: 'Dan Cashier' })]);
  });

  it("Today's collections adds up everything received, against what was due", async () => {
    const r = await manager.get(`/collections/today?date=${T}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const d = r.body.data;
    expect(d.totals).toMatchObject({ collected: 25_000, payments: 4, customers: 2, loans: 25_000, susu: 0, savings: 0, byOfficers: 22_000, byOffice: 3_000, waiting: 2, waitingAmount: 22_000, methods: { CASH: 20_000, MOBILE_MONEY: 5_000 } });
    expect(d.hours.reduce((a, h) => a + h.amount, 0) + d.otherDay).toBe(25_000);
    expect(d.officers.slice(0, 2).map((o) => [o.officerId, o.recorded])).toEqual([[officerId, 15_000], [officer2Id, 7_000]]);
    expect(d.branches).toEqual([expect.objectContaining({ branch: 'DA1 Branch', collected: 25_000, payments: 4 })]);
    expect(d.payments[0]).toMatchObject({ customer: 'Yaa Daily', loanNo: loan2.loanNo, byOfficer: true, amount: 7_000 });
    expect((await otherManager.get(`/collections/today?date=${T}`)).body.data.totals).toMatchObject({ collected: 0, payments: 0 });
    expect((await officer.get('/collections/today')).status).toBe(403);
    expect(d.totals.due).toBe(d.totals.paidOfDue + d.totals.remaining);

    // One officer: what they entered and what their customers paid at the office.
    const one = (await manager.get(`/collections/today?date=${T}&officerId=${officerId}`)).body.data;
    expect(one.totals).toMatchObject({ collected: 18_000, payments: 3, customers: 1, byOfficers: 15_000, byOffice: 3_000, waiting: 1, waitingAmount: 15_000 });
    expect(one.officers.map((o) => o.officerId)).toEqual([officerId]);
    expect(new Set(one.payments.map((p) => p.loanNo))).toEqual(new Set([loan.loanNo]));
    expect((await otherManager.get(`/collections/today?date=${T}&officerId=${officerId}`)).body.data).toMatchObject({ totals: { collected: 0, due: 0 }, officers: [], payments: [] });
  });

  it('only a manager of the branch, the accountant or an administrator takes accounts', async () => {
    for (const who of [officer, cashier]) {
      expect((await who.get(`/collections/accounts?date=${T}`)).status).toBe(403);
      expect((await take(who, { recordedSeen: 15_000 })).status).toBe(403);
    }
    expect((await otherManager.get(`/collections/accounts/${officerId}`)).status).toBe(403);
    expect((await otherManager.get(`/collections/accounts?date=${T}`)).body.data.rows.some((r) => r.officerId === officerId)).toBe(false);
    expect(await row(officerId, accountant)).toBeTruthy();
    expect(await row(officerId, admin)).toBeTruthy();
    expect((await admin.get(`/collections/accounts?date=${addDays(T, 1)}`)).status).toBe(422);
  });

  it('a shortage needs a note; figures not seen are refused', async () => {
    const short = { declared: { CASH: '80', MOBILE_MONEY: '50' }, recordedSeen: 15_000 };
    const noNote = await take(manager, short);
    expect(noNote.status).toBe(400);
    expect((await take(manager, { ...short, recordedSeen: 14_000, notes: 'x' })).body.error.code).toBe('RECORDS_CHANGED');
    const r = await take(manager, { ...short, notes: 'GHS 20 to be paid tomorrow' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.account).toMatchObject({ status: 'SHORT', recorded: 15_000, declared: 13_000, difference: -2_000 });
    expect(await row()).toMatchObject({ status: 'SHORT', difference: -2_000, takenBy: 'Dede Manager' });
  });

  it('a wrong method is caught even when the total agrees', async () => {
    const r = await take(manager, { declared: { CASH: '150' }, recordedSeen: 15_000, notes: 'MoMo was really cash' });
    expect(r.body.data.account).toMatchObject({ status: 'METHOD', difference: 0 });
  });

  it('includes ticked office receipts, agrees, and can be corrected (one account per day)', async () => {
    const bad = await take(accountant, { declared: { CASH: '100', MOBILE_MONEY: '50' }, include: [999_999], recordedSeen: 15_000 });
    expect(bad.status).toBe(409);
    const r = await take(accountant, { declared: { CASH: '130', MOBILE_MONEY: '50' }, include: [officeReceipt.id], recordedSeen: 18_000 });
    expect(r.body.data.account).toMatchObject({ status: 'AGREED', recorded: 18_000, difference: 0, receiptCount: 3 });
    expect(await row()).toMatchObject({ status: 'AGREED', recorded: 18_000, byOthers: 0, takenBy: 'Abena Accountant' });
    const past = await manager.get(`/collections/accounts/history?officerId=${officerId}`);
    expect(past.body.meta.total).toBe(1);
    expect((await manager.get(`/collections/accounts/history?officerId=${officerId}&differences=true`)).body.meta.total).toBe(0);
    expect((await otherManager.get('/collections/accounts/history')).body.meta.total).toBe(0);
  });

  it('flags the account when a receipt is reversed afterwards', async () => {
    expect((await manager.post(`/repayments/${cashReceipt.id}/reverse`, { reason: 'Entered twice by mistake' })).status).toBe(200);
    expect(await row()).toMatchObject({ status: 'CHANGED', recorded: 8_000, declared: 18_000, difference: 10_000 });
    expect((await detail()).changed).toBe(true);
    // Accounted for 180.00; now 250.00 more comes in: only what is above the account is yet to be handed over.
    const before = (await manager.get(`/collections/today?date=${T}`)).body.data.totals;
    expect(before).toMatchObject({ waiting: 1, waitingAmount: 7_000 }); // the other officer
    await pay(officer, loan, '250');
    expect((await manager.get(`/collections/today?date=${T}`)).body.data.totals).toMatchObject({ waiting: 2, waitingAmount: 7_000 + (8_000 + 25_000 - 18_000) });
  });

  it.runIf(!FEATURES.susu)('susu is switched off: no susu accounts, collection, commission or products', async () => {
    expect((await officer2.post('/accounts', { customerId: loan2.customerId, type: 'SUSU', susuDailyAmount: '10' })).body.error.message).toMatch(/not offered/);
    expect((await officer2.get('/savings/susu/sheet')).status).toBe(400);
    expect((await admin.post('/savings/susu/commission')).status).toBe(400);
    expect((await admin.post('/savings/products', { name: 'Market susu', kind: 'SUSU' })).status).toBe(422); // not a kind on offer
    expect((await admin.get('/savings/products')).body.data.some((p) => p.kind === 'SUSU')).toBe(false);
    const balances = (await admin.get('/reports/customer-balances')).body.data;
    expect(balances.columns.map((c) => c.key)).not.toContain('susu');
  });

  it.skipIf(!FEATURES.susu)('counts susu contributions as cash', async () => {
    // Susu is a product the company sets up: none, or none chosen, and the account can't be opened.
    const none = await officer2.post('/accounts', { customerId: loan2.customerId, type: 'SUSU', susuDailyAmount: '10' });
    expect(none.status).toBe(400);
    const product = (await admin.post('/savings/products', { name: 'Market susu', kind: 'SUSU', susuCycleDays: 31, susuCommissionDays: 1 })).body.data;
    expect((await officer2.post('/accounts', { customerId: loan2.customerId, type: 'SUSU', susuDailyAmount: '10' })).body.error.message).toBe('Choose a susu product');
    const s = await officer2.post('/accounts', { customerId: loan2.customerId, type: 'SUSU', savingsProductId: product.id, susuDailyAmount: '10' });
    expect((await officer2.put(`/accounts/${s.body.data.id}`, { savingsProductId: null })).status).toBe(400); // stays on a product
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const c = await officer2.post('/savings/susu/collect', { date: T, items: [{ accountId: s.body.data.id, amount: '10' }] });
    expect(c.status, JSON.stringify(c.body)).toBeLessThan(300);
    expect(await row(officer2Id)).toMatchObject({ recorded: 8_000, receipts: 2, loans: 7_000, savings: 1_000, methods: { CASH: 8_000 } });
    expect((await detail(manager, officer2Id)).receipts[1]).toMatchObject({ kind: 'SUSU', method: 'CASH', amount: 1_000 });
  });
});
