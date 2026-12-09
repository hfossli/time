/**
 * Report periods: a range of whole calendar days, picked as a week, a month, a quarter, a year or any
 * span between them (click one, Shift+click or drag to another).
 */

import {
  addDays,
  addMonths,
  dateFormat,
  dayKey,
  daysBetween,
  fromDayKey,
  startOfWeek,
} from './time.ts';
import { locale as appLocale, t } from './i18n.ts';

/** Whole local days, both ends inclusive (`YYYY-MM-DD`). */
export interface DayRange {
  from: string;
  to: string;
}

export type PeriodKind = 'week' | 'month' | 'quarter' | 'year' | 'custom';

export function monthRange(year: number, month: number): DayRange {
  return {
    from: dayKey(new Date(year, month, 1)),
    to: dayKey(new Date(year, month + 1, 0)),
  };
}

export function quarterRange(year: number, quarter: number): DayRange {
  return { from: monthRange(year, quarter * 3).from, to: monthRange(year, quarter * 3 + 2).to };
}

export function yearRange(year: number): DayRange {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

export function weekRange(day: Date, weekStartsOn: number): DayRange {
  const start = startOfWeek(day, weekStartsOn);
  return { from: dayKey(start), to: dayKey(addDays(start, 6)) };
}

/** The smallest range covering both. */
export function spanRanges(a: DayRange, b: DayRange): DayRange {
  return { from: a.from < b.from ? a.from : b.from, to: a.to > b.to ? a.to : b.to };
}

export function rangeDays(r: DayRange): number {
  return daysBetween(fromDayKey(r.from), fromDayKey(r.to)) + 1;
}

export const sameRange = (a: DayRange, b: DayRange) => a.from === b.from && a.to === b.to;

export function periodKind(r: DayRange, weekStartsOn: number): PeriodKind {
  const from = fromDayKey(r.from);
  const y = from.getFullYear();
  const m = from.getMonth();
  if (sameRange(r, yearRange(y))) return 'year';
  if (m % 3 === 0 && sameRange(r, quarterRange(y, m / 3))) return 'quarter';
  if (sameRange(r, monthRange(y, m))) return 'month';
  if (sameRange(r, weekRange(from, weekStartsOn))) return 'week';
  return 'custom';
}

/** The previous/next period of the same kind (a custom span moves by its own length). */
export function shiftRange(r: DayRange, n: number, weekStartsOn: number): DayRange {
  const from = fromDayKey(r.from);
  const y = from.getFullYear();
  const m = from.getMonth();
  switch (periodKind(r, weekStartsOn)) {
    case 'year':
      return yearRange(y + n);
    case 'quarter': {
      const d = addMonths(from, 3 * n);
      return quarterRange(d.getFullYear(), Math.floor(d.getMonth() / 3));
    }
    case 'month': {
      const d = addMonths(new Date(y, m, 1), n);
      return monthRange(d.getFullYear(), d.getMonth());
    }
    case 'week':
      return weekRange(addDays(from, 7 * n), weekStartsOn);
    case 'custom': {
      const days = rangeDays(r) * n;
      return { from: dayKey(addDays(from, days)), to: dayKey(addDays(fromDayKey(r.to), days)) };
    }
  }
}

/** The period of the same kind that contains `today` (custom spans fall back to the month). */
export function currentPeriod(kind: PeriodKind, today: Date, weekStartsOn: number): DayRange {
  const y = today.getFullYear();
  switch (kind) {
    case 'year':
      return yearRange(y);
    case 'quarter':
      return quarterRange(y, Math.floor(today.getMonth() / 3));
    case 'week':
      return weekRange(today, weekStartsOn);
    default:
      return monthRange(y, today.getMonth());
  }
}

/**
 * The period of the same kind as `r` that contains `day`: the week, month, quarter or year around it;
 * a custom span moves by whole spans of its own length.
 */
export function periodAround(r: DayRange, day: Date, weekStartsOn: number): DayRange {
  const kind = periodKind(r, weekStartsOn);
  if (kind !== 'custom') return currentPeriod(kind, day, weekStartsOn);
  const n = Math.floor(daysBetween(fromDayKey(r.from), day) / rangeDays(r));
  return shiftRange(r, n, weekStartsOn);
}

/**
 * The years the period picker's timeline covers, oldest first: from the first year with time (and at
 * least two years back) to next year, always including the picked period.
 */
export function pickerYears(
  firstDay: string | undefined,
  range: DayRange,
  today: Date,
): { first: number; last: number } {
  const year = today.getFullYear();
  const first = Math.min(
    year - 2,
    Number(range.from.slice(0, 4)),
    firstDay ? Number(firstDay.slice(0, 4)) : year,
  );
  return { first, last: Math.max(year + 1, Number(range.to.slice(0, 4))) };
}

/**
 * Auto-scroll speed (px per frame) for a pointer at `x` while dragging in a strip from `left` to
 * `right`: none inside, faster the further it is into the `edge` or beyond.
 */
export function edgeSpeed(x: number, left: number, right: number, edge = 24): number {
  const out = x < left + edge ? x - (left + edge) : x > right - edge ? x - (right - edge) : 0;
  return out === 0 ? 0 : Math.sign(out) * Math.min(40, 3 + Math.abs(out) / 2);
}

/** ISO 8601 week number of the week that starts on `weekStart` (its Thursday decides the year). */
export function weekNumber(weekStart: Date): number {
  const thursday = addDays(weekStart, 3);
  const d = new Date(Date.UTC(thursday.getFullYear(), thursday.getMonth(), thursday.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

export interface Week extends DayRange {
  number: number;
}

/** Every week that has days in `year`, the first and last possibly starting/ending in another year. */
export function weeksOfYear(year: number, weekStartsOn: number): Week[] {
  const weeks: Week[] = [];
  for (
    let start = startOfWeek(new Date(year, 0, 1), weekStartsOn);
    start.getFullYear() <= year;
    start = addDays(start, 7)
  ) {
    if (addDays(start, 6).getFullYear() < year) continue;
    weeks.push({ ...weekRange(start, weekStartsOn), number: weekNumber(start) });
  }
  return weeks;
}

/** The months or weeks a range covers, each clipped to the range. */
export function periodsIn(r: DayRange, unit: 'month' | 'week', weekStartsOn: number): DayRange[] {
  const out: DayRange[] = [];
  let cursor = fromDayKey(r.from);
  while (dayKey(cursor) <= r.to) {
    const whole =
      unit === 'month'
        ? monthRange(cursor.getFullYear(), cursor.getMonth())
        : weekRange(cursor, weekStartsOn);
    const clipped = {
      from: whole.from < r.from ? r.from : whole.from,
      to: whole.to > r.to ? r.to : whole.to,
    };
    out.push(clipped);
    cursor = addDays(fromDayKey(whole.to), 1);
  }
  return out;
}

const fmt = dateFormat;

const isJapanese = (locale: string | undefined) => (locale ?? appLocale)?.startsWith('ja') ?? false;

/** `12月1日～7日`, `2026年12月29日～2027年1月4日`: Japanese puts the year and month first. */
function japaneseDays(r: DayRange, withYear: boolean): string {
  const from = fromDayKey(r.from);
  const to = fromDayKey(r.to);
  const sameYear = from.getFullYear() === to.getFullYear();
  const year = (d: Date) => (withYear ? `${d.getFullYear()}年` : '');
  const left = `${year(from)}${from.getMonth() + 1}月${from.getDate()}日`;
  if (r.from === r.to) return left;
  if (sameYear && from.getMonth() === to.getMonth()) return `${left}～${to.getDate()}日`;
  return `${left}～${sameYear ? '' : year(to)}${to.getMonth() + 1}月${to.getDate()}日`;
}

/** `1–7 Dec`, `29 Dec – 4 Jan 2027` (in Japanese `12月1日～7日`). */
export function formatDays(r: DayRange, withYear = false, locale?: string): string {
  if (isJapanese(locale)) return japaneseDays(r, withYear);
  const dayMonth = fmt({ day: 'numeric', month: 'short' }, locale);
  const dayMonthYear = fmt({ day: 'numeric', month: 'short', year: 'numeric' }, locale);
  const from = fromDayKey(r.from);
  const to = fromDayKey(r.to);
  if (r.from === r.to) return (withYear ? dayMonthYear : dayMonth).format(from);
  const sameMonth = from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear();
  if (sameMonth) {
    const tail = (withYear ? dayMonthYear : dayMonth).format(to);
    return `${from.getDate()}–${tail}`;
  }
  const sameYear = from.getFullYear() === to.getFullYear();
  const left = (withYear && !sameYear ? dayMonthYear : dayMonth).format(from);
  return `${left} – ${(withYear ? dayMonthYear : dayMonth).format(to)}`;
}

/**
 * A title for a period: `December 2026`, `Week 49, 2026`, `Q4 2026`, `2026`, `1 Oct – 14 Dec 2026`
 * (in Japanese `12月` `2026年`, `第49週` `2026年11月30日～12月6日`, `第4四半期` `2026年`, …).
 */
export function periodTitle(
  r: DayRange,
  weekStartsOn: number,
  locale?: string,
): { main: string; sub?: string } {
  const from = fromDayKey(r.from);
  const ja = isJapanese(locale);
  const year = ja ? `${from.getFullYear()}年` : String(from.getFullYear());
  switch (periodKind(r, weekStartsOn)) {
    case 'year':
      return { main: year };
    case 'quarter':
      return { main: t('Q{quarter}', { quarter: Math.floor(from.getMonth() / 3) + 1 }), sub: year };
    case 'month':
      return { main: fmt({ month: 'long' }, locale).format(from), sub: year };
    case 'week':
      return {
        main: t('Week {number}', { number: weekNumber(from) }),
        sub: ja
          ? formatDays(r, true, locale)
          : `${formatDays(r, false, locale)} ${fromDayKey(r.to).getFullYear()}`,
      };
    case 'custom':
      return { main: formatDays(r, true, locale), sub: t('{count} days', { count: rangeDays(r) }) };
  }
}

/** A label for a breakdown row: a whole month by name, otherwise its days. */
export function periodLabel(
  r: DayRange,
  unit: 'month' | 'week',
  weekStartsOn: number,
  locale?: string,
): string {
  const from = fromDayKey(r.from);
  if (unit === 'month')
    return sameRange(r, monthRange(from.getFullYear(), from.getMonth()))
      ? fmt({ month: 'long', year: 'numeric' }, locale).format(from)
      : formatDays(r, true, locale);
  return t('Week {number} · {days}', {
    number: weekNumber(startOfWeek(from, weekStartsOn)),
    days: formatDays(r, false, locale),
  });
}
