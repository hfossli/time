/**
 * Reports for a period of whole days (a week, a month, a span of months…): time grouped by project and
 * task (description), billable time × the project's hourly rate gives the amount. Clients are billed
 * per calendar month, so the export splits a period into its months.
 */

import type { Entry, Project } from '../../shared/types.ts';
import { entryDuration, isMissingDuration, isRunning } from './entry.ts';
import { amountFor, hoursOf, sheetNumber } from './money.ts';
import { type DayRange, monthRange, periodsIn } from './period.ts';
import { addDays, dayKey, fromDayKey } from './time.ts';
import type { Grid } from './tsv.ts';

/** `YYYY-MM` of a `YYYY-MM-DD` day. */
export const monthOf = (day: string) => day.slice(0, 7);

export interface Money {
  currency: string;
  amount: number;
}

export interface ReportTask {
  /** Trimmed description; '' for entries without one. */
  description: string;
  ms: number;
  billableMs: number;
  amount: number | null;
  entries: number;
}

export interface ReportLine {
  /** null for time without a project. */
  projectId: string | null;
  name: string;
  color: string | null;
  rate: number | null;
  currency: string | null;
  ms: number;
  billableMs: number;
  /** Billable hours × rate; null without a rate. */
  amount: number | null;
  entries: number;
  tasks: ReportTask[];
}

export interface Report {
  range: DayRange;
  lines: ReportLine[];
  ms: number;
  billableMs: number;
  /** Billable amounts, one per currency, largest first. */
  amounts: Money[];
  /** Lines with billable time but no rate, so it isn't in `amounts`. */
  unrated: ReportLine[];
  missingDurations: number;
  running: number;
}

export const NO_PROJECT = 'No project';

/** Entries by their day, so a period's entries can be picked out without scanning them all. */
export function groupByDay(entries: Iterable<Entry>): Map<string, Entry[]> {
  const byDay = new Map<string, Entry[]>();
  for (const e of entries) {
    const list = byDay.get(e.day);
    if (list) list.push(e);
    else byDay.set(e.day, [e]);
  }
  return byDay;
}

export function entriesIn(byDay: Map<string, Entry[]>, range: DayRange): Entry[] {
  const out: Entry[] = [];
  for (let d = fromDayKey(range.from); dayKey(d) <= range.to; d = addDays(d, 1))
    out.push(...(byDay.get(dayKey(d)) ?? []));
  return out;
}

/** The report for the days of `range`; entries on other days are ignored. */
export function rangeReport(
  entries: Iterable<Entry>,
  projects: Map<string, Project>,
  range: DayRange,
  now: number,
): Report {
  const lines = new Map<string, ReportLine & { byTask: Map<string, ReportTask> }>();
  let missingDurations = 0;
  let running = 0;

  for (const e of entries) {
    if (e.day < range.from || e.day > range.to) continue;
    if (isMissingDuration(e)) missingDurations++;
    if (isRunning(e)) running++;
    const project = e.projectId ? projects.get(e.projectId) : undefined;
    const key = project?.id ?? '';
    let line = lines.get(key);
    if (!line) {
      line = {
        projectId: project?.id ?? null,
        name: project?.name ?? NO_PROJECT,
        color: project?.color ?? null,
        rate: project?.rate ?? null,
        currency: project ? project.currency : null,
        ms: 0,
        billableMs: 0,
        amount: null,
        entries: 0,
        tasks: [],
        byTask: new Map(),
      };
      lines.set(key, line);
    }
    const ms = entryDuration(e, now);
    const billable = e.billable ? ms : 0;
    line.ms += ms;
    line.billableMs += billable;
    line.entries++;
    const description = e.description.trim();
    const taskKey = description.toLowerCase();
    let task = line.byTask.get(taskKey);
    if (!task) {
      task = { description, ms: 0, billableMs: 0, amount: null, entries: 0 };
      line.byTask.set(taskKey, task);
    }
    task.ms += ms;
    task.billableMs += billable;
    task.entries++;
  }

  const result: ReportLine[] = [...lines.values()].map(({ byTask, ...line }) => {
    const priced = (billableMs: number) =>
      line.rate === null ? null : amountFor(billableMs, line.rate);
    return {
      ...line,
      amount: priced(line.billableMs),
      tasks: [...byTask.values()]
        .map((t) => ({ ...t, amount: priced(t.billableMs) }))
        .sort((a, b) => b.ms - a.ms || a.description.localeCompare(b.description)),
    };
  });
  // Most billed first, then most hours; time without a project last.
  result.sort(
    (a, b) =>
      Number(a.projectId === null) - Number(b.projectId === null) ||
      (b.amount ?? -1) - (a.amount ?? -1) ||
      b.ms - a.ms ||
      a.name.localeCompare(b.name),
  );

  const amounts = new Map<string, number>();
  for (const line of result)
    if (line.amount !== null && line.currency)
      amounts.set(line.currency, (amounts.get(line.currency) ?? 0) + line.amount);

  return {
    range,
    lines: result,
    ms: result.reduce((sum, l) => sum + l.ms, 0),
    billableMs: result.reduce((sum, l) => sum + l.billableMs, 0),
    amounts: [...amounts]
      .map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
      .sort((a, b) => b.amount - a.amount),
    unrated: result.filter((l) => l.rate === null && l.billableMs > 0),
    missingDurations,
    running,
  };
}

