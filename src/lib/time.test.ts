import { describe, expect, it } from 'vitest';
import type { Entry } from '../../shared/types.ts';
import { layoutIntervals } from './layout.ts';
import { totalsByDay, totalsByProject } from './stats.ts';
import {
  addDays,
  atMinutes,
  dateFormat,
  dayKey,
  formatDuration,
  HOUR,
  MINUTE,
  monthGridDays,
  rangeOf,
  shift,
  startOfWeek,
} from './time.ts';

describe('calendar math', () => {
  it('starts weeks on the requested weekday', () => {
    const tue = new Date(2026, 11, 1);
    expect(dayKey(startOfWeek(tue, 1))).toBe('2026-11-30');
    expect(dayKey(startOfWeek(tue, 0))).toBe('2026-11-29');
  });

  it('is DST-safe (Europe/Oslo springs forward 2026-03-29)', () => {
    const sat = new Date(2026, 2, 28);
    expect(dayKey(addDays(sat, 1))).toBe('2026-03-29');
    expect(dayKey(addDays(sat, 2))).toBe('2026-03-30');
    const { from, to } = rangeOf('day', new Date(2026, 2, 29), 1);
    expect((to.getTime() - from.getTime()) / HOUR).toBe(23);
    expect(new Date(atMinutes(new Date(2026, 2, 29), 9 * 60)).getHours()).toBe(9);
  });

  it('builds a month grid of full weeks', () => {
    const days = monthGridDays(new Date(2026, 11, 15), 1);
    expect(days).toHaveLength(35);
    expect(dayKey(days[0])).toBe('2026-11-30');
    expect(dayKey(days[34])).toBe('2027-01-03');
  });

  it('shifts months without overflowing short months', () => {
    expect(dayKey(shift('month', new Date(2026, 0, 31), 1))).toBe('2026-02-28');
  });

  it('formats durations', () => {
    expect(formatDuration(90 * MINUTE)).toBe('1:30');
    expect(formatDuration(37 * HOUR + 5 * MINUTE)).toBe('37:05');
    expect(formatDuration(65 * MINUTE + 9000, 'clockSeconds')).toBe('1:05:09');
    expect(formatDuration(45 * MINUTE, 'short')).toBe('45m');
    expect(formatDuration(2 * HOUR, 'short')).toBe('2h');
  });
});

const e = (
  id: string,
  start: number,
  end: number | null,
  projectId: string | null = null,
): Entry => ({
  id,
  day: dayKey(start),
  start,
  end,
  duration: end === null ? 0 : end - start,
  projectId,
  description: '',
  note: '',
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
});

describe('totals', () => {
  const at = (s: string) => new Date(s).getTime();

  it('splits entries across midnight', () => {
    const totals = totalsByDay([e('a', at('2026-12-01T23:00'), at('2026-12-02T01:30'))], 0);
    expect(totals.get('2026-12-01')).toBe(HOUR);
    expect(totals.get('2026-12-02')).toBe(90 * MINUTE);
  });

  it('counts an entry without a time of day fully on its day', () => {
    const untimed: Entry = {
      ...e('u', 0, null),
      day: '2026-12-03',
      start: null,
      duration: 7 * HOUR,
    };
    const totals = totalsByDay([untimed], 0);
    expect(totals.get('2026-12-03')).toBe(7 * HOUR);
    const week = [at('2026-11-30T00:00'), at('2026-12-07T00:00')] as const;
    expect(totalsByProject([untimed], ...week, 0).get('')).toBe(7 * HOUR);
    expect(totalsByProject([untimed], at('2026-12-04T00:00'), Infinity, 0).size).toBe(0);
  });

  it('counts running entries up to now', () => {
    const now = at('2026-12-01T10:30');
    const totals = totalsByProject([e('a', at('2026-12-01T09:00'), null, 'p')], 0, Infinity, now);
    expect(totals.get('p')).toBe(90 * MINUTE);
  });
});

describe('layoutIntervals', () => {
  it('puts overlapping blocks in lanes and lets free blocks span', () => {
    const layout = layoutIntervals([
      { id: 'a', start: 0, end: 60 },
      { id: 'b', start: 30, end: 90 },
      { id: 'c', start: 60, end: 120 },
      { id: 'd', start: 200, end: 260 },
    ]);
    expect(layout.get('a')).toEqual({ lane: 0, lanes: 2, span: 1 });
    expect(layout.get('b')).toEqual({ lane: 1, lanes: 2, span: 1 });
    expect(layout.get('c')).toEqual({ lane: 0, lanes: 2, span: 1 });
    expect(layout.get('d')).toEqual({ lane: 0, lanes: 1, span: 1 });
  });

  it('treats back-to-back blocks as not overlapping', () => {
    const layout = layoutIntervals([
      { id: 'a', start: 0, end: 15 },
      { id: 'b', start: 15, end: 60 },
    ]);
    expect(layout.get('a')!.lanes).toBe(1);
    expect(layout.get('b')!.lanes).toBe(1);
  });
});

describe('dateFormat', () => {
  it('makes a formatter once per options and locale', () => {
    const a = dateFormat({ month: 'short' }, 'en-GB');
    expect(dateFormat({ month: 'short' }, 'en-GB')).toBe(a);
    expect(dateFormat({ month: 'long' }, 'en-GB')).not.toBe(a);
    expect(dateFormat({ month: 'short' }, 'nb-NO')).not.toBe(a);
    expect(a.format(new Date(2026, 11, 4))).toBe('Dec');
  });
});
