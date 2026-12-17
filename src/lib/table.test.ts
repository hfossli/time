import { describe, expect, it } from 'vitest';
import type { Entry, Project } from '../../shared/types.ts';
import {
  COLUMNS,
  compactNewRows,
  compareRows,
  detectHeader,
  formatCell,
  pasteToWrites,
  planWrites,
  rangeToGrid,
  visibleColumns,
  type TableContext,
} from './table.ts';
import { parseDuration } from './parse.ts';
import { HOUR, MINUTE } from './time.ts';
import { parseTsv, toTsv } from './tsv.ts';

const at = (d: string, hm: string) => new Date(`${d}T${hm}:00`).getTime();

const acme: Project = {
  id: 'p-acme',
  name: 'Acme',
  color: '#5e6ad2',
  rate: null,
  currency: 'NOK',
  archived: false,
  createdAt: 0,
};

/** A timed entry (`to` null = running). */
function timed(
  id: string,
  day: string,
  from: string,
  to: string | null,
  fields: Partial<Entry> = {},
): Entry {
  const start = at(day, from);
  const end = to === null ? null : at(day, to);
  return {
    id,
    description: '',
    note: '',
    projectId: null,
    day,
    start,
    end,
    duration: end === null ? 0 : end - start,
    billable: false,
    locked: false,
    createdAt: 0,
    updatedAt: 0,
    ...fields,
  };
}

/** An entry with hours but no time of day. */
function untimed(id: string, day: string, hours: number, fields: Partial<Entry> = {}): Entry {
  return {
    ...timed(id, day, '00:00', '00:00'),
    start: null,
    end: null,
    duration: hours * HOUR,
    ...fields,
  };
}

function context(overrides: Partial<TableContext> = {}): TableContext {
  let n = 0;
  return {
    projects: [acme],
    dateOrder: 'DMY',
    now: at('2026-12-01', '15:00'),
    defaultDay: new Date(2026, 11, 1),
    defaultProjectId: null,
    newId: () => `new-${++n}`,
    ...overrides,
  };
}

const projectsById = new Map([[acme.id, acme]]);
const fullTarget = (row: number, col = 0) => ({ row, col, rowCount: 1, colCount: 1 });
const clear = { blanks: 'clear' as const };

describe('formatting cells', () => {
  it('formats every column in a spreadsheet-friendly way', () => {
    const e = timed('a', '2026-12-01', '09:00', '10:30', {
      projectId: acme.id,
      description: 'Review',
      billable: true,
    });
    expect(COLUMNS.map((c) => formatCell(e, c.key, projectsById, 0))).toEqual([
      '2026-12-01',
      '09:00',
      '10:30',
      '1:30',
      'Acme',
      'Review',
      'Yes',
      'No',
    ]);
  });

  it('leaves start and end empty for an entry without a time of day', () => {
    const e = untimed('a', '2026-12-03', 7.5);
    expect(COLUMNS.slice(0, 4).map((c) => formatCell(e, c.key, projectsById, 0))).toEqual([
      '2026-12-03',
      '',
      '',
      '7:30',
    ]);
    expect(formatCell(untimed('b', '2026-12-03', 0), 'duration', projectsById, 0)).toBe('');
  });

  it('shows a running entry with empty end and elapsed duration', () => {
    const e = timed('a', '2026-12-01', '13:00', null);
    expect(formatCell(e, 'end', projectsById, at('2026-12-01', '15:15'))).toBe('');
    expect(formatCell(e, 'duration', projectsById, at('2026-12-01', '15:15'))).toBe('2:15');
  });

  it('copies a range, optionally with the header row, durations as decimal hours', () => {
    const rows = [
      timed('a', '2026-12-01', '09:00', '10:00', { description: 'One' }),
      timed('b', '2026-12-01', '10:00', '11:00', { description: 'Two' }),
      timed('c', '2026-12-01', '11:00', '12:20'),
      untimed('d', '2026-12-02', 7.5),
    ];
    expect(rangeToGrid(rows, { r0: 0, r1: 1, c0: 5, c1: 5 }, projectsById, 0)).toEqual([
      ['One'],
      ['Two'],
    ]);
    expect(rangeToGrid(rows, { r0: 1, r1: 1, c0: 0, c1: 3 }, projectsById, 0, true)).toEqual([
      ['Date', 'Start', 'End', 'Duration'],
      ['2026-12-01', '10:00', '11:00', '1'],
    ]);
    expect(rangeToGrid(rows, { r0: 2, r1: 3, c0: 3, c1: 3 }, projectsById, 0)).toEqual([
      ['1.33'],
      ['7.5'],
    ]);
    // …which reads back to the minute.
    expect(parseDuration('1.33')).toBe(80 * MINUTE);
  });
});

