import { describe, expect, it } from 'vitest';
import { affordability, creditScore, currentConsents, kycReviewDate, ghanaCardProblem, monthlyEquivalent, nameMatchScore, NAME_MATCH_THRESHOLD } from '../src/index.js';

describe('Ghana Card number', () => {
  it('accepts GHA-#########-# only', () => {
    expect(ghanaCardProblem('GHA-123456789-0')).toBeNull();
    expect(ghanaCardProblem('gha-123456789-0')).toBeNull();
    expect(ghanaCardProblem('GHA-12345678-0')).toMatch(/looks like/);
    expect(ghanaCardProblem('')).toMatch(/Enter/);
  });
});

describe('affordability', () => {
  it('turns instalments into a monthly amount', () => {
    expect(monthlyEquivalent(10_000, 'WEEKLY')).toBe(43_333);
    expect(monthlyEquivalent(10_000, 'MONTHLY')).toBe(10_000);
  });
  it('works out the debt-to-income ratio and the disposable income', () => {
    const a = affordability({ income: 300_000, expenses: 120_000, otherDebts: 30_000, instalmentMonthly: 90_000 }, 50);
    expect(a.dtiPct).toBe(40);
    expect(a.disposable).toBe(60_000);
    expect(a.withinLimit).toBe(true);
    expect(affordability({ income: 100_000, instalmentMonthly: 60_000 }, 50).withinLimit).toBe(false);
    expect(affordability({ income: 0, instalmentMonthly: 1 }).known).toBe(false);
  });
});

describe('credit score', () => {
  it('rewards a clean history, low debt and savings', () => {
    const s = creditScore({ history: { loans: 2, instalments: 24, paidLate: 0, worstDpd: 0 }, dtiPct: 25, bureau: 'CLEAR', idVerified: true, kycVerified: true, savingsRatio: 0.25 });
    expect(s.score).toBe(100);
    expect(s.grade).toBe('A');
  });
  it('a write-off or adverse bureau report pulls the score down', () => {
    const s = creditScore({ history: { loans: 1, instalments: 10, paidLate: 2, worstDpd: 120, writtenOff: true }, dtiPct: 60, bureau: 'ADVERSE' });
    expect(s.score).toBeLessThan(30);
    expect(s.grade).toBe('D');
    expect(s.factors.find((f) => f.key === 'history').note).toMatch(/written off/);
  });
  it('a first-time borrower starts in the middle', () => {
    const s = creditScore({ history: null, dtiPct: 35, bureau: 'NO_RECORD', idVerified: true, kycVerified: true, savingsRatio: 0.1 });
    expect(s.score).toBe(20 + 18 + 10 + 10 + 7);
  });
});

describe('name screening', () => {
  it('matches spelling variants and word order', () => {
    expect(nameMatchScore('Mohammed Al-Hassan', 'Hassan Mohamed Al')).toBeGreaterThanOrEqual(NAME_MATCH_THRESHOLD);
    expect(nameMatchScore('Dr. Kwame Nkrumah', 'NKRUMAH, Kwame')).toBe(1);
  });
  it('does not match on one shared common name', () => {
    expect(nameMatchScore('Kwame Mensah', 'Kwame Asante')).toBe(0);
    expect(nameMatchScore('Ama Owusu', 'Kofi Boateng')).toBe(0);
  });
});

describe('kycReviewDate and currentConsents', () => {
  it('adds the months for the risk rating, staying inside short months', () => {
    expect(kycReviewDate('2026-01-31', 'HIGH')).toBe('2027-01-31');
    expect(kycReviewDate('2026-01-31', 'LOW', { LOW: 1 })).toBe('2026-02-28');
    expect(kycReviewDate('2028-02-29', 'MEDIUM')).toBe('2030-02-28');
  });
  it('takes the latest row of each kind', () => {
    const c = currentConsents([{ id: 2, kind: 'SMS', given: false }, { id: 1, kind: 'SMS', given: true }, { id: 3, kind: 'DATA_PROCESSING', given: true }]);
    expect(c.SMS.given).toBe(false);
    expect(c.DATA_PROCESSING.given).toBe(true);
  });
});

describe('configurable scorecard', () => {
  const input = { history: null, dtiPct: 35, bureau: 'NO_RECORD', idVerified: true, kycVerified: true, savingsRatio: 0.1 };
  it('scales each factor to its weight', () => {
    const s = creditScore(input, { weights: { history: 20, affordability: 40, bureau: 20, identity: 10, savings: 10 } });
    const by = Object.fromEntries(s.factors.map((f) => [f.key, f]));
    expect(by.history).toMatchObject({ points: 10, max: 20 }); // 20 of 40 → 10 of 20
    expect(by.affordability).toMatchObject({ points: 29, max: 40 }); // 18 of 25 → 28.8
    expect(s.factors.reduce((t, f) => t + f.max, 0)).toBe(100);
  });
  it('uses the grade cut-offs', () => {
    const std = creditScore(input);
    expect(creditScore(input, { grades: { A: std.score, B: 1, C: 0 } }).grade).toBe('A');
    expect(creditScore(input, { grades: { A: 99, B: 98, C: 97 } }).grade).toBe('D');
  });
});

describe('arrears ageing, loan classes and quiet hours', () => {
  it('splits over 90 days into 91–180 and over 180', async () => {
    const { ageingBucket } = await import('../src/index.js');
    expect([0, 30, 90, 91, 180, 181].map(ageingBucket)).toEqual(['CURRENT', 'PAR_1_30', 'PAR_61_90', 'PAR_91_180', 'PAR_91_180', 'PAR_180_PLUS']);
  });
  it('classifies by the configured first day of each class', async () => {
    const { classifyDpd, loanClasses } = await import('../src/index.js');
    expect([0, 1, 31, 61, 91].map((d) => classifyDpd(d))).toEqual(['CURRENT', 'PAR_1_30', 'PAR_31_60', 'PAR_61_90', 'PAR_90_PLUS']);
    const starts = { PAR_1_30: 31, PAR_31_60: 91, PAR_61_90: 181, PAR_90_PLUS: 361 };
    expect([30, 31, 100, 200, 400].map((d) => classifyDpd(d, starts))).toEqual(['CURRENT', 'PAR_1_30', 'PAR_31_60', 'PAR_61_90', 'PAR_90_PLUS']);
    expect(loanClasses(starts).map((c) => c.label)).toEqual(['Current (under 31 days)', 'OLEM (31–90 days)', 'Substandard (91–180 days)', 'Doubtful (181–360 days)', 'Loss (over 360 days)']);
  });
  it('knows quiet hours, also over midnight', async () => {
    const { inQuietHours } = await import('../src/index.js');
    const q = { enabled: true, from: '20:00', to: '07:00' };
    expect(['19:59', '20:00', '23:30', '06:59', '07:00'].map((t) => inQuietHours(t, q))).toEqual([false, true, true, true, false]);
    expect(inQuietHours('13:00', { enabled: true, from: '12:00', to: '14:00' })).toBe(true);
    expect(inQuietHours('23:00', { ...q, enabled: false })).toBe(false);
  });
});
