import { describe, expect, it } from 'vitest';
import type { Entry, Project } from '../../shared/types.ts';
import { monthRange } from './period.ts';
import {
  groupByDay,
  monthReport,
  periodReports,
  rangeReport,
  reportGrid,
  withoutColumns,
} from './report.ts';

const H = 3_600_000;
const acme: Project = {
  id: 'acme',
  name: 'Acme',
  color: '#5e6ad2',
  rate: 1200,
  currency: 'NOK',
  archived: false,
  createdAt: 0,
};
const globex: Project = { ...acme, id: 'globex', name: 'Globex', rate: 100, currency: 'EUR' };
const inhouse: Project = { ...acme, id: 'inhouse', name: 'Internal', rate: null };
const projects = new Map([acme, globex, inhouse].map((p) => [p.id, p]));

let n = 0;
const entry = (day: string, hours: number, fields: Partial<Entry> = {}): Entry => ({
  id: `e${n++}`,
  description: '',
  note: '',
  projectId: null,
  day,
  start: null,
  end: null,
  duration: hours * H,
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});

const entries = [
  entry('2026-12-01', 7.5, { projectId: 'acme', billable: true, description: 'Design review' }),
  entry('2026-12-02', 2, { projectId: 'acme', billable: true, description: 'design review ' }),
  entry('2026-12-02', 1, { projectId: 'acme', billable: false, description: 'Standup' }),
  entry('2026-12-03', 4, { projectId: 'globex', billable: true, description: 'API' }),
  entry('2026-12-03', 3, { projectId: 'inhouse', billable: true, description: 'Hiring' }),
  entry('2026-12-04', 1, { description: 'Email' }),
  entry('2026-12-05', 0, { projectId: 'acme', description: 'Forgot hours' }),
  entry('2026-11-30', 8, { projectId: 'acme', billable: true }), // previous month
  entry('2027-01-01', 8, { projectId: 'acme', billable: true }), // next month
];

describe('monthReport', () => {
  const report = monthReport(entries, projects, '2026-12', 0);

  it('groups the calendar month by project, most billed first, no project last', () => {
    expect(report.lines.map((l) => [l.name, l.ms / H, l.billableMs / H, l.amount])).toEqual([
      ['Acme', 10.5, 9.5, 11400],
      ['Globex', 4, 4, 400],
      ['Internal', 3, 3, null],
      ['No project', 1, 0, null],
    ]);
    expect(report.ms / H).toBe(18.5);
    expect(report.billableMs / H).toBe(16.5);
  });

  it('totals amounts per currency and flags billable time without a rate', () => {
    expect(report.amounts).toEqual([
      { currency: 'NOK', amount: 11400 },
      { currency: 'EUR', amount: 400 },
    ]);
    expect(report.unrated.map((l) => l.name)).toEqual(['Internal']);
    expect(report.missingDurations).toBe(1);
  });

  it('groups tasks by description (case and spaces ignored)', () => {
    const tasks = report.lines[0].tasks;
    expect(tasks.map((t) => [t.description, t.ms / H, t.amount])).toEqual([
      ['Design review', 9.5, 11400],
      ['Standup', 1, 0],
      ['Forgot hours', 0, 0],
    ]);
  });

  it('counts a running timer up to now', () => {
    const start = new Date(2026, 11, 7, 9).getTime();
    const running = entry('2026-12-07', 0, { projectId: 'acme', billable: true, start });
    const r = monthReport([running], projects, '2026-12', start + 1.5 * H);
    expect(r.running).toBe(1);
    expect(r.amounts).toEqual([{ currency: 'NOK', amount: 1800 }]);
  });

  it('exports a flat sheet with decimal hours', () => {
    const grid = reportGrid(groupByDay(entries), projects, monthRange(2026, 11), 0);
    expect(grid[0]).toEqual([
      'Month',
      'Project',
      'Task',
      'Hours',
      'Billable hours',
      'Rate',
      'Currency',
      'Amount',
    ]);
    expect(grid[1]).toEqual([
      '2026-12',
      'Acme',
      'Design review',
      '9.5',
      '9.5',
      '1200',
      'NOK',
      '11400',
    ]);
    expect(grid.at(-1)).toEqual(['2026-12', '', 'Email', '1', '0', '', '', '']);
  });
});

describe('periods', () => {
  it('reports any span of days, and splits the export into months', () => {
    const span = rangeReport(entries, projects, { from: '2026-11-27', to: '2026-12-02' }, 0);
    expect(span.ms / H).toBe(8 + 7.5 + 2 + 1); // 30 Nov, 1 Dec, 2 Dec
    const grid = reportGrid(
      groupByDay(entries),
      projects,
      { from: '2026-11-01', to: '2026-12-31' },
      0,
    );
    expect(grid.slice(1).map((r) => r[0])).toEqual([
      '2026-11',
      '2026-12',
      '2026-12',
      '2026-12',
      '2026-12',
      '2026-12',
      '2026-12',
    ]);
  });

  it('reports each period, each with only its own time', () => {
    const months = Array.from({ length: 12 }, (_, i) => monthRange(2026, i));
    const year = periodReports(groupByDay(entries), projects, months, 0);
    expect(year).toHaveLength(12);
    expect(year[10].ms / H).toBe(8);
    expect(year[11].ms / H).toBe(18.5);
    expect(year[0].lines).toEqual([]);
  });
});

describe('withoutColumns', () => {
  const grid = [
    ['Month', 'Project', 'Task', 'Hours', 'Billable hours', 'Rate', 'Currency', 'Amount'],
    ['2026-12', 'Acme', 'Review', '2', '2', '1000', 'NOK', '2000'],
  ];

  it('leaves the sheet as it is when nothing is hidden', () => {
    expect(withoutColumns(grid, [])).toBe(grid);
  });

  it('drops the sheet columns of hidden Report columns', () => {
    expect(withoutColumns(grid, ['hours', 'rate'])).toEqual([
      ['Month', 'Project', 'Task', 'Billable hours', 'Currency', 'Amount'],
      ['2026-12', 'Acme', 'Review', '2', 'NOK', '2000'],
    ]);
  });

  it('drops Currency only when neither Rate nor Amount shows', () => {
    expect(withoutColumns(grid, ['billable', 'rate', 'amount'])).toEqual([
      ['Month', 'Project', 'Task', 'Hours'],
      ['2026-12', 'Acme', 'Review', '2'],
    ]);
  });
});
