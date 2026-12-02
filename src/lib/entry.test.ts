import { describe, expect, it } from 'vitest';
import type { Entry } from '../../shared/types.ts';
import { byTime, entryDuration, isMissingDuration, normalizeEntry } from './entry.ts';
import { HOUR } from './time.ts';

const at = (d: string, hm: string) => new Date(`${d}T${hm}:00`).getTime();
const entry = (fields: Partial<Entry>): Entry => ({
  id: 'x',
  description: '',
  note: '',
  projectId: null,
  day: '2026-12-01',
  start: null,
  end: null,
  duration: 0,
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});

describe('normalizeEntry', () => {
  it('derives day and duration from the times', () => {
    const e = normalizeEntry(
      entry({
        day: '1999-01-01',
        start: at('2026-12-03', '09:00'),
        end: at('2026-12-03', '17:30'),
      }),
    );
    expect([e.day, e.duration]).toEqual(['2026-12-03', 8.5 * HOUR]);
  });

  it('keeps an untimed entry as it is, and drops a stray end', () => {
    const e = entry({ duration: 2 * HOUR });
    expect(normalizeEntry(e)).toBe(e);
    expect(normalizeEntry(entry({ end: 5, duration: HOUR })).end).toBeNull();
  });

  it('a running timer has no stored duration; it counts up', () => {
    const running = normalizeEntry(entry({ start: at('2026-12-01', '13:00'), duration: 99 }));
    expect(running.duration).toBe(0);
    expect(entryDuration(running, at('2026-12-01', '14:30'))).toBe(1.5 * HOUR);
  });
});

describe('helpers', () => {
  it('flags untimed entries without hours as missing a duration', () => {
    expect(isMissingDuration(entry({}))).toBe(true);
    expect(isMissingDuration(entry({ duration: HOUR }))).toBe(false);
    expect(isMissingDuration(entry({ start: 1, end: 1 }))).toBe(false);
  });

  it('sorts untimed entries first within their day', () => {
    const list = [
      entry({ id: 'timed', start: at('2026-12-01', '08:00'), end: at('2026-12-01', '09:00') }),
      entry({ id: 'next-day', day: '2026-12-02', duration: HOUR }),
      entry({ id: 'untimed', duration: HOUR }),
    ];
    expect(list.sort(byTime).map((e) => e.id)).toEqual(['untimed', 'timed', 'next-day']);
  });
});
