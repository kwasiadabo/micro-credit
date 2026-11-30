import { describe, expect, it } from 'vitest';
import { upfrontDue } from '../src/index.js';

describe('upfrontDue', () => {
  it('is a percentage of the principal, rounded half up to the pesewa', () => {
    expect(upfrontDue(100_000, { processingFeePct: '2', collateralPct: '10' })).toEqual({ fee: 2_000, collateral: 10_000, total: 12_000 });
    expect(upfrontDue(123_457, { processingFeePct: '2.5', collateralPct: '0' })).toEqual({ fee: 3_086, collateral: 0, total: 3_086 });
  });
  it('is nothing when no rates are set', () => {
    expect(upfrontDue(100_000)).toEqual({ fee: 0, collateral: 0, total: 0 });
    expect(upfrontDue(100_000, { processingFeePct: null, collateralPct: null }).total).toBe(0);
  });
});
