import { describe, expect, it } from 'vitest';
import {
  currentPeriod,
  monthRange,
  edgeSpeed,
  periodAround,
  periodKind,
  pickerYears,
  periodLabel,
  periodsIn,
  periodTitle,
  quarterRange,
  shiftRange,
  spanRanges,
  weekNumber,
  weekRange,
  weeksOfYear,
  weekYear,
  yearRange,
} from './period.ts';

const MON = 1;
const GB = 'en-GB';

describe('periods', () => {
  it('builds months, quarters, years and weeks of whole days', () => {
    expect(monthRange(2026, 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(quarterRange(2026, 3)).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(yearRange(2026)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(weekRange(new Date(2026, 11, 3), MON)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(weekRange(new Date(2026, 11, 3), 0)).toEqual({ from: '2026-11-29', to: '2026-12-05' });
  });

  it('spans two picks in either order', () => {
    const oct = monthRange(2026, 9);
    const dec = monthRange(2026, 11);
    expect(spanRanges(dec, oct)).toEqual({ from: '2026-10-01', to: '2026-12-31' });
  });

  it('knows what kind of period a range is', () => {
    expect(periodKind(monthRange(2026, 11), MON)).toBe('month');
    expect(periodKind(quarterRange(2026, 0), MON)).toBe('quarter');
    expect(periodKind(yearRange(2026), MON)).toBe('year');
    expect(periodKind({ from: '2026-11-30', to: '2026-12-06' }, MON)).toBe('week');
    expect(periodKind({ from: '2026-12-01', to: '2026-12-10' }, MON)).toBe('custom');
  });

  it('steps by the period’s own kind', () => {
    expect(shiftRange(monthRange(2026, 11), 1, MON)).toEqual(monthRange(2027, 0));
    expect(shiftRange(monthRange(2026, 0), -1, MON)).toEqual(monthRange(2025, 11));
    expect(shiftRange({ from: '2026-11-30', to: '2026-12-06' }, -1, MON)).toEqual({
      from: '2026-11-23',
      to: '2026-11-29',
    });
    expect(shiftRange(quarterRange(2026, 3), 1, MON)).toEqual(quarterRange(2027, 0));
    expect(shiftRange({ from: '2026-12-01', to: '2026-12-10' }, 1, MON)).toEqual({
      from: '2026-12-11',
      to: '2026-12-20',
    });
  });

  it('finds the current period of a kind', () => {
    const today = new Date(2026, 11, 2);
    expect(currentPeriod('week', today, MON)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(currentPeriod('custom', today, MON)).toEqual(monthRange(2026, 11));
  });

  it('finds the period of the same kind around a day', () => {
    const day = new Date(2025, 4, 20);
    expect(periodAround(yearRange(2026), day, MON)).toEqual(yearRange(2025));
    expect(periodAround(quarterRange(2026, 3), day, MON)).toEqual(quarterRange(2025, 1));
    expect(periodAround(monthRange(2026, 11), day, MON)).toEqual(monthRange(2025, 4));
    expect(periodAround(weekRange(new Date(2026, 11, 2), MON), day, MON)).toEqual({
      from: '2025-05-19',
      to: '2025-05-25',
    });
    // A span moves by whole spans of its length, to the one the day falls in.
    const span = { from: '2026-12-01', to: '2026-12-10' };
    expect(periodAround(span, new Date(2026, 11, 25), MON)).toEqual({
      from: '2026-12-21',
      to: '2026-12-30',
    });
    expect(periodAround(span, new Date(2026, 10, 30), MON)).toEqual({
      from: '2026-11-21',
      to: '2026-11-30',
    });
    expect(periodAround(span, new Date(2026, 11, 10), MON)).toEqual(span);
  });

  it('covers the years with time, two years back and next year, and the picked period', () => {
    const today = new Date(2026, 11, 4);
    expect(pickerYears(undefined, monthRange(2026, 11), today)).toEqual({
      first: 2024,
      last: 2027,
    });
    expect(pickerYears('2019-03-02', monthRange(2026, 11), today)).toEqual({
      first: 2019,
      last: 2027,
    });
    expect(pickerYears('2026-01-05', yearRange(2015), today)).toEqual({ first: 2015, last: 2027 });
    expect(pickerYears('2026-01-05', yearRange(2030), today)).toEqual({ first: 2024, last: 2030 });
  });

  it('scrolls faster the further a drag goes past the edge', () => {
    expect(edgeSpeed(500, 100, 1000)).toBe(0);
    expect(edgeSpeed(124, 100, 1000)).toBe(0);
    expect(edgeSpeed(110, 100, 1000)).toBeLessThan(0);
    expect(edgeSpeed(990, 100, 1000)).toBeGreaterThan(0);
    expect(edgeSpeed(1200, 100, 1000)).toBeGreaterThan(edgeSpeed(990, 100, 1000));
    expect(edgeSpeed(5000, 100, 1000)).toBe(40);
  });

  it('lists the ISO weeks with days in a year', () => {
    const weeks = weeksOfYear(2026, MON);
    expect(weeks[0]).toEqual({ from: '2025-12-29', to: '2026-01-04', number: 1 });
    expect(weeks.at(-1)).toMatchObject({ from: '2026-12-28', to: '2027-01-03', number: 53 });
    expect(weeks).toHaveLength(53);
    expect(weeks.find((w) => w.from === '2026-11-30')?.number).toBe(49);
  });

  it('splits a range into months or weeks, clipped to it', () => {
    const r = { from: '2026-11-20', to: '2026-12-08' };
    expect(periodsIn(r, 'month', MON)).toEqual([
      { from: '2026-11-20', to: '2026-11-30' },
      { from: '2026-12-01', to: '2026-12-08' },
    ]);
    expect(periodsIn(r, 'week', MON).map((p) => p.from)).toEqual([
      '2026-11-20',
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
    ]);
  });

  it('titles and labels (en-GB)', () => {
    expect(periodTitle(monthRange(2026, 11), MON, GB)).toEqual({ main: 'December', sub: '2026' });
    expect(periodTitle({ from: '2026-11-30', to: '2026-12-06' }, MON, GB)).toEqual({
      main: 'Week 49',
      sub: '30 Nov – 6 Dec 2026',
    });
    expect(periodTitle(quarterRange(2026, 3), MON, GB)).toEqual({ main: 'Q4', sub: '2026' });
    expect(periodTitle({ from: '2026-10-01', to: '2026-12-14' }, MON, GB)).toEqual({
      main: '1 Oct – 14 Dec 2026',
      sub: '75 days',
    });
    expect(periodLabel(monthRange(2026, 11), 'month', MON, GB)).toBe('December 2026');
    expect(periodLabel({ from: '2026-12-07', to: '2026-12-13' }, 'week', MON, GB)).toBe(
      'Week 50 · 7–13 Dec',
    );
  });
});

describe('week numbers', () => {
  it('belong to the year of their Thursday, not of their last day', () => {
    const lastOf2026 = new Date(2026, 11, 28); // Mon 28 Dec 2026 – Sun 3 Jan 2027
    expect([weekNumber(lastOf2026), weekYear(lastOf2026)]).toEqual([53, 2026]);
    const firstOf2026 = new Date(2025, 11, 29); // Mon 29 Dec 2025 – Sun 4 Jan 2026
    expect([weekNumber(firstOf2026), weekYear(firstOf2026)]).toEqual([1, 2026]);
    const mid = new Date(2026, 11, 7);
    expect([weekNumber(mid), weekYear(mid)]).toEqual([50, 2026]);
  });
});
