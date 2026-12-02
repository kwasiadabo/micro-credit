import { describe, expect, it } from 'vitest';
import { codeFromName, nextGlCode, uniqueCode } from '../src/index.js';

describe('generated codes', () => {
  it('abbreviates names', () => {
    expect(codeFromName('Market Women Weekly')).toBe('MWW');
    expect(codeFromName('Accra Central')).toBe('AC');
    expect(codeFromName('Susu')).toBe('SUSU');
    expect(codeFromName('Loan for Teachers 2026')).toBe('LT2026');
    expect(codeFromName('  Côte d’Ivoire Traders ')).toBe('CDIT');
    expect(codeFromName('')).toBe('');
  });
  it('adds a number when the code is taken', () => {
    expect(uniqueCode('MWW', ['ABC'])).toBe('MWW');
    expect(uniqueCode('MWW', ['MWW', 'mww2'])).toBe('MWW3');
  });
  it('takes the next account number in the range', () => {
    expect(nextGlCode('EXPENSE', ['5010', '5020', '5900', '1010-ACC'])).toBe('5910');
    expect(nextGlCode('EQUITY', [])).toBe('3010');
    expect(nextGlCode('ASSET', ['1990'])).toBe('1010');
  });
});
