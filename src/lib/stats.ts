import type { Entry } from '../../shared/types.ts';
import { entryDuration } from './entry.ts';
import { addDays, dayKey, fromDayKey, startOfDay } from './time.ts';

/** End of a timed entry (a running timer ends `now`). */
export const entryEnd = (e: Entry & { start: number }, now: number) =>
  e.end ?? Math.max(now, e.start);

/** Milliseconds of `e` inside [from, to). An untimed entry counts fully when its day starts inside. */
export function durationWithin(e: Entry, from: number, to: number, now: number): number {
  if (e.start === null) {
    const dayStart = fromDayKey(e.day).getTime();
    return dayStart >= from && dayStart < to ? e.duration : 0;
  }
  return Math.max(
    0,
    Math.min(entryEnd(e as Entry & { start: number }, now), to) - Math.max(e.start, from),
  );
}

export function overlaps(e: Entry, from: number, to: number, now: number): boolean {
  if (e.start === null) {
    const dayStart = fromDayKey(e.day).getTime();
    return dayStart >= from && dayStart < to;
  }
  return e.start < to && entryEnd(e as Entry & { start: number }, now) > from;
}

/** Total per local day (`YYYY-MM-DD`), splitting timed entries that cross midnight. */
export function totalsByDay(entries: Iterable<Entry>, now: number): Map<string, number> {
  const totals = new Map<string, number>();
  const add = (key: string, ms: number) => ms > 0 && totals.set(key, (totals.get(key) ?? 0) + ms);
  for (const e of entries) {
    if (e.start === null) {
      add(e.day, entryDuration(e, now));
      continue;
    }
    const end = entryEnd(e as Entry & { start: number }, now);
    for (let day = startOfDay(e.start); day.getTime() < end; day = addDays(day, 1))
      add(dayKey(day), durationWithin(e, day.getTime(), addDays(day, 1).getTime(), now));
  }
  return totals;
}

/** Total per project id (`''` = no project) inside [from, to). */
export function totalsByProject(
  entries: Iterable<Entry>,
  from: number,
  to: number,
  now: number,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const e of entries) {
    const ms = durationWithin(e, from, to, now);
    if (ms > 0) totals.set(e.projectId ?? '', (totals.get(e.projectId ?? '') ?? 0) + ms);
  }
  return totals;
}
