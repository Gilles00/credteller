import { describe, expect, it } from 'vitest';

import { day, dayAndTime, forAFile } from './when.ts';

const NOW = new Date('2026-12-21T07:00:00Z');

describe('day', () => {
  it('always has the year, and goes by the day in Kampala', () => {
    expect(day('2026-11-16T08:00:00Z')).toBe('Mon 16 Nov 2026');
    expect(day('2026-11-16T21:00:00Z')).toBe('Tue 17 Nov 2026');
  });
});

describe('dayAndTime', () => {
  it.each([
    ['2026-12-21T04:58:00Z', 'Today, 07:58'],
    ['2026-12-19T13:40:00.123456+00:00', 'Sat 19 Dec, 16:40'],
    ['2025-12-21T04:58:00Z', 'Sun 21 Dec 2025, 07:58'],
    ['2026-09-01T09:00:00Z', 'Tue 1 Sep, 12:00'],
  ])('writes %s as %s', (moment, words) => {
    expect(dayAndTime(moment, NOW)).toBe(words);
  });

  it('goes by the day in Kampala, which begins three hours before that of London', () => {
    expect(dayAndTime('2026-12-20T21:00:00Z', NOW)).toBe('Today, 00:00');
    expect(dayAndTime('2026-12-20T20:59:00Z', NOW)).toBe('Sun 20 Dec, 23:59');
  });
});

describe('forAFile', () => {
  it('can be sorted, and goes by the clock in Kampala', () => {
    expect(forAFile('2026-12-19T13:40:05.123456Z')).toBe('2026-12-19 16:40:05');
    expect(forAFile('2026-12-31T21:00:00Z')).toBe('2027-01-01 00:00:00');
  });
});