/** The report for one month (`YYYY-MM`). */
export function monthReport(
  entries: Iterable<Entry>,
  projects: Map<string, Project>,
  month: string,
  now: number,
): Report {
  const [y, m] = month.split('-').map(Number);
  return rangeReport(entries, projects, monthRange(y, m - 1), now);
}

/** A report per period (e.g. each month or week of a year), from entries grouped by day. */
export function periodReports(
  byDay: Map<string, Entry[]>,
  projects: Map<string, Project>,
  periods: DayRange[],
  now: number,
): Report[] {
  return periods.map((p) => rangeReport(entriesIn(byDay, p), projects, p, now));
}

/** The Report tables' columns that can be hidden (the first, naming the row, always shows). */
export type ReportColumnKey = 'hours' | 'billable' | 'rate' | 'amount';

export const REPORT_TABLE_COLUMNS: { key: ReportColumnKey; title: string }[] = [
  { key: 'hours', title: 'Hours' },
  { key: 'billable', title: 'Billable' },
  { key: 'rate', title: 'Rate' },
  { key: 'amount', title: 'Amount' },
];

export const REPORT_COLUMNS = [
  'Month',
  'Project',
  'Task',
  'Hours',
  'Billable hours',
  'Rate',
  'Currency',
  'Amount',
];

/**
 * A period as a flat sheet for Excel / Google Sheets: one row per month, project and task, decimal
 * hours — so it sums and pivots cleanly, and each month can be invoiced on its own.
 */
export function reportGrid(
  byDay: Map<string, Entry[]>,
  projects: Map<string, Project>,
  range: DayRange,
  now: number,
): Grid {
  const rows: Grid = [REPORT_COLUMNS];
  for (const report of periodReports(byDay, projects, periodsIn(range, 'month', 1), now))
    for (const line of report.lines)
      for (const task of line.tasks)
        rows.push([
          monthOf(report.range.from),
          line.projectId ? line.name : '',
          task.description,
          sheetNumber(hoursOf(task.ms)),
          sheetNumber(hoursOf(task.billableMs)),
          line.rate === null ? '' : sheetNumber(line.rate),
          line.rate === null ? '' : (line.currency ?? ''),
          task.amount === null ? '' : sheetNumber(task.amount),
        ]);
  return rows;
}

/** Sheet columns that go with each Report table column; Currency goes with either Rate or Amount. */
const SHEET_COLUMNS: Record<ReportColumnKey, string[]> = {
  hours: ['Hours'],
  billable: ['Billable hours'],
  rate: ['Rate'],
  amount: ['Amount'],
};

/** A report sheet (`reportGrid`) without the columns hidden in the Report tables. */
export function withoutColumns(grid: Grid, hidden: readonly ReportColumnKey[]): Grid {
  if (hidden.length === 0 || grid.length === 0) return grid;
  const drop = new Set(hidden.flatMap((k) => SHEET_COLUMNS[k]));
  if (hidden.includes('rate') && hidden.includes('amount')) drop.add('Currency');
  const keep = grid[0].flatMap((title, i) => (drop.has(title) ? [] : [i]));
  return grid.map((row) => keep.map((i) => row[i]));
}
