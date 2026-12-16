import { describe, expect, it } from 'vitest';
import { commissionFactor, fillTemplate, msisdn } from '../src/index.js';

describe('ops helpers', () => {
  it('commission factor falls in a straight line between the PAR thresholds', () => {
    const rules = { par30FullUpTo: 5, par30ZeroFrom: 15 };
    expect(commissionFactor(3, rules)).toBe(1);
    expect(commissionFactor(10, rules)).toBe(0.5);
    expect(commissionFactor(20, rules)).toBe(0);
  });
  it('fills message templates, leaving unknown placeholders', () => {
    expect(fillTemplate('Dear {name}, GHS {amount} {x}', { name: 'Ama', amount: '10.00' })).toBe('Dear Ama, GHS 10.00 {x}');
  });
  it('normalises Ghana mobile numbers', () => {
    expect(msisdn('024 455 6677')).toBe('233244556677');
    expect(msisdn('+233244556677')).toBe('233244556677');
    expect(msisdn('12345')).toBeNull();
    expect(msisdn('0500008001')).toBe('233500008001');
    expect(msisdn('244556677')).toBe('233244556677');
    // Not mobile numbers: wrong prefix, all zeros, landlines
    expect(msisdn('0000000000')).toBeNull();
    expect(msisdn('000000000')).toBeNull();
    expect(msisdn('233000000000')).toBeNull();
    expect(msisdn('0302123456')).toBeNull();
    expect(msisdn('0123456789')).toBeNull();
  });
});

describe('smsParts', () => {
  it('counts GSM messages: 160 in one part, 153 per part when split; extension characters count twice', async () => {
    const { smsParts } = await import('../src/ops.js');
    expect(smsParts('')).toMatchObject({ chars: 0, parts: 0 });
    expect(smsParts('a'.repeat(160))).toMatchObject({ chars: 160, parts: 1, unicode: false });
    expect(smsParts('a'.repeat(161))).toMatchObject({ parts: 2, perPart: 153 });
    expect(smsParts('a'.repeat(306))).toMatchObject({ parts: 2 });
    expect(smsParts('a'.repeat(307))).toMatchObject({ parts: 3 });
    expect(smsParts('Pay GH€5 [now]')).toMatchObject({ chars: 17, unicode: false });
  });
  it('a character outside GSM (e.g. ¢ or an emoji) makes it Unicode: 70, then 67 per part', async () => {
    const { smsParts } = await import('../src/ops.js');
    expect(smsParts('GH¢ 50')).toMatchObject({ unicode: true, chars: 6, parts: 1 });
    expect(smsParts('😀'.repeat(71))).toMatchObject({ unicode: true, parts: 2, perPart: 67 });
  });
});
