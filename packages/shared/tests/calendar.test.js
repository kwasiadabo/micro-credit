import { describe, expect, it } from 'vitest';
import {
  addBusinessDays, addMonths, generateDueDates, isBusinessDay, nextBusinessDay, previousBusinessDay, businessDaysBetween,
} from '../src/index.js';

const cal = {
  weekendDays: [0, 6],
  holidays: [
    { date: '2026-12-25', recurring: true },
    { date: '2026-12-26', recurring: true },
    { date: '2026-01-01', recurring: true },
    { date: '2027-03-26', recurring: false }, // Good Friday 2027
  ],
};

describe('calendar', () => {
  it('detects weekends and holidays (fixed and recurring)', () => {
    expect(isBusinessDay('2026-11-28', cal)).toBe(false); // Saturday
    expect(isBusinessDay('2026-11-30', cal)).toBe(true); // Monday
    expect(isBusinessDay('2026-12-25', cal)).toBe(false);
    expect(isBusinessDay('2030-12-25', cal)).toBe(false); // recurring
    expect(isBusinessDay('2027-03-26', cal)).toBe(false);
    expect(isBusinessDay('2028-03-26', cal)).toBe(false); // that is a Sunday anyway
    expect(isBusinessDay('2028-03-27', cal)).toBe(true);
  });

  it('shifts to next / previous business day', () => {
    expect(nextBusinessDay('2026-12-25', cal)).toBe('2026-12-28'); // Fri hol, Sat hol+wkd, Sun -> Mon
    expect(previousBusinessDay('2026-12-25', cal)).toBe('2026-12-24');
    expect(nextBusinessDay('2026-11-30', cal)).toBe('2026-11-30');
  });

  it('adds business days and counts them', () => {
    expect(addBusinessDays('2026-12-23', 2, cal)).toBe('2026-12-28');
    expect(businessDaysBetween('2026-12-21', '2026-12-28', cal)).toBe(4); // 22,23,24,28
  });

  it('clamps month ends', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-01-31', 2)).toBe('2026-03-31');
  });

  it('daily dates are consecutive business days', () => {
    const d = generateDueDates('2026-12-22', 'DAILY', 6, cal);
    expect(d).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30']);
  });

  it('weekly dates shift off holidays without drifting', () => {
    const d = generateDueDates('2026-12-11', 'WEEKLY', 4, cal); // Fridays
    expect(d).toEqual(['2026-12-11', '2026-12-18', '2026-12-28', '2027-01-04']);
    // Jan 1 2027 is a Friday holiday -> Mon Jan 4; the next stays on Friday Jan 8 (no drift)
    expect(generateDueDates('2026-12-11', 'WEEKLY', 5, cal)[4]).toBe('2027-01-08');
  });

  it('biweekly and monthly', () => {
    expect(generateDueDates('2026-12-11', 'BIWEEKLY', 3, cal)).toEqual(['2026-12-11', '2026-12-28', '2027-01-08']);
    expect(generateDueDates('2026-01-31', 'MONTHLY', 4, cal)).toEqual(['2026-02-02', '2026-03-02', '2026-03-31', '2026-04-30']);
  });

  it('PREVIOUS shift rule keeps dates strictly increasing', () => {
    const d = generateDueDates('2026-12-25', 'MONTHLY', 2, { ...cal, shiftRule: 'PREVIOUS' });
    expect(d).toEqual(['2026-12-24', '2027-01-25']);
  });

  it('rejects bad input', () => {
    expect(() => generateDueDates('2026-12-01', 'YEARLY', 2, cal)).toThrow();
    expect(() => generateDueDates('2026-02-30', 'WEEKLY', 2, cal)).toThrow();
  });
});

describe('displayDate', async () => {
  const { displayDate, displayDayMonth } = await import('../src/index.js');
  it('formats as ordinal day, short month, 2-digit year', () => {
    expect(displayDate('2026-11-02')).toBe('2nd Nov. 26');
    expect(displayDate('2026-11-01')).toBe('1st Nov. 26');
    expect(displayDate('2026-03-03')).toBe('3rd Mar. 26');
    expect(displayDate('2026-05-11')).toBe('11th May 26');
    expect(displayDate('2026-12-12')).toBe('12th Dec. 26');
    expect(displayDate('2026-12-13')).toBe('13th Dec. 26');
    expect(displayDate('2027-01-21')).toBe('21st Jan. 27');
    expect(displayDate('2027-01-22')).toBe('22nd Jan. 27');
    expect(displayDate('2027-01-23')).toBe('23rd Jan. 27');
    expect(displayDate('2027-01-31')).toBe('31st Jan. 27');
    expect(displayDate('2026-11-28T14:05:00Z')).toBe('28th Nov. 26');
    expect(displayDate(null)).toBe('');
    expect(displayDayMonth('2026-12-25')).toBe('25th Dec.');
  });
});

describe('time of payment', () => {
  it('shows the time it was recorded; a payment entered on a later day says when', async () => {
    const { displayPaidAt, displayTime } = await import('../src/loan/calendar.js');
    expect(displayTime('2026-12-04T14:32:10Z')).toBe('14:32');
    expect(displayPaidAt('2026-12-04', '2026-12-04T14:32:10Z')).toBe('4th Dec. 26, 14:32');
    expect(displayPaidAt('2026-08-29', '2026-12-04T09:05:00Z')).toBe('29th Aug. 26 (recorded 4th Dec. 26, 09:05)');
    expect(displayPaidAt('2026-08-29', null)).toBe('29th Aug. 26');
  });
});