describe('detectHeader', () => {
  it('maps known header names in any order and language', () => {
    expect(detectHeader(['Beskrivelse', 'Dato', 'Timer', 'Week'], 2)).toEqual([
      'description',
      'date',
      'duration',
      null,
    ]);
    expect(detectHeader(['Start time', 'End time', 'Notes'], 2)).toEqual([
      'start',
      'end',
      'description',
    ]);
    expect(detectHeader(['Duration (h)', 'Client'], 3)).toEqual(['duration', 'project']);
    expect(
      detectHeader(['Datum', 'Från', 'Till', 'Timmar', 'Kund', 'Beskrivning', 'Debiterbar'], 2),
    ).toEqual(['date', 'start', 'end', 'duration', 'project', 'description', 'billable']);
  });

  it('does not treat data as a header', () => {
    expect(detectHeader(['2026-12-01', '09:00', '10:00'], 2)).toBeNull();
    expect(detectHeader(['Planning'], 2)).toBeNull();
  });
});

describe('editing a timed entry', () => {
  const rows = [timed('a', '2026-12-01', '09:00', '10:00')];
  const edit = (key: string, value: string, base = rows) =>
    planWrites([{ row: 0, cells: { [key]: value } }], base, context(), clear);

  it('moves the entry when the date changes, keeping times', () => {
    const [e] = edit('date', '03.12.2026').entries;
    expect([e.day, e.start, e.end]).toEqual([
      '2026-12-03',
      at('2026-12-03', '09:00'),
      at('2026-12-03', '10:00'),
    ]);
  });

  it('keeps the end when the start changes, and the duration follows', () => {
    const [e] = edit('start', '0830').entries;
    expect([e.start, e.end, e.duration]).toEqual([
      at('2026-12-01', '08:30'),
      at('2026-12-01', '10:00'),
      90 * MINUTE,
    ]);
  });

  it('keeps the duration when the start moves past the end', () => {
    expect(edit('start', '11').entries[0].end).toBe(at('2026-12-01', '12:00'));
  });

  it('wraps an end time before the start to the next day', () => {
    const late = [timed('a', '2026-12-01', '22:00', '23:00')];
    expect(edit('end', '01:30', late).entries[0].end).toBe(at('2026-12-02', '01:30'));
  });

  it('sets the end from a duration', () => {
    const [e] = edit('duration', '2,5').entries;
    expect([e.end, e.duration]).toEqual([at('2026-12-01', '11:30'), 2.5 * HOUR]);
  });

  it('clearing start or end removes the time of day but keeps the hours', () => {
    for (const key of ['start', 'end']) {
      const [e] = edit(key, '').entries;
      expect([e.start, e.end, e.duration, e.day]).toEqual([null, null, HOUR, '2026-12-01']);
    }
  });

  it('does not let a running timer start in the future', () => {
    const running = [timed('r', '2026-12-01', '14:00', null)];
    expect(edit('start', '16:00', running).errors).toHaveLength(1);
    expect(edit('start', '13:00', running).entries[0].end).toBeNull();
  });
});

describe('editing an entry without a time of day', () => {
  const rows = [untimed('a', '2026-12-01', 2)];
  const edit = (key: string, value: string) =>
    planWrites([{ row: 0, cells: { [key]: value } }], rows, context(), clear);

  it('changes the hours, or the day, without inventing times', () => {
    expect(edit('duration', '7.5').entries[0]).toMatchObject({
      start: null,
      duration: 7.5 * HOUR,
    });
    expect(edit('date', '4.12.2026').entries[0]).toMatchObject({
      day: '2026-12-04',
      start: null,
    });
  });

  it('gets a time range from a start (or an end) and its duration', () => {
    expect(edit('start', '9').entries[0]).toMatchObject({
      start: at('2026-12-01', '09:00'),
      end: at('2026-12-01', '11:00'),
    });
    expect(edit('end', '17').entries[0]).toMatchObject({
      start: at('2026-12-01', '15:00'),
      end: at('2026-12-01', '17:00'),
    });
  });

  it('clearing the duration leaves it missing (required, shown as such)', () => {
    expect(edit('duration', '').entries[0]).toMatchObject({ duration: 0, start: null });
  });
});

