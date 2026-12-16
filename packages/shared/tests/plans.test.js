import { describe, expect, it } from 'vitest';
import { bandFor, chargedBand, planFee } from '../src/index.js';

describe('price bands', () => {
  it('finds the band for a number of active loans', () => {
    expect(bandFor(0)).toMatchObject({ code: 'B150', fee: 45_000, texts: 1_200 });
    expect(bandFor(150).code).toBe('B150');
    expect(bandFor(151)).toMatchObject({ code: 'B300', fee: 60_000 });
    expect(bandFor(499)).toMatchObject({ code: 'B499', fee: 72_500 });
    expect(bandFor(500)).toMatchObject({ code: 'B749', fee: 95_000 });
    expect(bandFor(1_000)).toMatchObject({ code: 'B1000', fee: 120_000 });
    expect(bandFor(1_500)).toMatchObject({ code: 'B1500', fee: 145_000, texts: 12_000 });
    expect(bandFor(1_501).code).toBe('ENT');
  });

  it('moves up only after 3 months above the limit; down at once', () => {
    expect(chargedBand([320, 290, 280]).code).toBe('B300'); // one month above: still 151–300
    expect(chargedBand([320, 310, 280]).code).toBe('B300'); // two months above
    expect(chargedBand([320, 310, 305]).code).toBe('B499'); // three in a row: 301–499
    expect(chargedBand([140, 400, 400]).code).toBe('B150'); // down at once
    expect(chargedBand([600]).code).toBe('B749'); // a new company: its first month
    expect(chargedBand([600, null, null]).code).toBe('B749');
  });

  it('charges the band fee, an agreed price, and a discount', () => {
    expect(planFee(bandFor(400))).toEqual({ listFee: 72_500, discount: 0, fee: 72_500 });
    expect(planFee(bandFor(400), { discountPct: 30 })).toEqual({ listFee: 72_500, discount: 21_750, fee: 50_750 });
    expect(planFee(bandFor(2_000)).fee).toBe(180_000);
    expect(planFee(bandFor(2_000), { agreedFee: 250_000 }).fee).toBe(250_000);
    expect(planFee(bandFor(2_000), { agreedFee: 100_000 }).fee).toBe(180_000); // never below the Enterprise minimum
  });
});
