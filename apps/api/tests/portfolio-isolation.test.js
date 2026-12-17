/**
 * A loan officer reaches only the customers assigned to them, even inside their own branch.
 *
 * Officer A's customer (with savings, a deposit, a running loan, a repayment and a follow-up note) must never
 * appear in anything officer B can read: every GET route in the API is called as officer B, the ones that
 * take an id with officer A's ids, and every report. A manager can move the customer to officer B, after
 * which B sees them and A no longer does.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';

const PASS = 'Isolate-pass-2026!';
let admin, mgr, offA, offB, cash, branchId, offAId, offBId;
const A = {}; // officer A's customer and records

// Every router the API mounts, with its prefix (from src/app.js).
const SRC = path.resolve(import.meta.dirname, '../src');
async function routers() {
  const appJs = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
  const imports = Object.fromEntries([...appJs.matchAll(/import (\w+)(?:, \{[^}]*\})? from '\.\/(modules\/[^']+)'/g)].map((m) => [m[1], m[2]]));
  const out = [];
  for (const [, prefix, name] of appJs.matchAll(/v1\.use\('([^']+)', (?:\w+, )*(\w+)\)/g)) {
    if (!imports[name] || ['/auth', '/branding', '/momo/callback'].includes(prefix)) continue;
    const mod = await import(path.join(SRC, imports[name]));
    out.push([prefix, mod.default]);
  }
  return out;
}

function getPaths(prefix, router) {
  const paths = [];
  for (const layer of router.stack) if (layer.route?.methods?.get && typeof layer.route.path === 'string') paths.push(prefix + (layer.route.path === '/' ? '' : layer.route.path));
  return paths;
}

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { name: 'Isolation Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return [r.body.data.id, as(await login(email, PASS))];
  };
  [offAId, offA] = await mk('Iso Officer A', 'iso.a@test.local', 'LOAN_OFFICER');
  [offBId, offB] = await mk('Iso Officer B', 'iso.b@test.local', 'LOAN_OFFICER');
  [, mgr] = await mk('Iso Manager', 'iso.mgr@test.local', 'BRANCH_MANAGER');
  [, cash] = await mk('Iso Cashier', 'iso.cash@test.local', 'CASHIER');
  const productId = (await admin.post('/products', { name: 'Isolation Weekly', minPrincipal: '100', maxPrincipal: '10000', minInstalments: 1, maxInstalments: 20, frequencies: ['WEEKLY'], ratePct: '20', rateBasis: 'PER_LOAN' })).body.data.id;

  const c = await offA.post('/customers', { branchId, firstName: 'Zipporah', lastName: 'Isolated', phone: '0249876501', openSavings: true });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  A.customer = c.body.data;
  expect(A.customer.officerId).toBe(offAId);
  A.savingsId = (await offA.get(`/customers/${A.customer.id}`)).body.data.accounts[0].id;
  expect((await cash.post(`/accounts/${A.savingsId}/deposit`, { amount: '40', method: 'CASH' })).status).toBe(201);
  const loan = await offA.post('/loans', { customerId: A.customer.id, productId, principal: '800', instalments: 4, frequency: 'WEEKLY' });
  expect(loan.status, JSON.stringify(loan.body)).toBe(201);
  A.loan = loan.body.data;
  expect((await mgr.post(`/loans/${A.loan.id}/approve`)).status).toBe(200);
  expect((await cash.post(`/loans/${A.loan.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  const pay = await cash.post(`/loans/${A.loan.id}/repayments`, { amount: '20', method: 'CASH' });
  expect(pay.status, JSON.stringify(pay.body)).toBe(201);
  A.repayment = pay.body.data;
  const note = await offA.post(`/ops/loans/${A.loan.id}/actions`, { type: 'CALL', note: 'Isolation note' });
  expect(note.status, JSON.stringify(note.body)).toBe(201);
  // Officer B has a customer of their own in the same branch.
  expect((await offB.post('/customers', { branchId, firstName: 'Bertha', lastName: 'Ownb', phone: '0249876502' })).status).toBe(201);
});

const leaks = (body) => {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? '');
  return [A.customer.customerNo, A.customer.phone, 'Zipporah', A.loan.loanNo, A.repayment.receiptNo].filter((s) => s && text.includes(s));
};

describe('a loan officer sees only their own customers', () => {
  it('officer A sees their customer, officer B does not (lists and searches)', async () => {
    expect((await offA.get('/customers?pageSize=100')).body.data.some((c) => c.id === A.customer.id)).toBe(true);
    for (const url of ['/customers?pageSize=100', '/customers?q=Zipporah', `/customers?q=${A.customer.phone}`, '/loans?pageSize=100', `/loans?q=${A.loan.loanNo}`, '/loans?status=ACTIVE&withDue=true&pageSize=100', `/receipts?q=${A.repayment.receiptNo}`]) {
      const r = await offB.get(url);
      expect(leaks(r.body), url).toEqual([]);
    }
  });

  it('no GET route in the API shows officer A\'s customer to officer B', async () => {
    // An :id after one of these path segments is filled with officer A's record of that kind.
    const ids = { customers: A.customer.id, loans: A.loan.id, accounts: A.savingsId, repayments: A.repayment.id };
    const checked = [];
    const found = [];
    for (const [prefix, router] of await routers()) {
      for (const p of getPaths(prefix, router)) {
        let url = p;
        let owned = false;
        if (url.includes(':')) {
          url = url.replace(/\/(customers|loans|accounts|repayments)\/:id\b/, (_m, kind) => { owned = true; return `/${kind}/${ids[kind]}`; });
          if (url.includes(':')) continue;
        }
        if (url === '/reports/:key') continue;
        const r = await offB.get(url);
        checked.push(url);
        if (r.status < 400 && leaks(r.text).length) found.push(`${url} → ${leaks(r.text).join(', ')}`);
        if (owned && r.status < 400) found.push(`${url} answered ${r.status} for another officer's record`);
      }
    }
    expect(checked.length).toBeGreaterThan(60);
    expect(checked.filter((u) => /\/(customers|loans|accounts|repayments)\/\d+/.test(u)).length).toBeGreaterThan(15);
    expect(found).toEqual([]);
    // The check itself works: officer A (and the branch manager) do see the customer.
    expect(leaks((await offA.get('/customers?pageSize=100')).body)).not.toEqual([]);
    expect(leaks((await mgr.get(`/receipts?q=${A.repayment.receiptNo}`)).body)).not.toEqual([]);
    expect(leaks((await offA.get('/loans?status=ACTIVE&withDue=true&pageSize=100')).body)).not.toEqual([]);
  });

  it('no report shows officer A\'s customer to officer B', async () => {
    const reports = (await offB.get('/reports')).body.data;
    expect(reports.length).toBeGreaterThan(10);
    const found = [];
    for (const r of reports) {
      const qs = new URLSearchParams({ branchId: String(branchId), customerId: String(A.customer.id), loanId: String(A.loan.id), accountId: String(A.savingsId) });
      const res = await offB.get(`/reports/${r.key}?${qs}`);
      if (res.status < 400 && leaks(res.body).length) found.push(`${r.key} → ${leaks(res.body).join(', ')}`);
      const plain = await offB.get(`/reports/${r.key}`);
      if (plain.status < 400 && leaks(plain.body).length) found.push(`${r.key} (no filter) → ${leaks(plain.body).join(', ')}`);
    }
    expect(found).toEqual([]);
  });

  it('officer B cannot act on officer A\'s customer', async () => {
    expect((await offB.post(`/loans/${A.loan.id}/repayments`, { amount: '5', method: 'CASH' })).status).toBe(403);
    expect((await offB.put(`/customers/${A.customer.id}`, { phone: '0249999999' })).status).toBe(403);
    expect((await offB.post('/loans', { customerId: A.customer.id, productId: A.loan.productId, principal: '500', instalments: 2, frequency: 'WEEKLY' })).status).toBe(403);
    expect((await offB.post(`/accounts/${A.savingsId}/deposit`, { amount: '5', method: 'CASH' })).status).toBe(403);
  });

  it('the transfer page\'s counts are for managers only and add up', async () => {
    expect((await offA.get('/customers/officer-counts')).status).toBe(403);
    const counts = (await mgr.get('/customers/officer-counts')).body.data;
    const a = counts.officers.find((o) => o.id === offAId);
    const b = counts.officers.find((o) => o.id === offBId);
    expect(a).toMatchObject({ customers: 1, withOpenLoans: 1, active: true });
    expect(b).toMatchObject({ customers: 1, withOpenLoans: 0 });
    expect(counts.officers.every((o) => o.branchId === branchId)).toBe(true); // a manager sees their branch
    const list = (await mgr.get(`/customers?officerId=${offAId}&withLoans=true`)).body.data;
    expect(list).toHaveLength(1);
    expect(list[0].openLoans).toMatchObject({ count: 1, owed: expect.any(Number) });
    expect(list[0].openLoans.owed).toBeGreaterThan(0);
    expect((await mgr.get(`/customers?officerId=${offAId}`)).body.data[0].openLoans).toBeUndefined();
  });

  it('only staff above loan officer transfer customers; afterwards B has them and A does not', async () => {
    expect((await offA.post('/customers/assign-officer', { customerIds: [A.customer.id], officerId: offBId })).status).toBe(403);
    expect((await offB.post('/customers/assign-officer', { customerIds: [A.customer.id], officerId: offBId })).status).toBe(403);
    expect((await offA.put(`/customers/${A.customer.id}`, { officerId: offBId })).body.data?.officerId ?? offAId).toBe(offAId);
    const r = await mgr.post('/customers/assign-officer', { customerIds: [A.customer.id], officerId: offBId, reason: 'Officer A moved to recovery' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ assigned: 1, loansMoved: 1 });
    expect((await offB.get(`/customers/${A.customer.id}`)).status).toBe(200);
    expect((await offB.get(`/loans/${A.loan.id}`)).status).toBe(200);
    expect((await offA.get(`/customers/${A.customer.id}`)).status).toBe(403);
    expect((await offA.get('/loans?status=ACTIVE&withDue=true&pageSize=100')).body.data.some((l) => l.id === A.loan.id)).toBe(false);
    const after = (await mgr.get('/customers/officer-counts')).body.data.officers;
    expect(after.find((o) => o.id === offAId)).toMatchObject({ customers: 0, withOpenLoans: 0 });
    expect(after.find((o) => o.id === offBId)).toMatchObject({ customers: 2, withOpenLoans: 1 });
  });
});
