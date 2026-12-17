/**
 * Replaying the change log (see server/journal.ts): the data as it was after any number of changes,
 * what a step between two points changed (for the pop animations), how to describe a change, and the
 * change that restores an earlier version.
 */

import type {
  Change,
  Entry,
  HistoryEvent,
  HistoryRecord,
  Note,
  Project,
} from '../../shared/types.ts';
import { isRunning } from './entry.ts';

/** Projects, entries and notes by id (the shape of the client's `DataState`). */
export interface Records {
  projects: Map<string, Project>;
  entries: Map<string, Entry>;
  notes: Map<string, Note>;
}

type Kind = HistoryRecord['kind'];
const MAPS = { project: 'projects', entry: 'entries', note: 'notes' } as const;

/**
 * The data after the first `to` events, given the data after the first `from`: forwards sets each
 * touched row to how it was after its change, backwards to how it was before.
 */
export function moveThrough<S extends Records>(
  state: S,
  events: HistoryEvent[],
  from: number,
  to: number,
): S {
  if (from === to) return state;
  const next = {
    ...state,
    projects: new Map(state.projects),
    entries: new Map(state.entries),
    notes: new Map(state.notes),
  };
  const set = (r: HistoryRecord, value: Project | Entry | Note | null) => {
    const map = next[MAPS[r.kind]] as Map<string, unknown>;
    if (value) map.set(r.id, value);
    else map.delete(r.id);
  };
  if (to > from) {
    for (let i = from; i < to; i++) for (const r of events[i].records) set(r, r.after);
  } else {
    for (let i = from - 1; i >= to; i--)
      for (const r of events[i].records.toReversed()) set(r, r.before);
  }
  return next;
}

export interface Moved {
  added: string[];
  changed: string[];
  removed: string[];
}

/** Same content (`updatedAt` aside). */
const same = (a: object | undefined, b: object | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 }));

/** Which entries and notes appeared, changed or disappeared moving between two points. */
export function movedItems(
  a: Records,
  b: Records,
  events: HistoryEvent[],
  from: number,
  to: number,
): { entries: Moved; notes: Moved } {
  const touched = { entry: new Set<string>(), note: new Set<string>() };
  for (let i = Math.min(from, to); i < Math.max(from, to); i++)
    for (const r of events[i].records) if (r.kind !== 'project') touched[r.kind].add(r.id);
  const diff = <T extends object>(ids: Set<string>, x: Map<string, T>, y: Map<string, T>) => {
    const moved: Moved = { added: [], changed: [], removed: [] };
    for (const id of ids) {
      const before = x.get(id);
      const after = y.get(id);
      if (!before && after) moved.added.push(id);
      else if (before && !after) moved.removed.push(id);
      else if (!same(before, after)) moved.changed.push(id);
    }
    return moved;
  };
  return {
    entries: diff(touched.entry, a.entries, b.entries),
    notes: diff(touched.note, a.notes, b.notes),
  };
}

export interface Counts {
  added: number;
  changed: number;
  removed: number;
}

/** How many rows of each kind an event added, changed and removed. */
export function countEvent(event: HistoryEvent): Record<Kind, Counts> {
  const counts = {
    project: { added: 0, changed: 0, removed: 0 },
    entry: { added: 0, changed: 0, removed: 0 },
    note: { added: 0, changed: 0, removed: 0 },
  };
  for (const r of event.records) {
    const c = counts[r.kind];
    if (!r.before) c.added++;
    else if (!r.after) c.removed++;
    else c.changed++;
  }
  return counts;
}

/** What an event did to the data, mostly: for its color on the scrub bar. */
export function eventTone(event: HistoryEvent): 'add' | 'edit' | 'delete' {
  let added = 0;
  let removed = 0;
  for (const r of event.records) {
    if (!r.before) added++;
    else if (!r.after) removed++;
  }
  if (added === event.records.length) return 'add';
  if (removed === event.records.length) return 'delete';
  return 'edit';
}

const NOUNS: Record<Kind, [string, string]> = {
  entry: ['an entry', 'entries'],
  note: ['a note', 'notes'],
  project: ['a project', 'projects'],
};

/** "Added 3 entries", "Edited an entry and deleted a note", "Added project Acme". */
export function describeEvent(event: HistoryEvent): string {
  const counts = countEvent(event);
  const only = event.records.length === 1 ? event.records[0] : null;
  if (only?.kind === 'project') {
    const name = (only.after ?? only.before)!.name;
    const verb = !only.before ? 'Added' : !only.after ? 'Deleted' : 'Edited';
    return `${verb} project ${name}`;
  }
  const parts: string[] = [];
  for (const [verb, key] of [
    ['added', 'added'],
    ['edited', 'changed'],
    ['deleted', 'removed'],
  ] as const) {
    const things = (['entry', 'note', 'project'] as const)
      .filter((kind) => counts[kind][key] > 0)
      .map((kind) => {
        const n = counts[kind][key];
        return n === 1 ? NOUNS[kind][0] : `${n} ${NOUNS[kind][1]}`;
      });
    if (things.length) parts.push(`${verb} ${joinAnd(things)}`);
  }
  const text = joinAnd(parts) || 'No changes';
  return text[0].toUpperCase() + text.slice(1);
}

const joinAnd = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** The calendar days an event touched (entries and notes, before and after), sorted. */
export function eventDays(event: HistoryEvent): string[] {
  const days = new Set<string>();
  for (const r of event.records) {
    if (r.kind === 'entry') {
      if (r.before) days.add(r.before.day);
      if (r.after) days.add(r.after.day);
    } else if (r.kind === 'note') {
      for (const d of r.before?.days ?? []) days.add(d);
      for (const d of r.after?.days ?? []) days.add(d);
    }
  }
  return [...days].sort();
}

/**
 * The change that makes the data look like `then` again. Locked entries it would have to change or
 * delete are left as they are (counted in `locked`). New running timers come last, after any running
 * one was stopped, so the server's one-timer rule holds at every step.
 */
export function restoreChange(
  now: Records,
  then: Records,
): { change: Required<Omit<Change, 'editLocked'>>; locked: number } {
  let locked = 0;
  const change: Required<Omit<Change, 'editLocked'>> = {
    upsertProjects: [],
    deleteEntries: [],
    upsertEntries: [],
    deleteProjects: [],
    deleteNotes: [],
    upsertNotes: [],
  };
  for (const [id, p] of then.projects)
    if (!same(now.projects.get(id), p)) change.upsertProjects.push(p);
  for (const id of now.projects.keys()) if (!then.projects.has(id)) change.deleteProjects.push(id);

  for (const [id, e] of now.entries) {
    if (then.entries.has(id)) continue;
    if (e.locked) locked++;
    else change.deleteEntries.push(id);
  }
  for (const [id, e] of then.entries) {
    const current = now.entries.get(id);
    if (same(current, e)) continue;
    // The server only lets a locked entry change by unlocking it.
    if (current?.locked && e.locked) locked++;
    else change.upsertEntries.push(e);
  }
  change.upsertEntries.sort((a, b) => Number(isRunning(a)) - Number(isRunning(b)));

  for (const id of now.notes.keys()) if (!then.notes.has(id)) change.deleteNotes.push(id);
  for (const [id, n] of then.notes) if (!same(now.notes.get(id), n)) change.upsertNotes.push(n);
  return { change, locked };
}
