import { describe, expect, it } from 'vitest';
import { proRata, splitGroupPayment } from '../src/index.js';

const total = (parts) => parts.reduce((a, p) => a + (p.amount ?? p), 0);

describe('group repayment split', () => {
  const members = [
    { loanId: 1, due: 25_000, outstanding: 300_000 },
    { loanId: 2, due: 20_000, outstanding: 240_000 },
    { loanId: 3, due: 15_000, outstanding: 180_000 },
  ];

  it('pays each member exactly what is due when the group pays the total due', () => {
    expect(splitGroupPayment(60_000, members)).toEqual([
      { loanId: 1, amount: 25_000 },
      { loanId: 2, amount: 20_000 },
      { loanId: 3, amount: 15_000 },
    ]);
  });

  it('shares a shortfall in proportion to what each member owes, to the pesewa', () => {
    const split = splitGroupPayment(50_000, members);
    expect(total(split)).toBe(50_000);
    expect(split.map((s) => s.amount)).toEqual([20_833, 16_667, 12_500]);
    split.forEach((s, i) => expect(s.amount).toBeLessThanOrEqual(members[i].due));
  });

  it('spreads an overpayment over remaining balances (prepayment)', () => {
    const split = splitGroupPayment(72_001, members);
    expect(total(split)).toBe(72_001);
    split.forEach((s, i) => expect(s.amount).toBeGreaterThanOrEqual(members[i].due));
  });

  it('pays off everyone with the full balance and refuses more', () => {
    expect(splitGroupPayment(720_000, members).map((s) => s.amount)).toEqual([300_000, 240_000, 180_000]);
    expect(() => splitGroupPayment(720_001, members)).toThrow(/more than the members owe/);
    expect(() => splitGroupPayment(0, members)).toThrow(RangeError);
  });

  it('handles members with nothing due', () => {
    const split = splitGroupPayment(10_000, [{ loanId: 1, due: 0, outstanding: 50_000 }, { loanId: 2, due: 10_000, outstanding: 10_000 }]);
    expect(split).toEqual([{ loanId: 1, amount: 0 }, { loanId: 2, amount: 10_000 }]);
  });

  it('proRata never exceeds a weight and always sums exactly', () => {
    const w = [1, 1, 1];
    expect(proRata(2, w)).toEqual([1, 1, 0]);
    expect(total(proRata(1_000, [333, 333, 334]))).toBe(1_000);
  });
});
