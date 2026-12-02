/**
 * The Reports view's hours chart: hours per day, week or month of a period, stacked by project (the
 * biggest at the bottom; small ones folded into "Other projects"), and a clean hour axis.
 */

import type { Entry, Project } from '../../shared/types.ts';
import { entryDuration } from './entry.ts';
import { type DayRange, periodsIn, rangeDays } from './period.ts';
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
      name: key ? (project?.name ?? 'Deleted project') : 'No project',
      color: project?.color ?? null,
      ms,
    };
  });
  if (folded.length)
    series.push({
      key: OTHER,
      name: `${folded.length} other projects`,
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
  for (let t = 0; t < top + step - 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
  return ticks;
}

export const hoursOfMs = (ms: number) => ms / HOUR;
