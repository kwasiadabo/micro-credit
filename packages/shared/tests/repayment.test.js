import { describe, expect, it } from 'vitest';
import { accruePenalty, allocatePayment, buildSchedule, instalmentStatus, isDefaulter, loanPosition, parBucket } from '../src/index.js';

const cal = { weekendDays: [0, 6], holidays: [] };
function instalments() {
  const s = buildSchedule(
    { principal: 1000_00, ratePct: '10', rateBasis: 'PER_MONTH', frequency: 'MONTHLY', instalments: 3, disbursementDate: '2026-01-05' },
    cal,
  );
  return s.rows.map((r) => ({ ...r, penaltyDue: 0, principalPaid: 0, interestPaid: 0, chargesPaid: 0, penaltyPaid: 0 }));
}

describe('allocatePayment', () => {
  it('pays oldest instalment first in component order', () => {
    const insts = instalments();
    insts[0].penaltyDue = 5_00;
    const r = allocatePayment(200_00, insts);
    expect(r.allocations).toEqual([
      { instalmentNo: 1, component: 'PENALTY', amount: 5_00 },
      { instalmentNo: 1, component: 'INTEREST', amount: 100_00 },
      { instalmentNo: 1, component: 'PRINCIPAL', amount: 95_00 },
    ]);
    expect(r.unallocated).toBe(0);
    expect(insts[0].principalPaid).toBe(0); // input not mutated
  });

  it('spills into future instalments and returns excess', () => {
    const r = allocatePayment(1400_00, instalments());
    expect(r.totals).toEqual({ PRINCIPAL: 1000_00, INTEREST: 300_00, CHARGES: 0, PENALTY: 0 });
    expect(r.unallocated).toBe(100_00);
    expect(r.instalments.every((i) => instalmentStatus(i, '2026-01-10') === 'PAID')).toBe(true);
  });

  it('respects a principal-first order', () => {
    const r = allocatePayment(50_00, instalments(), ['PRINCIPAL', 'INTEREST', 'CHARGES', 'PENALTY']);
    expect(r.allocations).toEqual([{ instalmentNo: 1, component: 'PRINCIPAL', amount: 50_00 }]);
  });

  it('rejects invalid amounts and orders', () => {
    expect(() => allocatePayment(0, instalments())).toThrow();
    expect(() => allocatePayment(10, instalments(), ['PRINCIPAL'])).toThrow();
  });
});

describe('penalty', () => {
  const inst = { dueDate: '2026-02-05', principalDue: 333_33, interestDue: 100_00, chargesDue: 0, penaltyDue: 0, principalPaid: 0, interestPaid: 0, chargesPaid: 0, penaltyPaid: 0 };
  it('respects grace days and is once-only', () => {
    const rule = { mode: 'FIXED_ONCE', amount: 20_00, graceDays: 3 };
    expect(accruePenalty(inst, rule, '2026-02-08').amount).toBe(0);
    const first = accruePenalty(inst, rule, '2026-02-09');
    expect(first).toEqual({ amount: 20_00, lastDate: '2026-02-09' });
    expect(accruePenalty({ ...inst, penaltyLastDate: first.lastDate }, rule, '2026-02-20').amount).toBe(0);
  });
  it('daily accrual is idempotent per date and capped', () => {
    const rule = { mode: 'PERCENT_DAILY', ratePct: '1', graceDays: 0, capPct: '5' };
    const a = accruePenalty(inst, rule, '2026-02-08'); // 3 days * 1% of 433.33 = 4.33*3
    expect(a.amount).toBe(4_33 * 3);
    expect(accruePenalty({ ...inst, penaltyDue: a.amount, penaltyLastDate: a.lastDate }, rule, '2026-02-08').amount).toBe(0);
    const b = accruePenalty({ ...inst, penaltyDue: a.amount, penaltyLastDate: a.lastDate }, rule, '2026-03-30');
    expect(a.amount + b.amount).toBe(21_67); // cap = 5% of 433.33
  });
  it('nothing on a paid instalment', () => {
    const paid = { ...inst, principalPaid: 333_33, interestPaid: 100_00 };
    expect(accruePenalty(paid, { mode: 'PERCENT_ONCE', ratePct: '5' }, '2026-04-01').amount).toBe(0);
  });
  it('monthly blocks', () => {
    const rule = { mode: 'PERCENT_MONTHLY', ratePct: '10', graceDays: 0 };
    const a = accruePenalty(inst, rule, '2026-02-06');
    expect(a.amount).toBe(43_33);
    expect(accruePenalty({ ...inst, penaltyLastDate: a.lastDate }, rule, '2026-03-07').amount).toBe(0);
    expect(accruePenalty({ ...inst, penaltyLastDate: a.lastDate }, rule, '2026-03-08').amount).toBe(43_33);
  });
});

describe('arrears', () => {
  it('computes DPD, PAR bucket and arrears', () => {
    const insts = instalments(); // due 2026-02-05, 03-05, 04-06
    const paid = allocatePayment(433_33, insts).instalments;
    const pos = loanPosition(paid, '2026-04-10');
    expect(pos.overdueInstalments).toBe(2);
    expect(pos.oldestArrearsDate).toBe('2026-03-05');
    expect(pos.daysPastDue).toBe(36);
    expect(pos.parBucket).toBe('PAR_31_60');
    expect(pos.arrears.total).toBe(433_33 + 433_34);
    expect(pos.outstanding.total).toBe(866_67);
    expect(pos.paid.total).toBe(433_33);
    expect(loanPosition(paid, '2026-02-10').nextDue.instalmentNo).toBe(2);
  });
  it('buckets and defaulter flag', () => {
    expect(parBucket(0)).toBe('CURRENT');
    expect(parBucket(30)).toBe('PAR_1_30');
    expect(parBucket(91)).toBe('PAR_90_PLUS');
    expect(isDefaulter(30, 30)).toBe(true);
    expect(isDefaulter(29, 30)).toBe(false);
  });
});
