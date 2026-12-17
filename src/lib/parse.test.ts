import { describe, expect, it } from 'vitest';
import { parseBool, parseDate, parseDateTime, parseDuration, parseTime } from './parse.ts';
import { dayKey, HOUR, MINUTE } from './time.ts';

const today = new Date(2026, 11, 1, 12, 0);
const date = (s: string, order: 'DMY' | 'MDY' | 'YMD' = 'DMY') => {
  const d = parseDate(s, order, today);
  return d ? dayKey(d) : null;
};

describe('parseTime', () => {
  it.each([
    ['9', 540],
    ['09', 540],
    ['930', 570],
    ['0930', 570],
    ['1230', 750],
    ['9:30', 570],
    ['09:30:00', 570],
    ['9.30', 570],
    ['9am', 540],
    ['9:30 pm', 21 * 60 + 30],
    ['12am', 0],
    ['12pm', 720],
    ['0:00', 0],
    ['24:00', 1440],
  ])('%s → %i', (input, minutes) => expect(parseTime(input)).toBe(minutes));

  it.each(['', 'abc', '25:00', '9:60', '13pm', '24:30'])('rejects %j', (input) =>
    expect(parseTime(input)).toBeNull(),
  );
});

describe('parseDuration', () => {
  it.each([
    ['1:30', 90],
    ['0:45', 45],
    ['1:30:00', 90],
    ['12:00', 720],
    ['1.5', 90],
    ['1,5', 90],
    ['2', 120],
    ['.25', 15],
    ['90m', 90],
    ['45 min', 45],
    ['1h', 60],
    ['1.5h', 90],
    ['1h30', 90],
    ['1h 30m', 90],
    ['1 h 30 min', 90],
    ['1t 15m', 75],
    ['2 timer', 120],
    ['2 timmar', 120],
    ['1 tim 30 min', 90],
    ['1 timme', 60],
    ['1,5 tim', 90],
    ['45 minuter', 45],
  ])('%s → %i minutes', (input, minutes) => expect(parseDuration(input)).toBe(minutes * MINUTE));

  it.each(['', 'soon', '1:75', '-1'])('rejects %j', (input) =>
    expect(parseDuration(input)).toBeNull(),
  );

  it('handles long durations', () => expect(parseDuration('37:30')).toBe(37.5 * HOUR));
});

describe('parseDate', () => {
  it('reads ISO dates', () => {
    expect(date('2026-12-01')).toBe('2026-12-01');
    expect(date('2026/1/5')).toBe('2026-01-05');
    expect(date('2026-12-01T09:30:00Z')).toBe('2026-12-01');
  });

  it('reads dotted dates as day-first regardless of locale', () => {
    expect(date('01.12.2026', 'MDY')).toBe('2026-12-01');
    expect(date('1.12.26')).toBe('2026-12-01');
    expect(date('24.12')).toBe('2026-12-24');
  });

  it('uses the locale order for slashes, unless a part is > 12', () => {
    expect(date('12/1/2026', 'MDY')).toBe('2026-12-01');
    expect(date('1/12/2026', 'DMY')).toBe('2026-12-01');
    expect(date('13/1/2026', 'MDY')).toBe('2026-01-13');
    expect(date('1/13/2026', 'DMY')).toBe('2026-01-13');
  });

  it('reads month names in English and Norwegian', () => {
    expect(date('1 Dec 2026')).toBe('2026-12-01');
    expect(date('Dec 1, 2026')).toBe('2026-12-01');
    expect(date('December 1st 2026')).toBe('2026-12-01');
    expect(date('1. des. 2026')).toBe('2026-12-01');
    expect(date('17. mai')).toBe('2026-05-17');
    expect(date('Tue, Dec 1 2026')).toBe('2026-12-01');
    expect(date('tirsdag 1. desember 2026')).toBe('2026-12-01');
  });

  it('reads month and weekday names in Swedish', () => {
    expect(date('1 maj 2026')).toBe('2026-05-01');
    expect(date('6 juni')).toBe('2026-06-06');
    expect(date('tisdag 1 december 2026')).toBe('2026-12-01');
    expect(date('mån 30 nov')).toBe('2026-11-30');
    expect(date('lördag 5 december 2026')).toBe('2026-12-05');
    expect(date('sön 6 dec')).toBe('2026-12-06');
  });

  it('reads relative words and Excel serials', () => {
    expect(date('today')).toBe('2026-12-01');
    expect(date('yesterday')).toBe('2026-11-30');
    expect(date('i går')).toBe('2026-11-30');
    expect(date('idag')).toBe('2026-12-01');
    expect(date('i morgen')).toBe('2026-12-02');
    expect(date('i morgon')).toBe('2026-12-02');
    expect(date('imorgon')).toBe('2026-12-02');
    expect(date('46357')).toBe('2026-12-01');
  });

  it.each(['', 'soon', '31.02.2026', '2026-13-01', '123'])('rejects %j', (input) =>
    expect(date(input)).toBeNull(),
  );
});

describe('parseDateTime', () => {
  it('splits date and time', () => {
    const r = parseDateTime('2026-12-01 09:30', 'DMY', today);
    expect(r && [dayKey(r.date), r.minutes]).toEqual(['2026-12-01', 570]);
    const iso = parseDateTime('2026-12-01T14:05:00.000Z', 'DMY', today);
    expect(iso && [dayKey(iso.date), iso.minutes]).toEqual(['2026-12-01', 845]);
    const nb = parseDateTime('01.12.2026 9.30', 'DMY', today);
    expect(nb && [dayKey(nb.date), nb.minutes]).toEqual(['2026-12-01', 570]);
  });

  it('rejects plain times', () => expect(parseDateTime('09:30')).toBeNull());
});

describe('parseBool', () => {
  it.each([
    ['TRUE', true],
    ['yes', true],
    ['x', true],
    ['SANN', true],
    ['ja', true],
    ['FALSE', false],
    ['', false],
    ['nei', false],
    ['USANN', false],
    ['nej', false],
    ['Sant', true],
    ['falskt', false],
  ])('%s → %s', (input, value) => expect(parseBool(input)).toBe(value));

  it('rejects other text', () => expect(parseBool('maybe')).toBeNull());
});
