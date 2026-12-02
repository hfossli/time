import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDatabase } from './db.ts';
import {
  applyChange,
  listEntries,
  listNotes,
  parseChange,
  snapshot,
  ValidationError,
} from './repo.ts';
import { sampleData } from './sample.ts';

let db: Db;
/** Takes raw wire input (createdAt/updatedAt are filled in by the server). */
const apply = (change: unknown) => applyChange(db, parseChange(change), 1_000);

const project = { id: 'p1', name: 'Acme', color: '#5E6AD2' };
const entry = (id: string, start: number | null, end: number | null, extra = {}) => ({
  id,
  description: id,
  projectId: null,
  day: '2026-12-01',
  start,
  end,
  billable: false,
  ...extra,
});

beforeEach(() => {
  db = openDatabase(':memory:');
});

describe('applyChange', () => {
  it('stores hourly rates: defaults to none in NOK, validates', () => {
    expect(apply({ upsertProjects: [project] }).projects[0]).toMatchObject({
      rate: null,
      currency: 'NOK',
    });
    const rated = apply({ upsertProjects: [{ ...project, rate: 1250.5, currency: 'eur' }] });
    expect(rated.projects[0]).toMatchObject({ rate: 1250.5, currency: 'EUR' });
    expect(() => apply({ upsertProjects: [{ ...project, rate: -1 }] })).toThrow(/rate/);
    expect(() => apply({ upsertProjects: [{ ...project, currency: 'kroner' }] })).toThrow(
      /currency/,
    );
  });

  it('creates, updates and returns stored rows', () => {
    const result = apply({
      upsertProjects: [project],
      upsertEntries: [entry('e1', 0, 10, { projectId: 'p1', billable: true })],
    });
    expect(result.projects[0]).toMatchObject({ id: 'p1', color: '#5e6ad2', archived: false });
    expect(result.entries[0]).toMatchObject({
      id: 'e1',
      projectId: 'p1',
      billable: true,
      updatedAt: 1_000,
    });
    apply({ upsertEntries: [entry('e1', 0, 20, { description: 'changed' })] });
    expect(snapshot(db).entries).toMatchObject([
      { id: 'e1', end: 20, description: 'changed', projectId: null },
    ]);
  });

  it('allows only one running timer, atomically', () => {
    apply({ upsertEntries: [entry('a', 0, null)] });
    expect(() => apply({ upsertEntries: [entry('x', 5, 6), entry('b', 10, null)] })).toThrow(
      ValidationError,
    );
    expect(snapshot(db).entries.map((e) => e.id)).toEqual(['a']); // `x` was rolled back too
    apply({ upsertEntries: [entry('a', 0, 10), entry('b', 10, null)] }); // stop A, start B
    expect(
      snapshot(db)
        .entries.filter((e) => e.end === null)
        .map((e) => e.id),
    ).toEqual(['b']);
  });

  it('applies deletes before upserts so undoing "stop A, start B" works', () => {
    apply({ upsertEntries: [entry('a', 0, 10), entry('b', 10, null)] });
    apply({ deleteEntries: ['b'], upsertEntries: [entry('a', 0, null)] });
    expect(snapshot(db).entries).toMatchObject([{ id: 'a', end: null }]);
  });

  it('clears the project from entries when the project is deleted', () => {
    apply({ upsertProjects: [project], upsertEntries: [entry('e1', 0, 10, { projectId: 'p1' })] });
    apply({ deleteProjects: ['p1'] });
    expect(snapshot(db)).toMatchObject({ projects: [], entries: [{ id: 'e1', projectId: null }] });
  });

  it('enforces unique project names case-insensitively', () => {
    apply({ upsertProjects: [project] });
    expect(() => apply({ upsertProjects: [{ ...project, id: 'p2', name: 'ACME' }] })).toThrow(
      /already exists/,
    );
  });

  it('rejects unknown projects and bad input', () => {
    expect(() => apply({ upsertEntries: [entry('e', 0, 1, { projectId: 'nope' })] })).toThrow(
      /Unknown project/,
    );
    expect(() => parseChange({ upsertEntries: [entry('e', 10, 5)] })).toThrow(/before/);
    expect(() => parseChange({ upsertEntries: [{ id: 'bad id!' }] })).toThrow(ValidationError);
    expect(() => parseChange({ upsertProjects: [{ ...project, color: 'red' }] })).toThrow(/color/);
    expect(() => parseChange([])).toThrow(ValidationError);
  });
});

