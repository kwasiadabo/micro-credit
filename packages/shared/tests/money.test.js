import { describe, expect, it } from 'vitest';
import { cleanAmount, toMinor } from '../src/money.js';

describe('amounts as people type them', () => {
  it('drops a currency label, spaces and thousands commas', () => {
    expect(toMinor('120')).toBe(120_00);
    expect(toMinor('1,200')).toBe(1_200_00);
    expect(toMinor('1 200')).toBe(1_200_00);
    expect(toMinor('GH₵120')).toBe(120_00);
    expect(toMinor('GH₵ 1,200.50')).toBe(1_200_50);
    expect(toMinor('GHS1 200.5')).toBe(1_200_50);
    expect(toMinor('¢ 75')).toBe(75_00);
    expect(toMinor('-GH₵5')).toBe(-5_00);
    expect(toMinor('120.')).toBe(120_00);
    expect(toMinor('.5')).toBe(50);
    expect(toMinor(150.5)).toBe(150_50);
    expect(cleanAmount(' GHS 2,000.00 ')).toBe('2000.00');
  });

  it('still refuses anything that is not an amount', () => {
    for (const v of ['', '.', '12a', '1.2.3', 'GH₵', 'abc', '1-2']) expect(() => toMinor(v), v).toThrow();
  });
});
