/**
 * The track dialog's days: each a row with an optional time range and an optional duration of its own.
 * `resolveSlots` turns them (plus what was typed in the quick input) into entries; `applySlotCell`
 * edits one cell with the same rules as the main table. A day without a time of day becomes an
 * untimed entry ("8h on Tuesday") — no times are invented.
 */

import { type DateOrder, parseDate, parseDuration, parseTime } from './parse.ts';
import { addDays, atMinutes, dayKey, fromDayKey, MINUTE, minutesOfDay } from './time.ts';

export interface Slot {
  /** `YYYY-MM-DD` */
  day: string;
  /** Minutes after midnight, or null. An end ≤ start (or > 1440) is on the next day. */
  start: number | null;
  end: number | null;
  /** This day's own duration (ms), when it has one; otherwise the typed duration applies. */
  duration?: number | null;
}

export interface ResolveInput {
  slots: Slot[];
  /** A range typed in the quick input; applies to every day. */
  range: { start: number; end: number } | null;
  /** A duration typed in the quick input (ms); applies to every day and wins over their ends. */
  duration: number | null;
  /** Editing a running entry: no end means it keeps running. */
  running?: boolean;
}

export interface ResolvedSlot {
  day: string;
  /** Epoch ms, or null for an untimed entry. */
  start: number | null;
  end: number | null;
  /** Milliseconds (0 while a timer runs). */
  duration: number;
  error: string | null;
}

export function resolveSlots(input: ResolveInput): ResolvedSlot[] {
  return input.slots.map((slot) => {
    const day = fromDayKey(slot.day);
    const length = input.duration ?? slot.duration ?? null;
    const startMin = input.range?.start ?? slot.start;
    const endMin = input.range ? input.range.end : slot.end;
    const fail = (error: string): ResolvedSlot => ({
      day: slot.day,
      start: null,
      end: null,
      duration: 0,
      error,
    });

    if (startMin === null && endMin === null) {
      if (length === null || length <= 0) return fail('How long? Type a duration like 8 or 7.5h');
      return { day: slot.day, start: null, end: null, duration: length, error: null };
    }
    if (startMin !== null) {
      const start = atMinutes(day, startMin);
      let end: number | null;
      if (input.duration !== null && !input.range) end = start + input.duration;
      else if (endMin !== null) {
        end = atMinutes(day, endMin);
        if (end <= start) end = atMinutes(addDays(day, 1), endMin);
      } else if (length !== null) end = start + length;
      else if (input.running) end = null;
      else return fail('Add an end time or a duration');
      return { day: slot.day, start, end, duration: end === null ? 0 : end - start, error: null };
    }
    // Only an end time: the start follows from the duration.
    if (length === null) return fail('Add a start time or a duration');
    const end = atMinutes(day, endMin!);
    return { day: slot.day, start: end - length, end, duration: length, error: null };
  });
}

/**
 * Writes what each day resolves to back into the rows, so the quick input's range/duration can be
 * dropped before the rows are edited by hand without anything changing.
 */
export function adoptResolved<T extends Slot>(rows: T[], resolved: ResolvedSlot[]): T[] {
  return rows.map((row, i) => {
    const r = resolved[i];
    if (!r || r.error) return row;
    if (r.start === null) return { ...row, start: null, end: null, duration: r.duration };
    const start = minutesOfDay(r.start);
    const end = r.end === null ? null : start + Math.round((r.end - r.start) / MINUTE);
    return { ...row, start, end, duration: null };
  });
}

export type SlotColumn = 'date' | 'start' | 'end' | 'duration';

/**
 * One cell of a day row, from text. Same rules as the main table: a time range needs both ends (the
 * missing one follows from the duration); a duration on a day with a start sets its end; clearing a time
 * removes it; the date can be changed but not cleared. Blank text is ignored unless `clear`.
 */
export function applySlotCell<T extends Slot>(
  row: T,
  col: SlotColumn,
  text: string,
  ctx: { dateOrder: DateOrder; now: number; clear: boolean },
): { row: T } | { error: string } {
  const value = text.trim();
  if (!value) {
    if (!ctx.clear || col === 'date') return { row };
    if (col === 'duration')
      return { row: row.start !== null && row.end !== null ? row : { ...row, duration: null } };
    return { row: { ...row, [col]: null } };
  }
  switch (col) {
    case 'date': {
      const day = parseDate(value, ctx.dateOrder, new Date(ctx.now));
      return day ? { row: { ...row, day: dayKey(day) } } : { error: 'a date' };
    }
    case 'start':
    case 'end': {
      const minutes = parseTime(value);
      if (minutes === null) return { error: 'a time' };
      const next = { ...row, [col]: minutes };
      // With both ends set, the range decides the duration.
      return { row: next.start !== null && next.end !== null ? { ...next, duration: null } : next };
    }
    case 'duration': {
      const ms = parseDuration(value);
      if (ms === null) return { error: 'a duration' };
      if (row.start !== null)
        return { row: { ...row, end: row.start + Math.round(ms / MINUTE), duration: null } };
      return { row: { ...row, duration: ms } };
    }
  }
}
