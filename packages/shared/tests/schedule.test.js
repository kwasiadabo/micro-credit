import { describe, expect, it } from 'vitest';
import { buildSchedule, flatTotalInterest, percentOf, splitEvenly, sum, toMinor } from '../src/index.js';

const cal = { weekendDays: [0, 6], holidays: [{ date: '2026-12-25', recurring: true }, { date: '2026-12-26', recurring: true }] };

describe('money helpers', () => {
  it('percentOf rounds half-up', () => {
    expect(percentOf(100_00, '2.5')).toBe(2_50);
    expect(percentOf(333, '50')).toBe(167);
    expect(percentOf(1, '0.5')).toBe(0);
  });
  it('splitEvenly puts remainder on the last part', () => {
    expect(splitEvenly(100_000, 3)).toEqual([33_333, 33_333, 33_334]);
    expect(sum(splitEvenly(7, 4))).toBe(7);
  });
});

describe('flat interest', () => {
  const base = { principal: toMinor('1000'), frequency: 'MONTHLY', instalments: 3 };
  it('per month', () => {
    expect(flatTotalInterest({ ...base, ratePct: '10', rateBasis: 'PER_MONTH' })).toBe(300_00);
  });
  it('per annum, monthly', () => {
    expect(flatTotalInterest({ ...base, ratePct: '24', rateBasis: 'PER_ANNUM' })).toBe(60_00);
  });
  it('per annum, weekly, 365-day year', () => {
    // 1000 * 36.5% * (12 * 7 / 365) = 84
    expect(flatTotalInterest({ ...base, frequency: 'WEEKLY', instalments: 12, ratePct: '36.5', rateBasis: 'PER_ANNUM' })).toBe(84_00);
  });
  it('per period and per loan', () => {
    expect(flatTotalInterest({ ...base, frequency: 'WEEKLY', instalments: 10, ratePct: '2', rateBasis: 'PER_PERIOD' })).toBe(200_00);
    expect(flatTotalInterest({ ...base, ratePct: '20', rateBasis: 'PER_LOAN' })).toBe(200_00);
  });
});

describe('buildSchedule', () => {
  it('GHS 1,000 at 10% flat per month over 3 months', () => {
    const s = buildSchedule(
      { principal: 1000_00, ratePct: '10', rateBasis: 'PER_MONTH', frequency: 'MONTHLY', instalments: 3, disbursementDate: '2026-09-25' },
      cal,
    );
    expect(s.totals.interest).toBe(300_00);
    expect(s.rows.map((r) => r.totalDue)).toEqual([433_33, 433_33, 433_34]);
    expect(s.rows.map((r) => r.principalDue)).toEqual([333_33, 333_33, 333_34]);
    expect(s.rows.map((r) => r.interestDue)).toEqual([100_00, 100_00, 100_00]);
    // Oct 25 2026 is a Sunday -> Mon 26; Nov 25 Wed; Dec 25 holiday -> Mon 28
    expect(s.rows.map((r) => r.dueDate)).toEqual(['2026-10-26', '2026-11-25', '2026-12-28']);
    expect(s.rows.at(-1).principalBalance).toBe(0);
    expect(s.maturityDate).toBe('2026-12-28');
    expect(s.totals.repayable).toBe(1300_00);
  });

  it('applies grace days and explicit first repayment date', () => {
    const terms = { principal: 500_00, ratePct: '5', rateBasis: 'PER_LOAN', frequency: 'WEEKLY', instalments: 2, disbursementDate: '2026-11-02' };
    expect(buildSchedule({ ...terms, graceDays: 7 }, cal).firstDueDate).toBe('2026-11-16');
    expect(buildSchedule({ ...terms, firstRepaymentDate: '2026-11-06' }, cal).rows.map((r) => r.dueDate)).toEqual(['2026-11-06', '2026-11-13']);
    expect(() => buildSchedule({ ...terms, firstRepaymentDate: '2026-11-02' }, cal)).toThrow();
  });

  it('daily loan starts the next business day', () => {
    const s = buildSchedule(
      { principal: 1200_00, ratePct: '20', rateBasis: 'PER_LOAN', frequency: 'DAILY', instalments: 24, disbursementDate: '2026-12-18' },
      cal,
    );
    expect(s.firstDueDate).toBe('2026-12-21');
    expect(s.rows[4].dueDate).toBe('2026-12-28'); // skips 25, 26, weekend
    expect(s.rows.every((r) => r.totalDue === 60_00)).toBe(true);
  });

  it('handles all charge timings', () => {
    const charges = [
      { code: 'PROC', name: 'Processing fee', calcType: 'PERCENT', ratePct: '2', timing: 'UPFRONT_DEDUCTED' },
      { code: 'INS', name: 'Insurance', calcType: 'FIXED', amount: 10_00, timing: 'UPFRONT_PAID' },
      { code: 'ADMIN', name: 'Admin fee', calcType: 'FIXED', amount: 30_00, timing: 'CAPITALISED' },
      { code: 'SMS', name: 'SMS fee', calcType: 'FIXED', amount: 1_00, timing: 'PER_INSTALMENT' },
    ];
    const s = buildSchedule(
      { principal: 1000_00, ratePct: '10', rateBasis: 'PER_MONTH', frequency: 'MONTHLY', instalments: 4, disbursementDate: '2026-01-05', charges },
      cal,
    );
    expect(s.netDisbursement).toBe(980_00);
    expect(s.rows.map((r) => r.chargesDue)).toEqual([8_50, 8_50, 8_50, 8_50]);
    expect(s.totals.instalmentCharges).toBe(34_00);
    expect(s.totals.upfrontCharges).toBe(30_00);
    expect(s.totals.costOfCredit).toBe(400_00 + 34_00 + 30_00);
    expect(sum(s.rows.map((r) => r.totalDue))).toBe(s.totals.repayable);
  });

  it('totals always reconcile under awkward rounding', () => {
    for (const n of [1, 7, 13, 29, 60]) {
      const s = buildSchedule(
        { principal: 1234_57, ratePct: '7.333', rateBasis: 'PER_MONTH', frequency: 'WEEKLY', instalments: n, disbursementDate: '2026-03-02' },
        cal,
      );
      expect(sum(s.rows.map((r) => r.principalDue))).toBe(1234_57);
      expect(sum(s.rows.map((r) => r.interestDue))).toBe(s.totals.interest);
    }
  });
});