describe('writing cells', () => {
  const rows = [timed('a', '2026-12-01', '09:00', '10:00')];

  it('creates unknown projects once and reuses existing ones case-insensitively', () => {
    const two = [
      timed('a', '2026-12-01', '09:00', '10:00'),
      timed('b', '2026-12-01', '10:00', '11:00'),
    ];
    const plan = planWrites(
      [
        { row: 0, cells: { project: 'acme' } },
        { row: 1, cells: { project: 'Globex' } },
        { row: 2, cells: { project: 'globex', description: 'x' } },
      ],
      two,
      context(),
    );
    expect(plan.entries.map((e) => e.projectId)).toEqual(['p-acme', 'new-1', 'new-1']);
    expect(plan.projects).toHaveLength(1);
    expect(plan.projects[0].name).toBe('Globex');
  });

  it('reports unparseable values and keeps the rest of the row', () => {
    const plan = planWrites(
      [{ row: 0, cells: { start: 'soon', description: 'Still saved' } }],
      rows,
      context(),
    );
    expect(plan.errors).toEqual(["Row 1, Start: couldn't read “soon” as a time"]);
    expect(plan.entries[0].description).toBe('Still saved');
    expect(plan.entries[0].start).toBe(rows[0].start);
  });

  it('pasted blanks leave date, times and duration alone; explicit clearing does not', () => {
    const blanks = { date: '', start: '', end: '', duration: '', description: '' };
    expect(planWrites([{ row: 0, cells: blanks }], rows, context()).entries).toEqual([]);
    const [cleared] = planWrites([{ row: 0, cells: blanks }], rows, context(), clear).entries;
    expect(cleared).toMatchObject({ day: '2026-12-01', start: null, end: null, duration: 0 });
  });

  it('skips unchanged rows', () => {
    const plan = planWrites([{ row: 0, cells: { start: '09:00' } }], rows, context());
    expect(plan.entries).toEqual([]);
  });
});

