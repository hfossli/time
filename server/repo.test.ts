import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, migrate, NodeDb, openDatabase } from './db.ts';
import { backfillJournal, listHistory } from './journal.ts';
import {
  applyChange,
  history,
  listEntries,
  listNotes,
  parseChange,
  resetAll,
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

  it('can have a time of day on its days — or the whole day', () => {
    apply({ upsertNotes: [{ id: 'n1', text: 'Dentist', days: ['2026-12-01', '2026-12-03'] }] });
    expect(listNotes(db)[0].time).toBeNull();
    apply({
      upsertNotes: [
        { id: 'n1', text: 'Dentist', days: ['2026-12-01'], time: { start: 900, end: 960 } },
      ],
    });
    expect(listNotes(db)).toMatchObject([{ days: ['2026-12-01'], time: { start: 900, end: 960 } }]);
    apply({ upsertNotes: [{ id: 'n1', text: 'Dentist', days: ['2026-12-01'], time: null }] });
    expect(listNotes(db)[0].time).toBeNull();
    expect(() =>
      parseChange({
        upsertNotes: [{ id: 'n', text: 'x', days: ['2026-12-01'], time: { start: 600, end: 540 } }],
      }),
    ).toThrow(/end after it starts/);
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

  it('can be changed on purpose (editLocked) and stays locked', () => {
    apply({
      upsertEntries: [entry('l', 0, 7_200_000, { locked: true })],
      editLocked: ['l'],
    });
    expect(snapshot(db).entries[0]).toMatchObject({ end: 7_200_000, locked: true });
    // Only the entries it names.
    apply({ upsertEntries: [entry('m', 0, 10, { locked: true })] });
    expect(() =>
      apply({ upsertEntries: [entry('m', 0, 20, { locked: true })], editLocked: ['l'] }),
    ).toThrow(/Locked entries can’t be changed/);
  });

  it('saving a locked entry unchanged is fine', () => {
    apply({ upsertEntries: [entry('l', 0, 3_600_000, { locked: true })] });
    expect(snapshot(db).entries).toHaveLength(1);
  });
});

describe('the change log', () => {
  it('records each change with the label and the rows before and after', () => {
    apply({ label: 'Create entry', upsertEntries: [entry('e1', 0, 10)] });
    apply({ label: 'Edit entry', upsertEntries: [entry('e1', 0, 20)] });
    apply({ label: 'Delete entry', deleteEntries: ['e1'] });
    const events = listHistory(db);
    expect(events.map((e) => e.label)).toEqual(['Create entry', 'Edit entry', 'Delete entry']);
    expect(events[0]).toMatchObject({
      at: 1_000,
      reconstructed: false,
      records: [{ kind: 'entry', id: 'e1', before: null, after: { end: 10 } }],
    });
    expect(events[1].records).toMatchObject([{ before: { end: 10 }, after: { end: 20 } }]);
    expect(events[2].records).toMatchObject([{ before: { end: 20 }, after: null }]);
    expect(events[0].seq).toBeLessThan(events[1].seq);
  });

  it('skips saves that change nothing, and failed changes', () => {
    apply({ upsertEntries: [entry('e1', 0, 10)] });
    apply({ upsertEntries: [entry('e1', 0, 10)] }); // only updatedAt would move
    apply({ deleteEntries: ['nope'] });
    expect(() => apply({ upsertEntries: [entry('x', 0, 1, { projectId: 'nope' })] })).toThrow(
      /Unknown project/,
    );
    expect(listHistory(db)).toHaveLength(1);
  });

  it('records entries a project deletion clears', () => {
    apply({ upsertProjects: [project], upsertEntries: [entry('e1', 0, 10, { projectId: 'p1' })] });
    apply({ deleteProjects: ['p1'] });
    expect(listHistory(db).at(-1)!.records).toMatchObject([
      { kind: 'project', id: 'p1', after: null },
      { kind: 'entry', id: 'e1', before: { projectId: 'p1' }, after: { projectId: null } },
    ]);
  });

  it('records notes with their days', () => {
    apply({ upsertNotes: [{ id: 'n1', text: 'Offsite', days: ['2026-12-01'] }] });
    apply({ upsertNotes: [{ id: 'n1', text: 'Offsite', days: ['2026-12-02'] }] });
    expect(listHistory(db).at(-1)!.records).toMatchObject([
      { kind: 'note', before: { days: ['2026-12-01'] }, after: { days: ['2026-12-02'] } },
    ]);
  });

  it('rebuilds creation events for data from before the log, grouped by creation time', () => {
    apply({
      upsertProjects: [{ ...project, createdAt: 50 }],
      upsertEntries: [
        entry('a', 0, 10, { createdAt: 100 }),
        entry('b', 10, 20, { createdAt: 100 }),
        entry('c', 20, 30, { createdAt: 200, description: 'edited later' }),
      ],
    });
    db.exec('DELETE FROM changes');
    backfillJournal(db);
    const events = listHistory(db);
    expect(events.map((e) => [e.at, e.records.map((r) => r.id)])).toEqual([
      [50, ['p1']],
      [100, ['a', 'b']],
      [200, ['c']],
    ]);
    expect(events.every((e) => e.reconstructed && e.records.every((r) => !r.before))).toBe(true);
    expect(events[2].records[0].after).toMatchObject({ description: 'edited later' });
  });

  it('starts with the data already in an existing database when it is added', () => {
    const old = new NodeDb(new DatabaseSync(':memory:'));
    migrate(old, 5); // the last version without a change log
    old.exec(`
      INSERT INTO projects (id, name, color, created_at) VALUES ('p1', 'Acme', '#5e6ad2', 10);
      INSERT INTO entries (id, project_id, day, duration_ms, created_at, updated_at)
        VALUES ('e1', 'p1', '2026-11-30', 3600000, 20, 30);`);
    migrate(old);
    expect(listHistory(old)).toMatchObject([
      { at: 10, reconstructed: true, records: [{ kind: 'project', id: 'p1' }] },
      { at: 20, reconstructed: true, records: [{ kind: 'entry', after: { duration: 3_600_000 } }] },
    ]);
  });

  it('is read together with the data, and reset clears it', () => {
    apply({ upsertEntries: [entry('e1', 0, 10)] });
    expect(history(db)).toMatchObject({ events: [{}], snapshot: { entries: [{ id: 'e1' }] } });
    resetAll(db);
    expect(history(db)).toMatchObject({ events: [], snapshot: { entries: [] } });
  });
});
