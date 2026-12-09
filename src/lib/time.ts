/** Local-time calendar helpers. Dates are plain `Date`s at local midnight unless noted. */

import { locale as appLocale, t } from './i18n.ts';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export type CalendarUnit = 'day' | 'week' | 'month' | 'year';

export function startOfDay(time: number | Date): Date {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** DST-safe: adds calendar days, not 24h blocks. */
export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const lastDay = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
  r.setDate(Math.min(d.getDate(), lastDay));
  return r;
}

/** `weekStartsOn`: 0 = Sunday … 6 = Saturday. */
export function startOfWeek(d: Date, weekStartsOn: number): Date {
  const day = startOfDay(d);
  const diff = (day.getDay() - weekStartsOn + 7) % 7;
  return addDays(day, -diff);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function startOfYear(d: Date): Date {
  return new Date(d.getFullYear(), 0, 1);
}

export function isSameDay(a: number | Date, b: number | Date): boolean {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}

export function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY);
}

/** Inclusive start, exclusive end. */
export interface Range {
  from: Date;
  to: Date;
}

export function rangeOf(unit: CalendarUnit, date: Date, weekStartsOn: number): Range {
  switch (unit) {
    case 'day': {
      const from = startOfDay(date);
      return { from, to: addDays(from, 1) };
    }
    case 'week': {
      const from = startOfWeek(date, weekStartsOn);
      return { from, to: addDays(from, 7) };
    }
    case 'month': {
      const from = startOfMonth(date);
      return { from, to: addMonths(from, 1) };
    }
    case 'year': {
      const from = startOfYear(date);
      return { from, to: new Date(from.getFullYear() + 1, 0, 1) };
    }
  }
}

export function shift(unit: CalendarUnit, date: Date, n: number): Date {
  switch (unit) {
    case 'day':
      return addDays(date, n);
    case 'week':
      return addDays(date, 7 * n);
    case 'month':
      return addMonths(date, n);
    case 'year':
      return new Date(date.getFullYear() + n, date.getMonth(), date.getDate());
  }
}

/** Days shown by the month grid: full weeks covering the month. */
export function monthGridDays(date: Date, weekStartsOn: number): Date[] {
  const first = startOfWeek(startOfMonth(date), weekStartsOn);
  const end = addMonths(startOfMonth(date), 1);
  const days: Date[] = [];
  for (let d = first; d < end || days.length % 7 !== 0; d = addDays(d, 1)) days.push(d);
  return days;
}

export function eachDay(range: Range): Date[] {
  const days: Date[] = [];
  for (let d = range.from; d < range.to; d = addDays(d, 1)) days.push(d);
  return days;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` in local time. */
export function dayKey(time: number | Date): string {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** `HH:MM`, 24-hour. */
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * A date formatter, made once per options and locale: making one is slow (far slower than using
 * it), and labels, titles and tooltips ask for the same ones over and over.
 */
export function dateFormat(
  options: Intl.DateTimeFormatOptions,
  locale: string | undefined = appLocale,
): Intl.DateTimeFormat {
  const key = `${locale ?? ''}|${JSON.stringify(options)}`;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, format);
  }
  return format;
}

export function formatTime(time: number): string {
  const d = new Date(time);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatClock(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** Minutes since local midnight of the day containing `time`. */
export function minutesOfDay(time: number): number {
  const d = new Date(time);
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

/** Epoch ms for `minutes` after local midnight of `day` (DST-safe). */
export function atMinutes(day: Date | number, minutes: number): number {
  const d = startOfDay(day);
  d.setHours(0, Math.round(minutes), 0, 0);
  return d.getTime();
}

/**
 * Durations.
 *  - `clock`: `1:05` (h:mm) — what spreadsheets understand as a duration.
 *  - `clockSeconds`: `1:05:09` for running timers.
 *  - `short`: `1h 5m` (in Japanese `1時間5分`).
 */
export function formatDuration(
  ms: number,
  style: 'clock' | 'clockSeconds' | 'short' = 'clock',
): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const totalMinutes =
    style === 'clockSeconds' ? Math.floor(totalSeconds / 60) : Math.round(ms / MINUTE);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (style === 'clockSeconds') return `${h}:${pad(m)}:${pad(totalSeconds % 60)}`;
  if (style === 'clock') return `${h}:${pad(m)}`;
  if (h === 0) return t('{m}m', { m });
  return m === 0 ? t('{h}h', { h }) : t('{h}h {m}m', { h, m });
}

/** First day of week for the user's locale (0 = Sunday). Falls back to Monday. */
export function localeWeekStart(locale = globalThis.navigator?.language ?? 'en-GB'): number {
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info) return info.firstDay % 7;
  } catch {
    // ignore and fall back
  }
  return 1;
}
