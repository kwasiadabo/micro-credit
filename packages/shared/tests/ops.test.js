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
  });
});
