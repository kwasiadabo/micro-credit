/**
 * Investments: products, investors, capture and approval (four eyes), the payment schedule, payouts with
 * withholding tax, maturity (pay out, roll over principal, roll over all), early closing at the lower rate,
 * rejection, reports, and the books balancing throughout.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { addMonths, daysBetween } from '@mc/shared';
import { as, login } from './helpers.js';

const PASS = 'Invest-pass-2026';
let admin, manager, cashier, officer, branchId, productId;
const today = () => new Date().toISOString().slice(0, 10);
const interest = (amount, rate, from, to) => Math.round((amount * rate * daysBetween(from, to)) / 100 / 365);
const wht = (i, pct = 8) => Math.round((i * pct) / 100);

async function investor(name, extra = {}) {
  const r = await cashier.post('/investments/investors', { name, phone: `024${String(Math.floor(1000000 + Math.random() * 8999999))}`, idType: 'GHANA_CARD', idNumber: 'GHA-123456789-0', payoutMethod: 'MOBILE_MONEY', momoNumber: '0244000000', ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
}
async function capture(who, body) {
  const r = await who.post('/investments', { productId, fundedBy: 'CASH', maturityInstruction: 'PAYOUT', ...body });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
}
const approve = async (inv) => {
  const r = await admin.post(`/investments/${inv.id}/approve`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.data;
};
const detail = async (id) => (await admin.get(`/investments/${id}`)).body.data;
const pay = async (paymentId, who = cashier, body = { method: 'MOBILE_MONEY', reference: 'MM-1' }) => {
  const r = await who.post(`/investments/payments/${paymentId}/pay`, body);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.data;
};
const booksBalance = async () => {
  const c = (await admin.get('/accounting/status')).body.data.control;
  if (!c.open) return;
  // Only the investment checks: other suites (e.g. data import after the books open) can move the others.
  const mine = c.checks.filter((x) => ['investors', 'investmentInterest'].includes(x.key));
  expect(mine).toHaveLength(2);
  for (const x of mine) expect(x.ok, JSON.stringify(x)).toBe(true);
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'INV', name: 'Investment Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Ivy Manager', 'i.manager@test.local', 'BRANCH_MANAGER');
  cashier = await mk('Isaac Cashier', 'i.cashier@test.local', 'CASHIER');
  officer = await mk('Ian Officer', 'i.officer@test.local', 'LOAN_OFFICER');
});

describe('investments', () => {
  it('products: terms with a rate each, payout options and the early-closing rate (administrators)', async () => {
    const body = { name: 'Fixed Income Note', terms: [{ months: 12, ratePct: 28 }, { months: 3, ratePct: 20 }, { months: 6, ratePct: 24 }], payoutOptions: ['MATURITY', 'MONTHLY', 'QUARTERLY'], minAmount: '1000', earlyRatePct: 10 };
    expect((await manager.post('/investments/products', body)).status).toBe(403);
    expect((await admin.post('/investments/products', { ...body, terms: [{ months: 3, ratePct: 20 }, { months: 3, ratePct: 21 }] })).status).toBe(400);
    const r = await admin.post('/investments/products', body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ code: 'FIXED-INCOME-NOTE', payoutOptions: 'MATURITY,MONTHLY,QUARTERLY', minAmount: 100_000 });
    expect(r.body.data.terms.map((t) => t.months)).toEqual([3, 6, 12]);
    productId = r.body.data.id;
    expect((await admin.put('/investments/settings', { whtPct: 8 })).status).toBe(200);
    expect((await cashier.get('/investments/settings')).body.data.whtPct).toBe(8);
    expect((await officer.get('/investments/products')).status).toBe(403); // loan officers have no access
  });

  it('investors: registered in the branch; exemption needs a reason', async () => {
    expect((await cashier.post('/investments/investors', { name: 'No Reason', phone: '0244111111', whtExempt: true })).status).toBe(400);
    const i = await investor('Abena Mensah', { email: '', tin: 'P0012345678' });
    expect(i).toMatchObject({ investorNo: expect.stringMatching(/^INV\d{6}$/), branchId, type: 'INDIVIDUAL' });
    const list = (await cashier.get('/investments/investors?q=abena mensah')).body.data;
    expect(list.map((x) => x.id)).toContain(i.id);
    expect((await officer.get('/investments/investors')).status).toBe(403);
  });

  it('monthly interest: captured, approved by someone else, paid with tax withheld', async () => {
    const inv0 = await investor('Kwesi Monthly');
    expect((await cashier.post('/investments', { investorId: inv0.id, productId, amount: '5000', termMonths: 9, payoutFrequency: 'MONTHLY', fundedBy: 'CASH' })).status).toBe(400); // 9 months not offered
    expect((await cashier.post('/investments', { investorId: inv0.id, productId, amount: '500', termMonths: 6, payoutFrequency: 'MONTHLY', fundedBy: 'CASH' })).status).toBe(400); // under the minimum
    const start = addMonths(today(), -2);
    expect((await cashier.post('/investments', { investorId: inv0.id, productId, amount: '10000', termMonths: 6, payoutFrequency: 'MONTHLY', fundedBy: 'CASH', receivedDate: start })).status).toBe(403); // cashier can't backdate 2 months
    const inv = await capture(manager, { investorId: inv0.id, amount: '10000', termMonths: 6, payoutFrequency: 'MONTHLY', receivedDate: start, reference: 'Cash at counter' });
    expect(Number(inv.ratePct)).toBe(24);
    expect(inv).toMatchObject({ status: 'PENDING', receiptNo: expect.stringMatching(/^IR\d{7}$/), maturityDate: addMonths(start, 6) });
    expect((await manager.post(`/investments/${inv.id}/approve`)).status).toBe(403); // not the capturer
    expect((await cashier.post(`/investments/${inv.id}/approve`)).status).toBe(403); // no permission
    expect((await manager.get(`/investments/${inv.id}/receipt`)).status).toBe(200);
    const a = await approve(inv);
    expect(a.status).toBe('ACTIVE');
    expect(a.payments).toHaveLength(6);
    const first = a.payments[0];
    const i1 = interest(1_000_000, 24, start, addMonths(start, 1));
    expect(first).toMatchObject({ kind: 'INTEREST', status: 'DUE', interest: i1, wht: wht(i1), net: i1 - wht(i1), principal: 0 });
    expect(a.payments[1].status).toBe('DUE');
    expect(a.payments[2].status).toBe('SCHEDULED');
    expect(a.payments[5]).toMatchObject({ kind: 'MATURITY', principal: 1_000_000 });
    expect(a.expectedInterest).toBe(a.payments.reduce((t, p) => t + p.interest, 0));
    expect((await manager.get(`/investments/${inv.id}/certificate`)).status).toBe(200);

    const due = (await cashier.get('/investments/payouts')).body.data.filter((p) => p.investmentId === inv.id);
    expect(due).toHaveLength(2);
    const paid = await pay(first.id);
    expect(paid).toMatchObject({ status: 'PAID', adviceNo: expect.stringMatching(/^IP\d{7}$/), method: 'MOBILE_MONEY' });
    expect((await cashier.post(`/investments/payments/${first.id}/pay`, { method: 'CASH' })).status).toBe(409); // only once
    expect((await cashier.post(`/investments/payments/${a.payments[3].id}/pay`, { method: 'CASH' })).status).toBe(409); // not due yet
    expect((await cashier.get(`/investments/payments/${first.id}/advice`)).status).toBe(200);
    const s = (await cashier.get('/investments/summary')).body.data;
    expect(s.payoutsDue).toBeGreaterThanOrEqual(1);
    await booksBalance();
  });

  it('at maturity: paid out, principal and the interest', async () => {
    const inv0 = await investor('Ama Payout');
    const start = addMonths(today(), -3);
    const a = await approve(await capture(manager, { investorId: inv0.id, amount: '2000', termMonths: 3, payoutFrequency: 'MATURITY', receivedDate: start }));
    expect(a.status).toBe('PAYOUT_DUE');
    expect(a.closeType).toBe('MATURITY');
    const i = interest(200_000, 20, start, today());
    expect(a.payments).toHaveLength(1);
    expect(a.payments[0]).toMatchObject({ kind: 'MATURITY', status: 'DUE', interest: i, wht: wht(i), principal: 200_000, net: 200_000 + i - wht(i) });
    await pay(a.payments[0].id, cashier, { method: 'CASH' });
    expect((await detail(a.id)).status).toBe('CLOSED');
    await booksBalance();
  });

  it('at maturity: rolled over with the interest, or the principal only (interest paid)', async () => {
    const inv0 = await investor('Yaw Rollover');
    const start = addMonths(today(), -3);
    const all = await approve(await capture(manager, { investorId: inv0.id, amount: '3000', termMonths: 3, payoutFrequency: 'MATURITY', maturityInstruction: 'ROLLOVER_ALL', receivedDate: start }));
    const i = interest(300_000, 20, start, today());
    expect(all).toMatchObject({ status: 'CLOSED', closeType: 'ROLLOVER', rolledInto: { investmentNo: expect.any(String) } });
    expect(all.payments[0].status).toBe('ROLLED');
    const next = await detail(all.rolledIntoId);
    expect(next).toMatchObject({ status: 'ACTIVE', amount: 300_000 + i - wht(i), fundedBy: 'ROLLOVER', startDate: today(), maturityDate: addMonths(today(), 3), rolloverOf: { id: all.id }, standardRatePct: null });
    expect(Number(next.ratePct)).toBe(20); // booked at the standard rate: the product's rate for the term

    const prin = await approve(await capture(manager, { investorId: inv0.id, amount: '3000', termMonths: 3, payoutFrequency: 'MATURITY', maturityInstruction: 'ROLLOVER_PRINCIPAL', receivedDate: start }));
    expect(prin).toMatchObject({ status: 'PAYOUT_DUE', closeType: 'ROLLOVER' });
    expect(prin.payments[0]).toMatchObject({ status: 'DUE', principal: 0, net: i - wht(i) });
    expect((await detail(prin.rolledIntoId)).amount).toBe(300_000);
    await pay(prin.payments[0].id);
    expect((await detail(prin.id)).status).toBe('CLOSED');
    await booksBalance();
  });

  it('early closing: asked for, approved by someone else, interest worked out again at the lower rate', async () => {
    const inv0 = await investor('Efua Early');
    const start = addMonths(today(), -2);
    const a = await approve(await capture(manager, { investorId: inv0.id, amount: '10000', termMonths: 12, payoutFrequency: 'MONTHLY', receivedDate: start }));
    await pay(a.payments[0].id); // first month's interest paid at 28%; the second is due, unpaid
    const credited = a.payments[0].interest + a.payments[1].interest;
    const q = (await cashier.get(`/investments/${a.id}/early-quote`)).body.data;
    const earned = interest(1_000_000, 10, start, today());
    expect(q).toMatchObject({ earned, credited, interest: earned - credited, principal: 1_000_000, earlyRatePct: 10 });
    expect(q.interest).toBeLessThan(0); // more was credited at 28% than is earned at 10%
    expect(q.net).toBe(1_000_000 + q.interest - q.wht);

    expect((await cashier.post(`/investments/${a.id}/early-close`, { reason: 'no' })).status).toBe(422);
    const r = await cashier.post(`/investments/${a.id}/early-close`, { reason: 'Investor needs the money for school fees' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.earlyCloseRequest).toMatchObject({ reason: 'Investor needs the money for school fees' });
    expect((await cashier.post(`/investments/${a.id}/early-close`, { reason: 'Asked again' })).status).toBe(409);
    expect((await manager.get('/investments?earlyClosePending=true')).body.data.map((x) => x.id)).toContain(a.id);
    const d = await manager.post(`/investments/${a.id}/early-close/decide`, { approve: true });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.data).toMatchObject({ status: 'PAYOUT_DUE', closeType: 'EARLY', closedDate: today() });
    const rows = d.body.data.payments;
    expect(rows.filter((p) => p.status === 'CANCELLED')).toHaveLength(10);
    const early = rows.find((p) => p.kind === 'EARLY_CLOSE');
    expect(early).toMatchObject({ status: 'DUE', interest: q.interest, principal: 1_000_000, net: q.net });
    // The unpaid second month is still owed; pay both and the investment closes.
    await pay(rows[1].id);
    await pay(early.id, manager, { method: 'CASH' });
    expect((await detail(a.id)).status).toBe('CLOSED');
    await booksBalance();
  });

  it('the maturity instruction can be changed before maturity, asked for and approved by different people', async () => {
    const inv0 = await investor('Kojo Change');
    const a = await approve(await capture(cashier, { investorId: inv0.id, amount: '4000', termMonths: 3, payoutFrequency: 'MATURITY', maturityInstruction: 'PAYOUT' }));
    expect((await officer.post(`/investments/${a.id}/instruction`, { instruction: 'ROLLOVER_ALL', reason: 'Investor phoned' })).status).toBe(403);
    expect((await cashier.post(`/investments/${a.id}/instruction`, { instruction: 'PAYOUT', reason: 'Same as now' })).status).toBe(400);
    const r = await cashier.post(`/investments/${a.id}/instruction`, { instruction: 'ROLLOVER_ALL', reason: 'Investor phoned to reinvest' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ maturityInstruction: 'PAYOUT', instructionChange: { status: 'PENDING', from: 'PAYOUT', to: 'ROLLOVER_ALL', requestedByName: 'Isaac Cashier' } });
    expect((await cashier.post(`/investments/${a.id}/instruction`, { instruction: 'ROLLOVER_PRINCIPAL', reason: 'Asked again' })).status).toBe(409);
    expect((await cashier.post(`/investments/${a.id}/early-close`, { reason: 'Close it instead' })).status).toBe(409); // decide the change first
    expect((await manager.get('/investments?changePending=true')).body.data.map((x) => x.id)).toContain(a.id);
    expect((await manager.get('/investments/summary')).body.data.changePending).toBeGreaterThanOrEqual(1);
    expect((await cashier.post(`/investments/${a.id}/instruction/decide`, { approve: true })).status).toBe(403); // no permission
    const d = await manager.post(`/investments/${a.id}/instruction/decide`, { approve: true, notes: 'Confirmed by phone' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.data).toMatchObject({ maturityInstruction: 'ROLLOVER_ALL', instructionChange: { status: 'APPROVED', decidedByName: 'Ivy Manager' } });
    expect((await admin.get(`/audit?action=investment.instruction_change`)).body.data.length).toBeGreaterThan(0);

    // The one who asked can't approve; a decline leaves the instruction as it was.
    await manager.post(`/investments/${a.id}/instruction`, { instruction: 'ROLLOVER_PRINCIPAL', reason: 'Manager asking this time' });
    expect((await manager.post(`/investments/${a.id}/instruction/decide`, { approve: true })).status).toBe(403);
    const no = await admin.post(`/investments/${a.id}/instruction/decide`, { approve: false, notes: 'Investor did not confirm' });
    expect(no.body.data).toMatchObject({ maturityInstruction: 'ROLLOVER_ALL', instructionChange: { status: 'DECLINED' } });

    // At maturity it is too late; a change still waiting lapses and the instruction in force is carried out.
    const start = addMonths(today(), -3);
    const m = await approve(await capture(manager, { investorId: inv0.id, amount: '4000', termMonths: 3, payoutFrequency: 'MATURITY', maturityInstruction: 'PAYOUT', receivedDate: start }));
    expect(m.status).toBe('PAYOUT_DUE');
    expect((await cashier.post(`/investments/${m.id}/instruction`, { instruction: 'ROLLOVER_ALL', reason: 'Too late now' })).status).toBe(409);
  });

  it('a rate agreed with the investor: with a reason, within the product ceiling, and never more when closed early', async () => {
    const inv0 = await investor('Nana Negotiates');
    const body = { investorId: inv0.id, productId, amount: '20000', termMonths: 6, payoutFrequency: 'MATURITY', fundedBy: 'CASH', maturityInstruction: 'PAYOUT' };
    expect((await cashier.post('/investments', { ...body, ratePct: 26 })).status).toBe(400); // a reason is needed
    // The product's ceiling.
    const p = (await admin.get('/investments/products')).body.data.find((x) => x.id === productId);
    const put = (max) => admin.put(`/investments/products/${productId}`, { name: p.name, terms: p.terms, payoutOptions: p.payoutOptions.split(','), minAmount: '1000', earlyRatePct: 10, maxRatePct: max });
    expect((await put(26)).status).toBe(200);
    expect((await cashier.post('/investments', { ...body, ratePct: 27, rateReason: 'Large amount' })).status).toBe(400);
    const pv = (await cashier.get(`/investments/preview?productId=${productId}&termMonths=6&amount=20000&payoutFrequency=MATURITY&ratePct=26`)).body.data;
    expect(pv).toMatchObject({ ratePct: 26, standardRatePct: 24, maxRatePct: 26 });
    const neg = await capture(cashier, { ...body, ratePct: 26, rateReason: 'Large amount, two-year relationship' });
    expect(Number(neg.ratePct)).toBe(26);
    expect(Number(neg.standardRatePct)).toBe(24);
    expect(neg.rateReason).toBe('Large amount, two-year relationship');
    const a = await approve(neg);
    expect(a.payments[0].interest).toBe(interest(2_000_000, 26, a.startDate, a.maturityDate));
    // Same as the standard rate: nothing recorded as agreed.
    const std = await capture(cashier, { ...body, ratePct: 24 });
    expect(std.standardRatePct).toBeNull();
    // Agreed below the early-closing rate: closing early uses the lower one.
    const low = await approve(await capture(manager, { ...body, amount: '5000', ratePct: 8, rateReason: 'Staff welfare fund', receivedDate: addMonths(today(), -1) }));
    const q = (await cashier.get(`/investments/${low.id}/early-quote`)).body.data;
    expect(q.earlyRatePct).toBe(8);
    expect(q.earned).toBe(interest(500_000, 8, low.startDate, today()));
    const reg = (await manager.get('/reports/investment-register?q=Nana Negotiates')).body.data.rows;
    expect(reg.some((r) => r.standard === '24 (agreed)')).toBe(true);
    // At maturity a rollover keeps the agreed rate; the product's rate is kept beside it.
    const rolled = await approve(await capture(manager, { ...body, amount: '3000', ratePct: 26, rateReason: 'Loyal investor', maturityInstruction: 'ROLLOVER_ALL', receivedDate: addMonths(today(), -6) }));
    expect(rolled.status).toBe('CLOSED');
    const next = await detail(rolled.rolledIntoId);
    expect(Number(next.ratePct)).toBe(26);
    expect(Number(next.standardRatePct)).toBe(24);
    expect(next.rateReason).toMatch(new RegExp(`^Agreed rate kept from ${rolled.investmentNo}: Loyal investor`));
    expect(next.payments.at(-1).interest).toBe(interest(next.amount, 26, next.startDate, next.maturityDate));
    expect((await put(null)).status).toBe(200);
    await booksBalance();
  });

  it('rejected: the money is handed back; exempt investors pay no tax', async () => {
    const inv0 = await investor('Kofi Reject');
    const inv = await capture(cashier, { investorId: inv0.id, amount: '1500', termMonths: 3, payoutFrequency: 'MATURITY' });
    expect((await manager.post(`/investments/${inv.id}/reject`, { reason: 'Source of funds not shown' })).status).toBe(200);
    expect((await detail(inv.id))).toMatchObject({ status: 'REJECTED', rejectedReason: 'Source of funds not shown' });
    expect((await manager.post(`/investments/${inv.id}/approve`)).status).toBe(409);

    const ex = await investor('Church Fund', { type: 'COMPANY', whtExempt: true, whtExemptReason: 'Registered charity, GRA exemption letter', contactPerson: 'Rev. Owusu' });
    const e = await capture(cashier, { investorId: ex.id, amount: '5000', termMonths: 3, payoutFrequency: 'MONTHLY' });
    expect(Number(e.whtPct)).toBe(0);
    const a = await approve(e);
    expect(a.payments.every((p) => p.wht === 0)).toBe(true);
    await booksBalance();
  });

  it('reports: register, maturities, interest, payments, investor statement, withholding tax', async () => {
    const inv0 = (await cashier.get('/investments/investors?q=Kwesi Monthly')).body.data[0];
    const reg = (await manager.get('/reports/investment-register')).body.data;
    expect(reg.rows.length).toBeGreaterThanOrEqual(6);
    expect(reg.rows.some((r) => r.status === 'Rejected')).toBe(true);
    const mat = (await manager.get(`/reports/investment-maturities?from=${today()}&to=${addMonths(today(), 6)}`)).body.data;
    expect(mat.rows.length).toBeGreaterThan(0);
    const int = (await manager.get('/reports/investment-interest')).body.data;
    expect(int.rows.find((r) => r.investor === 'Kwesi Monthly').payable).toBeGreaterThan(0);
    const pays = (await manager.get(`/reports/investment-payments?from=${addMonths(today(), -3)}&to=${today()}`)).body.data;
    expect(pays.rows.some((r) => r.status === 'Paid')).toBe(true);
    expect((await manager.get('/reports/investor-statement')).status).toBe(400);
    const st = (await manager.get(`/reports/investor-statement?investorId=${inv0.id}`)).body.data;
    expect(st.title).toMatch(/Kwesi Monthly/);
    expect(st.rows[0].invested).toBe(1_000_000);
    const w = (await manager.get(`/reports/investment-wht?from=${addMonths(today(), -3)}&to=${today()}`)).body.data;
    expect(w.rows.length).toBeGreaterThan(0);
    expect(w.totals.wht).toBe(w.rows.reduce((t, r) => t + r.wht, 0));
    for (const key of ['investment-register', 'investment-maturities', 'investment-wht']) for (const format of ['pdf', 'xlsx']) expect((await manager.get(`/reports/${key}?format=${format}`)).status).toBe(200);
    expect((await officer.get('/reports/investment-register')).status).toBe(403);
    // The block on the main dashboard.
    const dash = (await manager.get('/investments/dashboard')).body.data;
    expect(dash.fundsHeld).toBeGreaterThan(0);
    expect(dash.running).toBeGreaterThan(0);
    expect(dash.payouts.count).toBeGreaterThan(0);
    expect(dash.trend).toHaveLength(6);
    expect(dash.trend.at(-1).invested + dash.trend.at(-2).invested + dash.trend.at(-3).invested + dash.trend.at(-4).invested).toBeGreaterThan(0);
    expect(dash.duePayouts.length).toBeGreaterThan(0);
    expect((await officer.get('/investments/dashboard')).status).toBe(403);
    const list = (await admin.get('/reports')).body.data;
    expect(list.filter((r) => r.category === 'Investments')).toHaveLength(6);
  });
});
