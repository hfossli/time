import { describe, expect, it } from 'vitest';
import type { Entry, HistoryEvent, HistoryRecord, Note, Project } from '../../shared/types.ts';
import {
  describeEvent,
  eventDays,
  eventTone,
  moveThrough,
  movedItems,
  type Records,
  restoreChange,
} from './history.ts';

const project = (id: string, name = id): Project => ({
  id,
  name,
  color: '#5e6ad2',
  rate: null,
  currency: 'NOK',
  archived: false,
  createdAt: 0,
});
const entry = (id: string, fields: Partial<Entry> = {}): Entry => ({
  id,
  description: id,
  note: '',
  projectId: null,
  day: '2026-12-01',
  start: null,
  end: null,
  duration: 3_600_000,
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});
const note = (id: string, days: string[]): Note => ({
  id,
  text: id,
  days,
  time: null,
  createdAt: 0,
  updatedAt: 0,
});

const state = (entries: Entry[] = [], projects: Project[] = [], notes: Note[] = []): Records => ({
  projects: new Map(projects.map((p) => [p.id, p])),
  entries: new Map(entries.map((e) => [e.id, e])),
  notes: new Map(notes.map((n) => [n.id, n])),
});

let seq = 0;
const event = (records: HistoryRecord[], label = ''): HistoryEvent => ({
  seq: ++seq,
  at: seq * 1000,
  label,
  reconstructed: false,
  records,
});
const added = (e: Entry): HistoryRecord => ({ kind: 'entry', id: e.id, before: null, after: e });
const edited = (a: Entry, b: Entry): HistoryRecord => ({
  kind: 'entry',
  id: a.id,
  before: a,
  after: b,
});
const deleted = (e: Entry): HistoryRecord => ({ kind: 'entry', id: e.id, before: e, after: null });

const a = entry('a');
const a2 = entry('a', { duration: 7_200_000, day: '2026-12-03' });
const b = entry('b', { day: '2026-11-30' });
const events = [
  event([added(a), added(b)], 'Paste 2 rows'),
  event([edited(a, a2)]),
  event([deleted(b)]),
];
const now = state([a2]);

describe('replaying the change log', () => {
  it('goes back from now and forward again', () => {
    expect(moveThrough(now, events, 3, 0)).toEqual(state());
    expect(moveThrough(now, events, 3, 1)).toEqual(state([a, b]));
    expect(moveThrough(now, events, 3, 2)).toEqual(state([a2, b]));
    expect(moveThrough(state(), events, 0, 3)).toEqual(now);
    expect(moveThrough(now, events, 3, 3)).toBe(now);
  });

  it('doesn’t touch the state it starts from', () => {
    const before = state([a2]);
    moveThrough(before, events, 3, 0);
    expect(before).toEqual(now);
  });

  it('tells what appeared, changed and disappeared between two points', () => {
    const at0 = state();
    const at3 = now;
    expect(movedItems(at0, at3, events, 0, 3).entries).toEqual({
      added: ['a'],
      changed: [],
      removed: [],
    });
    const at1 = moveThrough(now, events, 3, 1);
    expect(movedItems(at3, at1, events, 3, 1).entries).toEqual({
      added: ['b'],
      changed: ['a'],
      removed: [],
    });
  });
});

describe('describing changes', () => {
  it('says what an event did', () => {
    expect(describeEvent(events[0])).toBe('Added 2 entries');
    expect(describeEvent(events[1])).toBe('Edited an entry');
    expect(
      describeEvent(
        event([
          added(entry('x')),
          deleted(b),
          { kind: 'note', id: 'n', before: null, after: note('n', ['2026-12-01']) },
        ]),
      ),
    ).toBe('Added an entry and a note and deleted an entry');
    expect(
      describeEvent(
        event([{ kind: 'project', id: 'p', before: null, after: project('p', 'Acme') }]),
      ),
    ).toBe('Added project Acme');
  });

  it('colors an event by what it mostly did', () => {
    expect(events.map(eventTone)).toEqual(['add', 'edit', 'delete']);
    expect(eventTone(event([added(entry('x')), deleted(b)]))).toBe('edit');
  });

  it('knows the days an event touched', () => {
    expect(eventDays(events[1])).toEqual(['2026-12-01', '2026-12-03']);
    expect(
      eventDays(
        event([
          {
            kind: 'note',
            id: 'n',
            before: note('n', ['2026-12-05']),
            after: note('n', ['2026-12-04']),
          },
        ]),
      ),
    ).toEqual(['2026-12-04', '2026-12-05']);
  });
});

describe('restoring an earlier version', () => {
  it('brings back deleted rows, undoes edits and removes later additions', () => {
    const then = state([a, b], [project('p')], [note('n', ['2026-12-01'])]);
    const current = state([a2, entry('later')], [project('q')]);
    const { change, locked } = restoreChange(current, then);
    expect(locked).toBe(0);
    expect(change).toEqual({
      upsertProjects: [project('p')],
      deleteProjects: ['q'],
      deleteEntries: ['later'],
      upsertEntries: [a, b],
      deleteNotes: [],
      upsertNotes: [note('n', ['2026-12-01'])],
    });
  });

  it('changes nothing when the version is the current one', () => {
    const { change } = restoreChange(now, state([{ ...a2, updatedAt: 99 }]));
    expect(change.upsertEntries).toEqual([]);
    expect(change.deleteEntries).toEqual([]);
  });

  it('leaves locked entries alone, but may unlock one', () => {
    const lockedNow = entry('l', { locked: true, duration: 1 });
    const { change, locked } = restoreChange(
      state([lockedNow, entry('m', { locked: true })]),
      state([{ ...lockedNow, duration: 2 }, entry('m', { locked: false, duration: 5 })]),
    );
    expect(locked).toBe(1);
    expect(change.upsertEntries.map((e) => e.id)).toEqual(['m']);
  });

  it('starts a restored timer only after stopping the running one', () => {
    const running = entry('r', { start: 1, end: null, duration: 0 });
    const stopped = { ...running, end: 2, duration: 1 };
    const other = entry('o', { start: 0, end: null, duration: 0 });
    const { change } = restoreChange(
      state([running, { ...other, end: 1, duration: 1 }]),
      state([stopped, other]),
    );
    expect(change.upsertEntries.map((e) => e.id)).toEqual(['r', 'o']);
  });
});
