import { describe, expect, it } from 'vitest';
import type { Entry, Project } from '../../shared/types.ts';
import {
  accumulation,
  bucketsIn,
  chartUnits,
  comparedWithPrevious,
  defaultUnit,
  hoursChart,
  hourTicks,
  OTHER,
} from './chart.ts';
import { monthRange, quarterRange, yearRange } from './period.ts';
import { groupByDay } from './report.ts';
import { HOUR } from './time.ts';

const MON = 1;

const project = (id: string, color = '#5e6ad2'): Project => ({
  id,
  name: id.toUpperCase(),
  color,
  rate: null,
  currency: 'NOK',
  archived: false,
  createdAt: 0,
});

let n = 0;
const entry = (day: string, hours: number, projectId: string | null, billable = false): Entry => ({
  id: `e${++n}`,
  description: '',
  note: '',
  projectId,
  day,
  start: null,
  end: null,
  duration: hours * HOUR,
  billable,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
});

describe('columns', () => {
  it('splits a period into days, weeks or months', () => {
    expect(bucketsIn({ from: '2026-12-01', to: '2026-12-03' }, 'day', MON)).toEqual([
      { from: '2026-12-01', to: '2026-12-01' },
      { from: '2026-12-02', to: '2026-12-02' },
      { from: '2026-12-03', to: '2026-12-03' },
    ]);
    expect(bucketsIn(monthRange(2026, 11), 'week', MON)).toHaveLength(5);
  });

  it('offers units that give a readable number of columns, and picks one by the period’s length', () => {
    expect(chartUnits(monthRange(2026, 11), MON)).toEqual(['day', 'week']);
    expect(chartUnits(yearRange(2026), MON)).toEqual(['week', 'month']);
    expect(defaultUnit(monthRange(2026, 11), MON)).toBe('day');
    expect(defaultUnit(quarterRange(2026, 3), MON)).toBe('week');
    expect(defaultUnit(yearRange(2026), MON)).toBe('month');
    expect(defaultUnit({ from: '2026-11-30', to: '2026-12-06' }, MON)).toBe('day');
  });
});

describe('hours chart', () => {
  const projects = new Map(['a', 'b', 'c'].map((id) => [id, project(id)]));
  const week = { from: '2026-11-30', to: '2026-12-06' };

  it('stacks each day’s hours by project, biggest project first', () => {
    const byDay = groupByDay([
      entry('2026-11-30', 2, 'a', true),
      entry('2026-11-30', 5, 'b'),
      entry('2026-12-01', 1, null),
      entry('2026-12-01', 3, 'b', true),
      entry('2026-12-09', 8, 'a'), // outside the week
    ]);
    const chart = hoursChart(byDay, projects, week, 'day', MON, 0);
    expect(chart.series.map((s) => [s.key, s.name, s.ms / HOUR])).toEqual([
      ['b', 'B', 8],
      ['a', 'A', 2],
      ['', 'No project', 1],
    ]);
    expect(chart.buckets).toHaveLength(7);
    expect(chart.buckets[0]).toMatchObject({ ms: 7 * HOUR, billableMs: 2 * HOUR });
    expect(chart.buckets[0].values.map((v) => v / HOUR)).toEqual([5, 2, 0]);
    expect(chart.buckets[1].values.map((v) => v / HOUR)).toEqual([3, 0, 1]);
    expect(chart.buckets[2].ms).toBe(0);
    expect(chart.maxMs).toBe(7 * HOUR);
    expect(chart.series[2].color).toBeNull();
  });

  it('folds the smallest projects into “other projects” — but never just one', () => {
    const byDay = groupByDay([
      entry('2026-11-30', 4, 'a'),
      entry('2026-11-30', 3, 'b'),
      entry('2026-11-30', 2, 'c'),
      entry('2026-11-30', 1, null),
    ]);
    const folded = hoursChart(byDay, projects, week, 'day', MON, 0, 2);
    expect(folded.series.map((s) => s.key)).toEqual(['a', 'b', OTHER]);
    expect(folded.series[2]).toMatchObject({ name: '2 other projects', ms: 3 * HOUR, color: null });
    expect(folded.buckets[0].values.map((v) => v / HOUR)).toEqual([4, 3, 3]);
    expect(hoursChart(byDay, projects, week, 'day', MON, 0, 3).series).toHaveLength(4);
  });

  it('counts a running timer up to now', () => {
    const running: Entry = {
      ...entry('2026-12-02', 0, 'a'),
      start: Date.parse('2026-12-02T12:00:00+01:00'),
      end: null,
    };
    const now = Date.parse('2026-12-02T13:30:00+01:00');
    const chart = hoursChart(groupByDay([running]), projects, week, 'day', MON, now);
    expect(chart.buckets[2].ms).toBe(1.5 * HOUR);
  });
});

describe('hour ticks', () => {
  it('uses clean steps from zero to just above the tallest column', () => {
    expect(hourTicks(7.5)).toEqual([0, 2, 4, 6, 8]);
    expect(hourTicks(9)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(hourTicks(2)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(hourTicks(0)).toEqual([0, 0.5, 1]);
    expect(hourTicks(160)).toEqual([0, 50, 100, 150, 200]);
  });
});

describe('accumulation', () => {
  const byDay = groupByDay([
    entry('2026-10-01', 4, 'a'),
    entry('2026-10-02', 3, 'a'),
    entry('2026-10-31', 5, 'a'), // October's day 31: past November's end
    entry('2026-11-01', 2, 'a', true),
    entry('2026-11-03', 6, 'b'),
  ]);
  const november = { from: '2026-11-01', to: '2026-11-30' };
  const midNovember = Date.parse('2026-11-03T12:00:00+01:00');

  it('adds the hours up day by day, next to the previous period’s', () => {
    const acc = accumulation(byDay, november, MON, midNovember);
    expect(acc.previous).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(acc.points).toHaveLength(30);
    expect(acc.points.slice(0, 3).map((p) => [p.day, p.ms / HOUR, p.billableMs / HOUR])).toEqual([
      ['2026-11-01', 2, 2],
      ['2026-11-02', 2, 2],
      ['2026-11-03', 8, 2],
    ]);
    expect(acc.points.slice(0, 3).map((p) => p.previousMs! / HOUR)).toEqual([4, 7, 7]);
    expect(acc.last).toBe(2); // today
    expect(acc.previousTotalMs).toBe(12 * HOUR);
  });

  it('says how far ahead or behind it is — at this point, or in total once it’s over', () => {
    expect(comparedWithPrevious(accumulation(byDay, november, MON, midNovember))).toEqual({
      diffMs: 1 * HOUR, // 8 h by day 3 against 7 h
      over: false,
    });
    const later = Date.parse('2026-12-02T12:00:00+01:00');
    expect(comparedWithPrevious(accumulation(byDay, november, MON, later))).toEqual({
      diffMs: -4 * HOUR, // 8 h against October's 12 h
      over: true,
    });
    const future = accumulation(byDay, { from: '2027-01-01', to: '2027-01-31' }, MON, later);
    expect(future.last).toBe(-1);
    expect(comparedWithPrevious(future)).toBeNull();
  });
});