describe('entries without a time of day', () => {
  it('store a day and a duration; a timed entry’s duration follows its times', () => {
    apply({
      upsertEntries: [
        entry('u', null, null, { duration: 7_200_000 }),
        entry('t', 1_000, 61_000, { duration: 5 }),
      ],
    });
    expect(snapshot(db).entries).toMatchObject([
      { id: 'u', day: '2026-12-01', start: null, end: null, duration: 7_200_000 },
      { id: 't', start: 1_000, end: 61_000, duration: 60_000 },
    ]);
  });

  it('are not running timers, and need no start for the one-timer rule', () => {
    apply({
      upsertEntries: [entry('u1', null, null), entry('u2', null, null), entry('r', 5, null)],
    });
    expect(snapshot(db).entries).toHaveLength(3);
  });

  it('cannot have an end without a start', () => {
    expect(() => parseChange({ upsertEntries: [entry('x', null, 10)] })).toThrow(/start/);
    expect(() =>
      parseChange({ upsertEntries: [{ ...entry('x', 1, 2), day: '1.12.2026' }] }),
    ).toThrow(/YYYY-MM-DD/);
  });
});

describe('listEntries', () => {
  it('returns entries overlapping the range, including running ones', () => {
    apply({
      upsertEntries: [
        entry('before', 0, 10),
        entry('across', 5, 25),
        entry('inside', 12, 18),
        entry('running', 30, null),
      ],
    });
    expect(listEntries(db, { from: 10, to: 40 }).map((e) => e.id)).toEqual([
      'across',
      'inside',
      'running',
    ]);
  });
});

describe('sample data', () => {
  it('is valid and loads', () => {
    const change = parseChange(sampleData(new Date(2026, 11, 1, 15, 0)));
    applyChange(db, change);
    const snap = snapshot(db);
    expect(snap.projects).toHaveLength(5);
    expect(snap.entries.length).toBeGreaterThan(100);
  });
});

describe('notes', () => {
  it('stores notes on several days and on entries', () => {
    apply({
      upsertEntries: [entry('e1', 0, 10, { note: 'private' })],
      upsertNotes: [
        { id: 'n1', text: '  Offsite  ', days: ['2026-12-02', '2026-12-01', '2026-12-02'] },
      ],
    });
    expect(snapshot(db).entries[0].note).toBe('private');
    expect(listNotes(db)).toMatchObject([
      { id: 'n1', text: 'Offsite', days: ['2026-12-01', '2026-12-02'], updatedAt: 1_000 },
    ]);
    apply({ upsertNotes: [{ id: 'n1', text: 'Offsite (moved)', days: ['2026-12-03'] }] });
    expect(listNotes(db)).toMatchObject([{ text: 'Offsite (moved)', days: ['2026-12-03'] }]);
    apply({ deleteNotes: ['n1'] });
    expect(listNotes(db)).toEqual([]);
  });

  it('requires text and at least one valid day', () => {
    expect(() =>
      parseChange({ upsertNotes: [{ id: 'n', text: ' ', days: ['2026-12-01'] }] }),
    ).toThrow(/text/);
    expect(() => parseChange({ upsertNotes: [{ id: 'n', text: 'x', days: [] }] })).toThrow(
      /at least one day/,
    );
    expect(() =>
      parseChange({ upsertNotes: [{ id: 'n', text: 'x', days: ['1.12.2026'] }] }),
    ).toThrow(/YYYY-MM-DD/);
  });
});

describe('locked entries', () => {
  beforeEach(() => apply({ upsertEntries: [entry('l', 0, 3_600_000, { locked: true })] }));

  it('can’t be changed or deleted', () => {
    expect(() => apply({ upsertEntries: [entry('l', 0, 7_200_000, { locked: true })] })).toThrow(
      /Locked entries can’t be changed/,
    );
    expect(() => apply({ deleteEntries: ['l'] })).toThrow(/can’t be deleted/);
    expect(snapshot(db).entries[0]).toMatchObject({ end: 3_600_000, locked: true });
  });

  it('can be unlocked — and changed in the same step', () => {
    apply({ upsertEntries: [entry('l', 0, 7_200_000, { locked: false })] });
    expect(snapshot(db).entries[0]).toMatchObject({ end: 7_200_000, locked: false });
  });

  it('saving a locked entry unchanged is fine', () => {
    apply({ upsertEntries: [entry('l', 0, 3_600_000, { locked: true })] });
    expect(snapshot(db).entries).toHaveLength(1);
  });
});