describe('pasting', () => {
  const existing = [
    timed('a', '2026-12-01', '09:00', '10:00', { description: 'One' }),
    timed('b', '2026-12-01', '10:00', '11:00', { description: 'Two' }),
  ];

  it('overwrites by position from the active cell and appends overflow rows', () => {
    const writes = pasteToWrites(parseTsv('Alpha\nBeta\nGamma'), fullTarget(0, 5), existing.length);
    const plan = planWrites(writes, existing, context());
    expect([plan.updated, plan.created]).toEqual([2, 1]);
    expect(plan.entries.map((e) => e.description)).toEqual(['Alpha', 'Beta', 'Gamma']);
    // The new row is on the row above's day, with no time of day and its duration still missing.
    expect(plan.entries[2]).toMatchObject({
      day: '2026-12-01',
      start: null,
      end: null,
      duration: 0,
    });
  });

  it('pasting only dates creates rows with no times and a missing duration', () => {
    const writes = pasteToWrites(parseTsv('01.12.2026\n02.12.2026\n03.12.2026'), fullTarget(0), 0);
    const plan = planWrites(writes, [], context());
    expect(plan.entries.map((e) => [e.day, e.start, e.end, e.duration])).toEqual([
      ['2026-12-01', null, null, 0],
      ['2026-12-02', null, null, 0],
      ['2026-12-03', null, null, 0],
    ]);
  });

  it('imports a sheet with headers in any column order', () => {
    const tsv = [
      'Project\tDescription\tDate\tFrom\tTo\tWeek',
      'Acme\tKickoff\t02.12.2026\t09:00\t10:15\t49',
      'Globex\tWorkshop\t02.12.2026\t10:30\t12:00\t49',
    ].join('\n');
    const plan = planWrites(
      pasteToWrites(parseTsv(tsv), fullTarget(existing.length), existing.length),
      existing,
      context(),
    );
    expect(plan.errors).toEqual([]);
    expect(plan.created).toBe(2);
    expect(plan.projects.map((p) => p.name)).toEqual(['Globex']);
    const [kickoff, workshop] = plan.entries;
    expect(kickoff).toMatchObject({
      description: 'Kickoff',
      projectId: 'p-acme',
      start: at('2026-12-02', '09:00'),
      end: at('2026-12-02', '10:15'),
      duration: 75 * MINUTE,
    });
    expect(workshop).toMatchObject({
      start: at('2026-12-02', '10:30'),
      end: at('2026-12-02', '12:00'),
    });
  });

  it('a sheet of dates and hours becomes entries without times', () => {
    const tsv =
      'Dato\tTimer\tBeskrivelse\n03.12.2026\t1,5\tPlanlegging\n04.12.2026\t7,5\tUtvikling';
    const plan = planWrites(pasteToWrites(parseTsv(tsv), fullTarget(0), 0), [], context());
    expect(plan.entries.map((e) => [e.day, e.start, e.duration / HOUR, e.description])).toEqual([
      ['2026-12-03', null, 1.5, 'Planlegging'],
      ['2026-12-04', null, 7.5, 'Utvikling'],
    ]);
  });

  it('start + duration gives the end; start + end decide the duration', () => {
    const tsv = 'Date\tStart\tEnd\tDuration\n01.12.2026\t9\t\t2\n02.12.2026\t9\t12\t8';
    const plan = planWrites(pasteToWrites(parseTsv(tsv), fullTarget(0), 0), [], context());
    expect(plan.entries.map((e) => [e.end, e.duration / HOUR])).toEqual([
      [at('2026-12-01', '11:00'), 2],
      [at('2026-12-02', '12:00'), 3],
    ]);
  });

  it('fills a selection with a single pasted value', () => {
    const writes = pasteToWrites(
      [['Acme']],
      { row: 0, col: 4, rowCount: 2, colCount: 1 },
      existing.length,
    );
    expect(writes).toEqual([
      { row: 0, cells: { project: 'Acme' } },
      { row: 1, cells: { project: 'Acme' } },
    ]);
  });

  it('skips blank rows when appending', () => {
    const plan = planWrites(
      pasteToWrites(parseTsv('\t\nWork'), fullTarget(0, 4), 0),
      [],
      context(),
    );
    expect(plan.created).toBe(1);
  });

  it('round-trips: copy → paste over the same rows changes nothing', () => {
    const overnight = timed('b', '2026-12-01', '22:30', '23:00', {
      description: 'Line 1\nLine 2',
    });
    const rows = [
      timed('a', '2026-12-01', '09:00', '10:00', {
        description: 'One',
        projectId: acme.id,
        billable: true,
      }),
      { ...overnight, end: at('2026-12-02', '00:15'), duration: 105 * MINUTE },
      untimed('c', '2026-12-02', 7.5, { description: 'No times' }),
      untimed('d', '2026-12-03', 0),
    ];
    const grid = rangeToGrid(
      rows,
      { r0: 0, r1: 3, c0: 0, c1: COLUMNS.length - 1 },
      projectsById,
      0,
      true,
    );
    const plan = planWrites(
      pasteToWrites(parseTsv(toTsv(grid)), fullTarget(0), rows.length),
      rows,
      context(),
    );
    expect(plan.errors).toEqual([]);
    expect(plan.entries).toEqual([]);
  });
});

describe('locked entries', () => {
  const rows = [
    timed('a', '2026-12-01', '09:00', '10:00', { locked: true, description: 'Invoiced' }),
    timed('b', '2026-12-01', '10:00', '11:00'),
  ];

  it('are left alone by edits, pastes and clearing — and reported', () => {
    const plan = planWrites(
      [
        { row: 0, cells: { description: 'Changed', start: '', duration: '3' } },
        { row: 1, cells: { description: 'Changed' } },
      ],
      rows,
      context(),
      clear,
    );
    expect(plan.entries.map((e) => [e.id, e.description])).toEqual([['b', 'Changed']]);
    expect(plan.lockedSkipped).toBe(1);
  });

  it('can be unlocked (and changed in the same write); blanks never unlock', () => {
    const plan = planWrites(
      [{ row: 0, cells: { locked: 'No', description: 'Fixed' } }],
      rows,
      context(),
    );
    expect(plan.entries[0]).toMatchObject({ locked: false, description: 'Fixed' });
    expect(plan.unlocked).toBe(1);
    expect(planWrites([{ row: 0, cells: { locked: '' } }], rows, context(), clear).entries).toEqual(
      [],
    );
  });

  it('a running timer can’t be locked', () => {
    const running = [timed('r', '2026-12-01', '14:00', null)];
    expect(planWrites([{ row: 0, cells: { locked: 'yes' } }], running, context()).entries).toEqual(
      [],
    );
  });

  it('copy as Yes/No in the Locked column', () => {
    expect(formatCell(rows[0], 'locked', projectsById, 0)).toBe('Yes');
    expect(formatCell(rows[1], 'locked', projectsById, 0)).toBe('No');
  });
});

