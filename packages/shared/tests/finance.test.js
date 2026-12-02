import { describe, expect, it } from 'vitest';
import { computeBillTaxes, computePaye, computePayslip, computeWithholding, depreciationDue } from '../src/index.js';

describe('PAYE (2026 monthly bands)', () => {
  it('is nothing up to GH¢588 and climbs through the bands', () => {
    expect(computePaye(58_800)).toBe(0);
    expect(computePaye(66_800)).toBe(400); // 80 at 5%
    expect(computePaye(76_800)).toBe(400 + 1_000); // + 100 at 10%
    // 3,000: 0 + 4 + 10 + 17.5% of (3,000 − 768) = 390.60
    expect(computePaye(300_000)).toBe(400 + 1_000 + 39_060);
    // Above GH¢50,000 everything is at 35%
    expect(computePaye(5_100_000) - computePaye(5_000_000)).toBe(35_000);
  });
});

describe('payslip', () => {
  it('deducts employee SSNIT before tax and splits the 18.5% into tiers', () => {
    const p = computePayslip({ basicSalary: 300_000, allowances: [{ name: 'Transport', amount: 50_000, taxable: true }, { name: 'Medical refund', amount: 20_000, taxable: false }], deductions: [{ name: 'Staff loan', amount: 30_000 }] });
    expect(p).toMatchObject({ gross: 370_000, ssnitEmployee: 16_500, ssnitEmployer: 39_000, tier1: 40_500, tier2: 15_000, taxable: 333_500 });
    expect(p.paye).toBe(computePaye(333_500));
    expect(p.net).toBe(370_000 - 16_500 - p.paye - 30_000);
  });
  it('exempt staff pay no SSNIT', () => {
    expect(computePayslip({ basicSalary: 100_000, ssnitExempt: true })).toMatchObject({ ssnitEmployee: 0, ssnitEmployer: 0, taxable: 100_000 });
  });
});

describe('bill taxes and withholding', () => {
  it('VAT, NHIL and GETFund on the same base', () => {
    expect(computeBillTaxes(100_000, ['VAT', 'NHIL', 'GETFUND'])).toMatchObject({ taxTotal: 20_000 });
    expect(computeBillTaxes(100_000, []).taxTotal).toBe(0);
  });
  it('withholding applies above the threshold, at the supplier category rate', () => {
    expect(computeWithholding(100_000, 'SERVICES').amount).toBe(0); // GH¢1,000 is under GH¢2,000
    expect(computeWithholding(1_000_000, 'SERVICES')).toEqual({ ratePct: 7.5, amount: 75_000 });
    expect(computeWithholding(1_000_000, 'GOODS').amount).toBe(30_000);
    expect(computeWithholding(1_000_000, 'NONE').amount).toBe(0);
  });
});

describe('depreciation', () => {
  const laptop = { status: 'ACTIVE', acquisitionDate: '2026-01-15', cost: 1_200_000, residualValue: 0, usefulLifeMonths: 36, method: 'STRAIGHT_LINE', accumulatedDepreciation: 0, depreciatedThrough: null };
  it('straight line: whole months, the month of purchase counts', () => {
    expect(depreciationDue(laptop, '2026-03-31')).toMatchObject({ months: 3, amount: 100_000 });
    expect(depreciationDue({ ...laptop, accumulatedDepreciation: 100_000, depreciatedThrough: '2026-03-31' }, '2026-03-31').amount).toBe(0);
    expect(depreciationDue({ ...laptop, accumulatedDepreciation: 100_000, depreciatedThrough: '2026-03-31' }, '2026-04-30').amount).toBe(33_333);
  });
  it('never goes below the residual value', () => {
    expect(depreciationDue({ ...laptop, residualValue: 200_000 }, '2030-12-31').amount).toBe(1_000_000);
  });
  it('reducing balance at an annual rate', () => {
    const car = { ...laptop, method: 'REDUCING_BALANCE', ratePct: '24', cost: 10_000_000 };
    expect(depreciationDue(car, '2026-01-31').amount).toBe(200_000);
    expect(depreciationDue(car, '2026-02-28').amount).toBe(200_000 + 196_000);
  });
});