describe('grace period before repayment', () => {
  const cal = { weekendDays: [0, 6], holidays: [{ date: '2026-12-25', recurring: true }] };
  const base = { principal: 1200_00, ratePct: '5', rateBasis: 'PER_MONTH', frequency: 'MONTHLY', instalments: 3, disbursementDate: '2027-01-05' };

  it('months follow the calendar: payments start one period after grace ends', async () => {
    const { buildSchedule } = await import('../src/index.js');
    const s = buildSchedule({ ...base, graceDays: 1, graceUnit: 'MONTHS' }, cal);
    expect(s.graceEndDate).toBe('2027-02-05');
    expect(s.rows.map((r) => r.dueDate)).toEqual(['2027-03-05', '2027-04-05', '2027-05-05']);
    expect(buildSchedule(base, cal).firstDueDate).toBe('2027-02-05'); // no grace
  });

  it('grace is interest-free: same interest with or without grace', async () => {
    const { buildSchedule } = await import('../src/index.js');
    expect(buildSchedule({ ...base, graceDays: 2, graceUnit: 'MONTHS' }, cal).totals.interest).toBe(buildSchedule(base, cal).totals.interest);
  });

  it('weeks, days, daily loans, and weekend/holiday shifts', async () => {
    const { buildSchedule, firstPaymentDate } = await import('../src/index.js');
    const weekly = { ...base, frequency: 'WEEKLY', instalments: 2 };
    expect(buildSchedule({ ...weekly, graceDays: 2, graceUnit: 'WEEKS' }, cal).firstDueDate).toBe('2027-01-26'); // 5th + 14d + 7d
    expect(buildSchedule({ ...weekly, graceDays: 10, graceUnit: 'DAYS' }, cal).firstDueDate).toBe('2027-01-22');
    const daily = { ...base, frequency: 'DAILY', instalments: 5, rateBasis: 'PER_LOAN' };
    expect(buildSchedule({ ...daily, graceDays: 1, graceUnit: 'WEEKS' }, cal).firstDueDate).toBe('2027-01-13'); // grace ends Tue 12th → Wed
    expect(firstPaymentDate('2026-10-25', { graceLength: 1, graceUnit: 'MONTHS', frequency: 'MONTHLY', calendar: cal })).toBe('2026-12-28'); // 25 Dec holiday → Mon
  });

  it('an explicit first repayment date still overrides, and limits are enforced', async () => {
    const { buildSchedule, graceEndDate } = await import('../src/index.js');
    expect(buildSchedule({ ...base, graceDays: 1, graceUnit: 'MONTHS', firstRepaymentDate: '2027-02-10' }, cal).firstDueDate).toBe('2027-02-10');
    expect(() => graceEndDate('2027-01-05', 13, 'MONTHS')).toThrow();
    expect(() => graceEndDate('2027-01-05', 1, 'YEARS')).toThrow();
  });
});