describe('compareRows', () => {
  const globex: Project = { ...acme, id: 'p-globex', name: 'Globex' };
  const projects = new Map([
    [acme.id, acme],
    [globex.id, globex],
  ]);
  const rows = [
    timed('late', '2026-12-02', '13:00', '15:00', { description: 'beta', projectId: globex.id }),
    timed('early', '2026-12-01', '09:00', '09:30', { description: 'Alpha', projectId: acme.id }),
    untimed('hours', '2026-12-01', 7, { description: '', billable: true }),
    untimed('missing', '2026-12-03', 0, { description: 'gamma' }),
  ];
  const order = (key: Parameters<typeof compareRows>[0]['key'], dir: 'asc' | 'desc' = 'asc') =>
    [...rows].sort(compareRows({ key, dir }, projects, 0)).map((e) => e.id);

  it('sorts by date chronologically (no time first within a day)', () => {
    expect(order('date')).toEqual(['hours', 'early', 'late', 'missing']);
    expect(order('date', 'desc')).toEqual(['missing', 'late', 'early', 'hours']);
  });

  it('sorts by duration and text; empty values go last both ways', () => {
    expect(order('duration')).toEqual(['early', 'late', 'hours', 'missing']);
    expect(order('duration', 'desc')).toEqual(['hours', 'late', 'early', 'missing']);
    expect(order('description')).toEqual(['early', 'late', 'missing', 'hours']);
    expect(order('project', 'desc')).toEqual(['late', 'early', 'hours', 'missing']);
    expect(order('start')).toEqual(['early', 'late', 'hours', 'missing']);
  });

  it('sorts flags (ties stay chronological)', () => {
    expect(order('billable', 'desc')).toEqual(['hours', 'early', 'late', 'missing']);
  });
});

describe('compactNewRows', () => {
  it('moves writes below the data up to the next rows, in order, dropping blank ones', () => {
    const writes = [
      { row: 1, cells: { description: 'existing' } },
      { row: 12, cells: { description: 'b' } },
      { row: 9, cells: { description: 'a' } },
      { row: 10, cells: { description: ' ' } },
      { row: 12, cells: { project: 'Acme' } },
    ];
    expect(compactNewRows(writes, 3)).toEqual([
      { row: 1, cells: { description: 'existing' } },
      { row: 4, cells: { description: 'b' } },
      { row: 3, cells: { description: 'a' } },
      { row: 4, cells: { project: 'Acme' } },
    ]);
  });

  it('lets planWrites add a week pasted far below the data', () => {
    const rows = [untimed('a', '2026-12-01', 8)];
    const week = ['07.12.2026', '08.12.2026', '09.12.2026'].map((date, i) => ({
      row: 20 + i,
      cells: { date, duration: '7.5' },
    }));
    const plan = planWrites(week, rows, context());
    expect(plan.created).toBe(3);
    expect(plan.errors).toEqual([]);
    expect(plan.entries.map((e) => e.day)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
  });
});

describe('hidden columns', () => {
  const rows = [timed('a', '2026-12-01', '09:00', '10:30', { description: 'One' })];
  const shown = visibleColumns(['start', 'end', 'locked']);

  it('lists what’s left, in order — never nothing', () => {
    expect(shown.map((c) => c.key)).toEqual([
      'date',
      'duration',
      'project',
      'description',
      'billable',
    ]);
    expect(visibleColumns(COLUMNS.map((c) => c.key)).map((c) => c.key)).toEqual(['date']);
  });

  it('copies only the visible columns', () => {
    const range = { r0: 0, r1: 0, c0: 0, c1: shown.length - 1 };
    expect(rangeToGrid(rows, range, projectsById, 0, true, shown)).toEqual([
      ['Date', 'Duration', 'Project', 'Description', 'Billable'],
      ['2026-12-01', '1.5', '', 'One', 'No'],
    ]);
  });

  it('pastes by position into the visible columns; by name into any', () => {
    const target = { row: 0, col: 0, rowCount: 1, colCount: 1 };
    expect(pasteToWrites([['2026-12-02', '2', 'Acme', 'Review']], target, 1, shown)).toEqual([
      {
        row: 0,
        cells: { date: '2026-12-02', duration: '2', project: 'Acme', description: 'Review' },
      },
    ]);
    expect(
      pasteToWrites(
        [
          ['Date', 'Start'],
          ['2026-12-02', '09:00'],
        ],
        target,
        1,
        shown,
      )[0].cells,
    ).toEqual({ date: '2026-12-02', start: '09:00' });
  });
});
