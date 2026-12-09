/**
 * The Reports view's hours chart: hours per day, week or month of a period, stacked by project (the
 * biggest at the bottom; small ones folded into "Other projects"), and a clean hour axis.
 */

import type { Entry, Project } from '../../shared/types.ts';
import { entryDuration } from './entry.ts';
import { t } from './i18n.ts';
import { type DayRange, periodsIn, rangeDays, shiftRange } from './period.ts';
import { entriesIn } from './report.ts';
import { addDays, dayKey, fromDayKey, HOUR } from './time.ts';

export type ChartUnit = 'day' | 'week' | 'month';

/** At most this many columns; a finer unit is offered only below it. */
export const MAX_COLUMNS = 62;
/** Projects drawn on their own; the rest are folded into "Other projects". */
export const MAX_SERIES = 6;

export interface ChartSeries {
  /** Project id; '' for time without a project; '*' for the folded rest. */
  key: string;
  name: string;
  /** The project's color; null for "No project" and "Other projects" (neutral). */
  color: string | null;
  ms: number;
}

export interface ChartBucket {
  range: DayRange;
  ms: number;
  billableMs: number;
  /** Milliseconds per series, in the order of `series`. */
  values: number[];
}

export interface HoursChartData {
  unit: ChartUnit;
  series: ChartSeries[];
  buckets: ChartBucket[];
  /** The largest bucket. */
  maxMs: number;
}

export const OTHER = '*';

/** The days, weeks or months of a range, each clipped to it. */
export function bucketsIn(range: DayRange, unit: ChartUnit, weekStartsOn: number): DayRange[] {
  if (unit !== 'day') return periodsIn(range, unit, weekStartsOn);
  const days: DayRange[] = [];
  for (let d = fromDayKey(range.from); dayKey(d) <= range.to; d = addDays(d, 1))
    days.push({ from: dayKey(d), to: dayKey(d) });
  return days;
}

/** Units that give the range between 2 and `MAX_COLUMNS` columns, finest first. */
export function chartUnits(range: DayRange, weekStartsOn: number): ChartUnit[] {
  return (['day', 'week', 'month'] as const).filter((unit) => {
    const n = bucketsIn(range, unit, weekStartsOn).length;
    return n >= 2 && n <= MAX_COLUMNS;
  });
}

/** Days for up to a month, weeks for up to a quarter or so, months beyond. */
export function defaultUnit(range: DayRange, weekStartsOn: number): ChartUnit {
  const units = chartUnits(range, weekStartsOn);
  const days = rangeDays(range);
  const wanted: ChartUnit = days <= 31 ? 'day' : days <= 125 ? 'week' : 'month';
  return units.includes(wanted) ? wanted : (units[0] ?? 'day');
}

export function hoursChart(
  byDay: Map<string, Entry[]>,
  projects: Map<string, Project>,
  range: DayRange,
  unit: ChartUnit,
  weekStartsOn: number,
  now: number,
  maxSeries = MAX_SERIES,
): HoursChartData {
  const periods = bucketsIn(range, unit, weekStartsOn);
  const perBucket = periods.map((period) => {
    const byKey = new Map<string, number>();
    let billableMs = 0;
    for (const e of entriesIn(byDay, period)) {
      const ms = entryDuration(e, now);
      if (ms <= 0) continue;
      const key = e.projectId ?? '';
      byKey.set(key, (byKey.get(key) ?? 0) + ms);
      if (e.billable) billableMs += ms;
    }
    return { period, byKey, billableMs };
  });

  const totals = new Map<string, number>();
  for (const b of perBucket)
    for (const [key, ms] of b.byKey) totals.set(key, (totals.get(key) ?? 0) + ms);
  const ranked = [...totals].sort((a, b) => b[1] - a[1]);
  // Folding a single project into "Other" hides its name for nothing: keep it.
  const named = ranked.length > maxSeries + 1 ? ranked.slice(0, maxSeries) : ranked;
  const folded = ranked.slice(named.length);

  const series: ChartSeries[] = named.map(([key, ms]) => {
    const project = key ? projects.get(key) : undefined;
    return {
      key,
      name: key ? (project?.name ?? t('Deleted project')) : t('No project'),
      color: project?.color ?? null,
      ms,
    };
  });
  if (folded.length)
    series.push({
      key: OTHER,
      name: t('{count} other projects', { count: folded.length }),
      color: null,
      ms: folded.reduce((sum, [, ms]) => sum + ms, 0),
    });
  const index = new Map(named.map(([key], i) => [key, i]));

  const buckets = perBucket.map(({ period, byKey, billableMs }) => {
    const values = series.map(() => 0);
    let ms = 0;
    for (const [key, value] of byKey) {
      values[index.get(key) ?? series.length - 1] += value;
      ms += value;
    }
    return { range: period, ms, billableMs, values };
  });
  return { unit, series, buckets, maxMs: Math.max(0, ...buckets.map((b) => b.ms)) };
}

