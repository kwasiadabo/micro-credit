import { describe, expect, it } from 'vitest';
import { companyFeeChargeProblem, upfrontDue, vendorAmountDue } from '../src/index.js';

describe('upfrontDue', () => {
  it('registration fee + software support fee, and the product collateral when enforced', () => {
    expect(upfrontDue(100_000, { registrationFee: 5_000, supportFee: 1_000, collateralPct: '10', enforceCollateral: true })).toEqual({ registrationFee: 5_000, supportFee: 1_000, fee: 6_000, collateral: 10_000, total: 16_000 });
    expect(upfrontDue(100_000, { registrationFee: 5_000, supportFee: 1_000, collateralPct: '10', enforceCollateral: false }).collateral).toBe(0);
  });
  it('still charges the support fee when there is no registration fee', () => {
    expect(upfrontDue(100_000, { supportFee: 1_000 })).toMatchObject({ fee: 1_000, total: 1_000 });
    expect(upfrontDue(100_000)).toMatchObject({ fee: 0, collateral: 0, total: 0 });
  });
});

describe('company fees are not product charges', () => {
  it('spots the registration and software support fees by name', () => {
    expect(companyFeeChargeProblem('Registration fee')).toMatch(/Company settings/);
    expect(companyFeeChargeProblem('Customer registration')).toMatch(/registration fee/);
    expect(companyFeeChargeProblem('Software support fee')).toMatch(/software support fee/);
    expect(companyFeeChargeProblem('Support fee')).toMatch(/software support fee/);
    expect(companyFeeChargeProblem('Credit life insurance')).toBeNull();
    expect(companyFeeChargeProblem('Admin fee')).toBeNull();
  });
});

describe('vendor bill', () => {
  it('is due by the 12th and grows by 5% of the bill for each day late', () => {
    expect(vendorAmountDue({ amount: 10_000, dueDate: '2026-12-12' }, '2026-12-12')).toEqual({ daysLate: 0, penalty: 0, total: 10_000 });
    expect(vendorAmountDue({ amount: 10_000, dueDate: '2026-12-12' }, '2026-12-13')).toEqual({ daysLate: 1, penalty: 500, total: 10_500 });
    expect(vendorAmountDue({ amount: 10_000, dueDate: '2026-12-12' }, '2026-12-22').total).toBe(15_000);
  });
});
