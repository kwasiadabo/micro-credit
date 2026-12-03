import { describe, expect, it } from 'vitest';
import { buildSchedule, costOfCredit, periodicRate } from '../src/index.js';

const cal = { weekendDays: [0, 6], holidays: [], shiftRule: 'NEXT' };
const base = { principal: 100_000_00, ratePct: '24', rateBasis: 'PER_ANNUM', frequency: 'MONTHLY', instalments: 12, disbursementDate: '2026-01-15', charges: [] };
const build = (over) => buildSchedule({ ...base, ...over }, cal);

describe('reducing balance', () => {
  it('equal instalments match the annuity formula and repay the principal exactly', () => {
    const s = build({ interestMethod: 'REDUCING' });
    expect(s.rows[0].totalDue).toBe(945_596); // 100,000 at 2% a month over 12 months = 9,455.96
    expect(s.rows[0].interestDue).toBe(200_000); // first month: 2% of the full balance
    expect(s.rows.reduce((a, r) => a + r.principalDue, 0)).toBe(base.principal);
    expect(s.rows.at(-1).principalBalance).toBe(0);
    expect(Math.abs(s.rows.at(-1).totalDue - s.rows[0].totalDue)).toBeLessThanOrEqual(12);
    expect(s.totals.interest).toBe(1_347_153);
  });

  it('equal principal: interest falls with the balance', () => {
    const s = build({ interestMethod: 'REDUCING_PRINCIPAL' });
    expect(s.rows[0].principalDue).toBe(833_333);
    expect(s.rows[0].interestDue).toBe(200_000);
    expect(s.rows[1].interestDue).toBe(183_333);
    expect(s.totals.interest).toBe(1_300_000); // 2% × (12+11+…+1)/12 × 100,000
  });

  it('costs less than flat interest at the same nominal rate', () => {
    expect(build({ interestMethod: 'REDUCING' }).totals.interest).toBeLessThan(build({ interestMethod: 'FLAT' }).totals.interest);
  });

  it('converts rate bases to a periodic rate and refuses a per-loan rate', () => {
    expect(periodicRate({ ratePct: '5', rateBasis: 'PER_MONTH', frequency: 'MONTHLY' })).toBeCloseTo(0.05);
    expect(periodicRate({ ratePct: '2', rateBasis: 'PER_PERIOD', frequency: 'WEEKLY' })).toBeCloseTo(0.02);
    expect(periodicRate({ ratePct: '52', rateBasis: 'PER_ANNUM', frequency: 'WEEKLY' })).toBeCloseTo(0.52 * 7 / 365);
    expect(() => build({ interestMethod: 'REDUCING', rateBasis: 'PER_LOAN' })).toThrow(/flat interest/);
  });

  it('handles a zero rate', () => {
    const s = build({ interestMethod: 'REDUCING', ratePct: '0' });
    expect(s.totals.interest).toBe(0);
    expect(s.rows.reduce((a, r) => a + r.principalDue, 0)).toBe(base.principal);
  });
});

describe('cost of credit (APR)', () => {
  it('a reducing-balance loan with no fees has an APR close to its nominal rate', () => {
    const c = costOfCredit(build({ interestMethod: 'REDUCING' }), { disbursementDate: base.disbursementDate, frequency: 'MONTHLY' });
    expect(c.apr).toBeGreaterThan(23.5);
    expect(c.apr).toBeLessThan(24.6);
    expect(c.effectiveAnnualRate).toBeGreaterThan(c.apr);
  });

  it('flat interest roughly doubles the true rate, and fees raise it further', () => {
    const s = build({ interestMethod: 'FLAT' });
    const plain = costOfCredit(s, { disbursementDate: base.disbursementDate, frequency: 'MONTHLY' });
    expect(plain.apr).toBeGreaterThan(40);
    const withFee = costOfCredit(s, { disbursementDate: base.disbursementDate, frequency: 'MONTHLY', processingFee: 2_000_00 });
    expect(withFee.apr).toBeGreaterThan(plain.apr);
    expect(withFee.totalCostOfCredit).toBe(plain.totalCostOfCredit + 2_000_00);
    expect(withFee.amountReceived).toBe(base.principal - 2_000_00);
  });

  it('counts deducted charges in what the customer receives', () => {
    const s = build({ interestMethod: 'FLAT', charges: [{ code: 'F', name: 'Fee', calcType: 'PERCENT', ratePct: '3', timing: 'UPFRONT_DEDUCTED' }] });
    const c = costOfCredit(s, { disbursementDate: base.disbursementDate, frequency: 'MONTHLY' });
    expect(c.amountReceived).toBe(97_000_00);
    expect(c.totalCostOfCredit).toBe(24_000_00 + 3_000_00);
  });
});

describe('flat instalments', () => {
  it('are equal when the total divides evenly: 2,000 + 520 over 12 is 210.00 each, not 209.99', () => {
    const s = buildSchedule({ principal: 200_000, ratePct: '26', rateBasis: 'PER_LOAN', interestMethod: 'FLAT', frequency: 'MONTHLY', instalments: 12, disbursementDate: '2026-12-03', charges: [] }, cal);
    expect(new Set(s.rows.map((r) => r.totalDue))).toEqual(new Set([21_000]));
    expect(s.rows.reduce((a, r) => a + r.principalDue, 0)).toBe(200_000);
    expect(s.rows.reduce((a, r) => a + r.interestDue, 0)).toBe(52_000);
  });
  it('put odd pesewas only on the last instalment', () => {
    const s = buildSchedule({ principal: 100_000, ratePct: '10', rateBasis: 'PER_MONTH', interestMethod: 'FLAT', frequency: 'MONTHLY', instalments: 3, disbursementDate: '2026-12-03', charges: [] }, cal);
    expect(s.rows.map((r) => r.totalDue)).toEqual([43_333, 43_333, 43_334]);
  });
});