/** Hour ticks from 0 to just above `maxHours`: clean steps, 3 to 6 of them. */
export function hourTicks(maxHours: number): number[] {
  const top = Math.max(maxHours, 1);
  const step =
    [0.5, 1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => top / s <= 5) ??
    10 ** Math.ceil(Math.log10(top / 5));
  const ticks: number[] = [];
  for (let tick = 0; tick < top + step - 1e-9; tick += step)
    ticks.push(Math.round(tick * 100) / 100);
  return ticks;
}

export const hoursOfMs = (ms: number) => ms / HOUR;

// ——— Accumulation: the hours added up through the period ——————————————————

export interface AccumulationPoint {
  day: string;
  /** Hours tracked from the period's first day through this day. */
  ms: number;
  billableMs: number;
  /** The previous period's total by its day with the same number; null past its end. */
  previousMs: number | null;
}

export interface Accumulation {
  points: AccumulationPoint[];
  /** The last day drawn for the period itself: today, or its last day once it's over; -1 before it. */
  last: number;
  /** The period before, of the same kind (October for November, the 75 days before 75 days). */
  previous: DayRange;
  previousTotalMs: number;
}

/**
 * Running totals per day of `range`, next to the previous period's, day by day (day 18 against day
 * 18), so you can see whether you're ahead or behind.
 */
export function accumulation(
  byDay: Map<string, Entry[]>,
  range: DayRange,
  weekStartsOn: number,
  now: number,
): Accumulation {
  const previous = shiftRange(range, -1, weekStartsOn);
  const days = bucketsIn(range, 'day', weekStartsOn).map((d) => d.from);
  const previousDays = bucketsIn(previous, 'day', weekStartsOn).map((d) => d.from);
  const sum = (day: string) => {
    let ms = 0;
    let billableMs = 0;
    for (const e of byDay.get(day) ?? []) {
      const d = entryDuration(e, now);
      ms += d;
      if (e.billable) billableMs += d;
    }
    return { ms, billableMs };
  };
  let ms = 0;
  let billableMs = 0;
  let previousMs = 0;
  const points = days.map((day, i) => {
    const today = sum(day);
    ms += today.ms;
    billableMs += today.billableMs;
    const before = i < previousDays.length ? (previousMs += sum(previousDays[i]).ms) : null;
    return { day, ms, billableMs, previousMs: before };
  });
  const today = dayKey(now);
  const last = today < range.from ? -1 : today > range.to ? days.length - 1 : days.indexOf(today);
  return {
    points,
    last,
    previous,
    previousTotalMs: previousDays.reduce((total, day) => total + sum(day).ms, 0),
  };
}

/**
 * How the period compares with the previous one: at this point of it while it runs (`pace`), or in
 * total once it's over. Positive when ahead.
 */
export function comparedWithPrevious(acc: Accumulation): { diffMs: number; over: boolean } | null {
  if (acc.last < 0 || acc.previousTotalMs === 0) return null;
  const point = acc.points[acc.last];
  const over = acc.last === acc.points.length - 1;
  const before = over ? acc.previousTotalMs : (point.previousMs ?? acc.previousTotalMs);
  return { diffMs: point.ms - before, over };
}
