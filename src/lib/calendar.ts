/**
 * Calendar events next to tracked time: is a meeting tracked (mostly covered by entries), which days
 * does an event fall on, and which project does its title suggest.
 */

import type { CalendarEvent, Entry, Project } from '../../shared/types.ts';
import { isTimed } from './entry.ts';
import { entryEnd } from './stats.ts';
import { addDays, dayKey, fromDayKey } from './time.ts';

/** A meeting counts as tracked when entries cover at least this share of it. */
export const TRACKED_SHARE = 0.75;

/**
 * - `tracked`: entries cover most of it
 * - `untracked`: it's over, and most of it has no entry
 * - `upcoming`: it hasn't started yet
 * - `free`: all-day, marked free, or without length — nothing to track
 */
export type CalendarStatus = 'tracked' | 'untracked' | 'upcoming' | 'free';

/** The share of `[start, end)` covered by timed entries (overlapping entries counted once). */
export function coveredShare(
  span: { start: number; end: number },
  entries: Iterable<Entry>,
  now: number,
): number {
  const length = span.end - span.start;
  if (length <= 0) return 0;
  const parts: [number, number][] = [];
  for (const e of entries) {
    if (!isTimed(e)) continue;
    const a = Math.max(e.start, span.start);
    const b = Math.min(entryEnd(e, now), span.end);
    if (b > a) parts.push([a, b]);
  }
  parts.sort((x, y) => x[0] - y[0]);
  let covered = 0;
  let reach = span.start;
  for (const [a, b] of parts) {
    if (b <= reach) continue;
    covered += b - Math.max(a, reach);
    reach = b;
  }
  return covered / length;
}

/** The timed entry that covers most of `[start, end)` (the earlier one on a tie), or null. */
export function coveringEntry(
  span: { start: number; end: number },
  entries: Iterable<Entry>,
  now: number,
): Entry | null {
  let best: Entry | null = null;
  let most = 0;
  for (const e of entries) {
    if (!isTimed(e)) continue;
    const overlap = Math.min(entryEnd(e, now), span.end) - Math.max(e.start, span.start);
    if (overlap > most || (overlap === most && overlap > 0 && best && e.start < best.start!)) {
      best = e;
      most = overlap;
    }
  }
  return best;
}

export function calendarStatus(
  event: CalendarEvent,
  entries: Iterable<Entry>,
  now: number,
): CalendarStatus {
  if (event.allDay || event.free || event.start === null || event.end === null) return 'free';
  if (event.end <= event.start) return 'free';
  if (event.start > now) return 'upcoming';
  return coveredShare({ start: event.start, end: event.end }, entries, now) >= TRACKED_SHARE
    ? 'tracked'
    : 'untracked';
}

/** The local days an event is on: all-day events their days, timed ones every day they touch. */
export function calendarDays(event: CalendarEvent): string[] {
  const days: string[] = [];
  if (event.allDay) {
    for (let d = fromDayKey(event.firstDay!); dayKey(d) <= event.lastDay!; d = addDays(d, 1))
      days.push(dayKey(d));
    return days;
  }
  const last = dayKey(Math.max(event.start!, event.end! - 1));
  for (let d = fromDayKey(dayKey(event.start!)); dayKey(d) <= last; d = addDays(d, 1))
    days.push(dayKey(d));
  return days;
}

/** Events by the days they're on (sorted by start; all-day events first). */
export function eventsByDay(events: Iterable<CalendarEvent>): Map<string, CalendarEvent[]> {
  const map = new Map<string, CalendarEvent[]>();
  const sorted = [...events].sort(
    (a, b) => Number(b.allDay) - Number(a.allDay) || (a.start ?? 0) - (b.start ?? 0),
  );
  for (const e of sorted)
    for (const day of calendarDays(e)) {
      const list = map.get(day);
      if (list) list.push(e);
      else map.set(day, [e]);
    }
  return map;
}

/** The project whose name appears in a meeting's title, as a word (the longest such name wins). */
export function guessProject(title: string, projects: Iterable<Project>): Project | null {
  const text = title.toLowerCase();
  let best: Project | null = null;
  for (const p of projects) {
    if (p.archived) continue;
    const name = p.name.trim().toLowerCase();
    if (name.length < 2) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(text)) continue;
    if (!best || name.length > best.name.length) best = p;
  }
  return best;
}
