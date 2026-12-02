import { describe, expect, it } from 'vitest';
import { HOUR } from './time.ts';
import { adoptResolved, applySlotCell, resolveSlots, type Slot } from './track.ts';

const at = (d: string, hm: string) => new Date(`${d}T${hm}:00`).getTime();
const base = { range: null, duration: null };
const day = (
  d: string,
  start: number | null = null,
  end: number | null = null,
  duration: number | null = null,
): Slot => ({ day: d, start, end, duration });
const ctx = { dateOrder: 'DMY' as const, now: at('2026-12-02', '14:30'), clear: true };

describe('resolveSlots', () => {
  it('a day without a time of day becomes an untimed entry — no times are invented', () => {
    const [mon, tue] = resolveSlots({
      ...base,
      duration: 8 * HOUR,
      slots: [day('2026-11-30'), day('2026-12-01')],
    });
    expect(mon).toEqual({
      day: '2026-11-30',
      start: null,
      end: null,
      duration: 8 * HOUR,
      error: null,
    });
    expect(tue.start).toBeNull();
  });

  it('asks for a duration when there is no time range', () => {
    expect(resolveSlots({ ...base, slots: [day('2026-12-01')] })[0].error).toMatch(/How long/);
    expect(resolveSlots({ ...base, duration: 0, slots: [day('2026-12-01')] })[0].error).toMatch(
      /How long/,
    );
  });

  it('uses each day’s own duration, and the typed duration over it', () => {
    const slots = [day('2026-12-01', null, null, 6 * HOUR), day('2026-12-02')];
    expect(resolveSlots({ ...base, slots }).map((s) => s.error ?? s.duration / HOUR)).toEqual([
      6,
      expect.stringMatching(/How long/),
    ]);
    const typed = resolveSlots({ ...base, slots, duration: 8 * HOUR });
    expect(typed.map((s) => s.duration / HOUR)).toEqual([8, 8]);
  });

  it('uses each day’s range, a typed range for all days, and lets a typed duration set the end', () => {
    const slots = [day('2026-11-30', 540, 1020), day('2026-12-01', 600, 660)];
    expect(resolveSlots({ ...base, slots }).map((s) => s.duration / HOUR)).toEqual([8, 1]);
    const typed = resolveSlots({ ...base, slots, range: { start: 480, end: 960 } });
    expect(typed.map((s) => s.start)).toEqual([
      at('2026-11-30', '08:00'),
      at('2026-12-01', '08:00'),
    ]);
    const shortened = resolveSlots({ ...base, slots, duration: 2 * HOUR });
    expect(shortened.map((s) => s.end)).toEqual([
      at('2026-11-30', '11:00'),
      at('2026-12-01', '12:00'),
    ]);
  });

  it('completes a start or an end from the duration', () => {
    const [fromStart, fromEnd] = resolveSlots({
      ...base,
      slots: [day('2026-12-01', 600, null, 2 * HOUR), day('2026-12-01', null, 1020, 3 * HOUR)],
    });
    expect([fromStart.start, fromStart.end]).toEqual([
      at('2026-12-01', '10:00'),
      at('2026-12-01', '12:00'),
    ]);
    expect([fromEnd.start, fromEnd.end]).toEqual([
      at('2026-12-01', '14:00'),
      at('2026-12-01', '17:00'),
    ]);
  });

  it('wraps ranges past midnight and keeps running entries running', () => {
    const [late] = resolveSlots({ ...base, slots: [day('2026-12-01', 1320, 120)] });
    expect(late.end).toBe(at('2026-12-02', '02:00'));
    const [running] = resolveSlots({ ...base, running: true, slots: [day('2026-12-02', 780)] });
    expect(running).toMatchObject({ end: null, error: null });
  });
});

describe('applySlotCell', () => {
  const apply = (row: Slot, col: Parameters<typeof applySlotCell>[1], text: string) => {
    const result = applySlotCell(row, col, text, ctx);
    if ('error' in result) throw new Error(result.error);
    return result.row;
  };

  it('sets the date, never clears it', () => {
    expect(apply(day('2026-12-01'), 'date', '24.12').day).toBe('2026-12-24');
    expect(apply(day('2026-12-01'), 'date', '').day).toBe('2026-12-01');
  });

  it('a start plus an end decides the duration', () => {
    const row = apply(apply(day('2026-12-01', null, null, 6 * HOUR), 'start', '9'), 'end', '17');
    expect(row).toMatchObject({ start: 540, end: 1020, duration: null });
  });

  it('a duration on a day with a start sets its end; without one it is the day’s hours', () => {
    expect(apply(day('2026-12-01', 540, 1020), 'duration', '2')).toMatchObject({
      end: 660,
      duration: null,
    });
    expect(apply(day('2026-12-01'), 'duration', '7,5')).toMatchObject({ duration: 7.5 * HOUR });
  });

  it('clearing removes a time or the day’s own duration', () => {
    expect(apply(day('2026-12-01', 540, 1020), 'start', '')).toMatchObject({
      start: null,
      end: 1020,
    });
    expect(apply(day('2026-12-01', null, null, HOUR), 'duration', '').duration).toBeNull();
    const keep = applySlotCell(day('2026-12-01', 540), 'start', '', { ...ctx, clear: false });
    expect(keep).toEqual({ row: day('2026-12-01', 540) });
  });

  it('reports what it couldn’t read', () => {
    expect(applySlotCell(day('2026-12-01'), 'start', 'soon', ctx)).toEqual({ error: 'a time' });
  });
});

describe('adoptResolved', () => {
  it('writes the typed range or duration into the rows', () => {
    const rows = [day('2026-12-01'), day('2026-12-02', 600)];
    const resolved = resolveSlots({ ...base, slots: rows, duration: 2 * HOUR });
    expect(adoptResolved(rows, resolved)).toEqual([
      day('2026-12-01', null, null, 2 * HOUR),
      day('2026-12-02', 600, 720),
    ]);
  });
});
