import { describe, expect, it } from 'vitest';
import type { Change, Entry, Note, Project } from '../../shared/types.ts';
import { applyTo, describeItems, invert } from './data.ts';

const project: Project = {
  id: 'p',
  name: 'P',
  color: '#5e6ad2',
  rate: null,
  currency: 'NOK',
  archived: false,
  createdAt: 0,
};
const entry = (id: string, fields: Partial<Entry> = {}): Entry => ({
  id,
  description: id,
  note: '',
  projectId: null,
  day: '1970-01-01',
  start: 0,
  end: 1000,
  duration: 1000,
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});

const state = (projects: Project[], entries: Entry[], notes: Note[] = []) => ({
  projects: new Map(projects.map((p) => [p.id, p])),
  entries: new Map(entries.map((e) => [e.id, e])),
  notes: new Map(notes.map((n) => [n.id, n])),
});

/** Applying a change and then its inverse must restore the original state exactly. */
function expectUndoable(before: ReturnType<typeof state>, change: Change) {
  const inverse = invert(change, before);
  const after = applyTo(before, change);
  const restored = applyTo(after, inverse);
  expect(restored).toEqual(before);
  // …and redo (inverse of the inverse) reproduces the change.
  expect(applyTo(restored, invert(inverse, after))).toEqual(after);
}

describe('undo', () => {
  it('reverts created, edited and deleted entries', () => {
    const before = state([project], [entry('a'), entry('b')]);
    expectUndoable(before, {
      upsertEntries: [entry('a', { description: 'edited' }), entry('c')],
      deleteEntries: ['b'],
    });
  });

  it('undoes and redoes a deliberate edit of a locked entry deliberately too', () => {
    const before = state([], [entry('a', { locked: true })]);
    const change = { upsertEntries: [entry('a', { locked: true, end: 2000 })], editLocked: ['a'] };
    expectUndoable(before, change);
    const inverse = invert(change, before);
    expect(inverse.editLocked).toEqual(['a']);
    expect(invert(inverse, applyTo(before, change)).editLocked).toEqual(['a']);
  });

  it('reverts deleting a project together with clearing it from entries', () => {
    const before = state([project], [entry('a', { projectId: 'p' })]);
    expectUndoable(before, {
      upsertEntries: [entry('a', { projectId: null })],
      deleteProjects: ['p'],
    });
  });

  it('reverts a paste that created a project', () => {
    const before = state([], [entry('a')]);
    const globex = { ...project, id: 'g', name: 'Globex' };
    expectUndoable(before, {
      upsertProjects: [globex],
      upsertEntries: [entry('a', { projectId: 'g' })],
    });
  });

  it('orders the inverse of "stop A, start B" so only one timer ever runs', () => {
    const before = state([], [entry('a', { end: null })]);
    const change = { upsertEntries: [entry('a', { end: 5000 }), entry('b', { end: null })] };
    const inverse = invert(change, before);
    // Server applies deletes before upserts: B is removed before A runs again.
    expect(inverse.deleteEntries).toEqual(['b']);
    expect(inverse.upsertEntries).toEqual([entry('a', { end: null })]);
  });

  it('reverts creating, editing and deleting notes', () => {
    const note = (id: string, text: string): Note => ({
      id,
      text,
      days: ['2026-12-01'],
      time: null,
      createdAt: 0,
      updatedAt: 0,
    });
    const before = state([], [], [note('a', 'old'), note('b', 'gone')]);
    expectUndoable(before, {
      upsertNotes: [note('a', 'new'), note('c', 'added')],
      deleteNotes: ['b'],
    });
  });
});

describe('describeItems', () => {
  it.each([
    [1, 0, 'entry'],
    [3, 0, '3 entries'],
    [0, 1, 'note'],
    [0, 2, '2 notes'],
    [1, 1, '1 entry and 1 note'],
    [2, 3, '2 entries and 3 notes'],
  ])('%i entries, %i notes → %s', (entries, notes, text) =>
    expect(describeItems(entries, notes)).toBe(text),
  );
});
