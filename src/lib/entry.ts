/** Entry shapes and the rules that keep `day` and `duration` consistent with the times. */

import type { Entry } from '../../shared/types.ts';
import { dayKey, fromDayKey } from './time.ts';

export type TimedEntry = Entry & { start: number; end: number };
export type RunningEntry = Entry & { start: number; end: null };

export const isTimed = (e: Entry): e is Entry & { start: number } => e.start !== null;
export const isRunning = (e: Entry): e is RunningEntry => e.start !== null && e.end === null;
export const isUntimed = (e: Entry) => e.start === null;
/** An untimed entry whose required duration hasn't been filled in yet. */
export const isMissingDuration = (e: Entry) => e.start === null && e.duration <= 0;

/**
 * Derives what follows from the times: a timed entry's day is the day it starts and its duration is
 * end − start; an untimed entry has no end. Applied to every entry before it is saved.
 */
export function normalizeEntry(e: Entry): Entry {
  if (e.start === null)
    return e.end === null && e.duration >= 0
      ? e
      : { ...e, end: null, duration: Math.max(0, e.duration) };
  const day = dayKey(e.start);
  const duration = e.end === null ? 0 : Math.max(0, e.end - e.start);
  return day === e.day && duration === e.duration ? e : { ...e, day, duration };
}

/** Tracked milliseconds (a running timer counts up to `now`). */
export const entryDuration = (e: Entry, now: number) =>
  isRunning(e) ? Math.max(0, now - e.start) : e.duration;

/** Sort key: untimed entries first within their day, then by start. */
export const sortTime = (e: Entry) => e.start ?? fromDayKey(e.day).getTime();

export const byTime = (a: Entry, b: Entry) =>
  sortTime(a) - sortTime(b) || a.createdAt - b.createdAt;
