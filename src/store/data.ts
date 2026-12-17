/**
 * Server state lives in TanStack Query: one `['snapshot']` query holding all projects, entries and notes.
 *
 * Every mutation is a `Change`: applied to the query cache at once (optimistic), sent as a `['change']`
 * mutation (one scope, so they reach the server in order), and its inverse is pushed on the undo stack.
 * When the last pending change settles, the snapshot is refetched; on errors we toast and refetch.
 */

import { MutationObserver, QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import {
  type Change,
  type Entry,
  type Note,
  type Project,
  PROJECT_COLORS,
  type Snapshot,
} from '../../shared/types.ts';
import { isRunning, normalizeEntry, type RunningEntry } from '../lib/entry.ts';
import { defaultCurrency } from '../lib/money.ts';
import { dayKey } from '../lib/time.ts';
import { api } from './api.ts';
import { blockedByPast, past } from './past.ts';
import { toast } from './toasts.ts';

export interface DataState {
  projects: Map<string, Project>;
  entries: Map<string, Entry>;
  notes: Map<string, Note>;
}

const EMPTY: DataState = { projects: new Map(), entries: new Map(), notes: new Map() };
const CHANGE = ['change'] as const;

export const toState = (snap: Snapshot): DataState => ({
  projects: new Map(snap.projects.map((p) => [p.id, p])),
  entries: new Map(snap.entries.map((e) => [e.id, e])),
  notes: new Map(snap.notes.map((n) => [n.id, n])),
});

/** Bumped on every local change; a fetch that started before it is stale and must not win. */
let localVersion = 0;

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1 } },
});

export const snapshotQuery = queryOptions({
  queryKey: ['snapshot'],
  queryFn: async (): Promise<DataState> => {
    const version = localVersion;
    const snap = await api.snapshot();
    // Local changes happened (or are still in flight) while fetching: keep the local state.
    if (version !== localVersion || queryClient.isMutating({ mutationKey: CHANGE }) > 0)
      return getData();
    return toState(snap);
  },
  structuralSharing: false,
  staleTime: 15_000,
  refetchOnWindowFocus: () => queryClient.isMutating({ mutationKey: CHANGE }) === 0,
});

/** A change as sent: with what the user did, for the change log. */
type LabeledChange = Change & { label: string };

queryClient.setMutationDefaults(CHANGE, {
  mutationFn: (change: LabeledChange) => api.change(change),
  scope: { id: 'change' },
  onError: (error) => {
    undoStack.length = 0;
    redoStack.length = 0;
    toast(`Couldn't save: ${error instanceof Error ? error.message : String(error)}`, {
      tone: 'error',
    });
  },
  onSettled: () => {
    // Refetch once the last queued change is done (this one still counts as pending here).
    // Not awaited: the mutation must finish before the refetch result is accepted (see queryFn).
    if (queryClient.isMutating({ mutationKey: CHANGE }) === 1) {
      void queryClient.invalidateQueries({ queryKey: snapshotQuery.queryKey });
      setTimeout(() => {
        for (const listener of savedListeners) listener();
      });
    }
  },
});

const savedListeners = new Set<() => void>();

/** Called when every change so far has reached the server (or failed to). */
export function onSaved(listener: () => void): () => void {
  savedListeners.add(listener);
  return () => savedListeners.delete(listener);
}

/**
 * Reads from the snapshot query — or from the earlier version the Changes panel shows (see past.ts).
 * Before it has loaded, selects from an empty state.
 */
export function useData<T>(select: (s: DataState) => T): T {
  const shown = past.use((p) => p.state);
  const { data } = useQuery({ ...snapshotQuery, select: (s) => select(shown ?? s) });
  return data ?? select(shown ?? EMPTY);
}

/** Resolves once every change made so far has reached the server. */
export async function whenSaved(): Promise<void> {
  while (queryClient.isMutating({ mutationKey: CHANGE }) > 0)
    await new Promise((resolve) => setTimeout(resolve, 25));
}

export const getData = (): DataState => queryClient.getQueryData(snapshotQuery.queryKey) ?? EMPTY;

export const newId = (): string => crypto.randomUUID();

// ——— Applying changes ———————————————————————————————————————————————

/** The change that undoes `change`, computed against the state before applying it. */
export function invert(change: Change, s: DataState): Required<Change> {
  const inverse: Required<Change> = {
    upsertProjects: [],
    deleteEntries: [],
    upsertEntries: [],
    deleteProjects: [],
    deleteNotes: [],
    upsertNotes: [],
    // Undoing a deliberate edit of a locked entry is just as deliberate.
    editLocked: [...(change.editLocked ?? [])],
  };
  for (const p of change.upsertProjects ?? []) {
    const old = s.projects.get(p.id);
    if (old) inverse.upsertProjects.push(old);
    else inverse.deleteProjects.push(p.id);
  }
  for (const id of change.deleteProjects ?? []) {
    const old = s.projects.get(id);
    if (old) inverse.upsertProjects.push(old);
  }
  for (const e of change.upsertEntries ?? []) {
    const old = s.entries.get(e.id);
    if (old) inverse.upsertEntries.push(old);
    else inverse.deleteEntries.push(e.id);
  }
  for (const id of change.deleteEntries ?? []) {
    const old = s.entries.get(id);
    if (old) inverse.upsertEntries.push(old);
  }
  for (const n of change.upsertNotes ?? []) {
    const old = s.notes.get(n.id);
    if (old) inverse.upsertNotes.push(old);
    else inverse.deleteNotes.push(n.id);
  }
  for (const id of change.deleteNotes ?? []) {
    const old = s.notes.get(id);
    if (old) inverse.upsertNotes.push(old);
  }
  return inverse;
}

/** Same order as the server (see `Change`). */
export function applyTo(s: DataState, change: Change): DataState {
  const projects = new Map(s.projects);
  const entries = new Map(s.entries);
  const notes = new Map(s.notes);
  for (const p of change.upsertProjects ?? []) projects.set(p.id, p);
  for (const id of change.deleteEntries ?? []) entries.delete(id);
  for (const e of change.upsertEntries ?? []) entries.set(e.id, e);
  for (const id of change.deleteProjects ?? []) {
    projects.delete(id);
    for (const e of entries.values())
      if (e.projectId === id) entries.set(e.id, { ...e, projectId: null });
  }
  for (const id of change.deleteNotes ?? []) notes.delete(id);
  for (const n of change.upsertNotes ?? []) notes.set(n.id, n);
  return { projects, entries, notes };
}

const isEmpty = (c: Change) =>
  !(
    c.upsertProjects?.length ||
    c.deleteEntries?.length ||
    c.upsertEntries?.length ||
    c.deleteProjects?.length ||
    c.deleteNotes?.length ||
    c.upsertNotes?.length
  );

interface HistoryItem {
  label: string;
  change: Change;
}
const undoStack: HistoryItem[] = [];
const redoStack: HistoryItem[] = [];

function perform(input: Change, label: string): Change {
  // Day and duration always follow from the times (src/lib/entry.ts).
  const change = input.upsertEntries
    ? { ...input, upsertEntries: input.upsertEntries.map(normalizeEntry) }
    : input;
  const before = getData();
  const inverse = invert(change, before);
  localVersion++;
  queryClient.setQueryData(snapshotQuery.queryKey, applyTo(before, change));
  new MutationObserver<Snapshot, Error, LabeledChange>(queryClient, { mutationKey: CHANGE })
    .mutate({ ...change, label })
    .catch(() => {}); // reported by the mutation defaults' onError
  return inverse;
}

/** Applies a change everywhere. Undoable by default. */
export function commit(change: Change, label: string, options: { undoable?: boolean } = {}): void {
  if (isEmpty(change) || blockedByPast()) return;
  if (!queryClient.getQueryData(snapshotQuery.queryKey)) {
    toast('Still loading — try again in a moment', { tone: 'error' });
    return;
  }
  const before = getData();
  const inverse = perform(change, label);
  if (options.undoable !== false) {
    undoStack.push({ label, change: inverse });
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
  }
  for (const listener of commitListeners) listener(change, before);
}

type CommitListener = (change: Change, before: DataState) => void;
const commitListeners = new Set<CommitListener>();

/** Called after every user change (not undo/redo) with the state from before it. */
export function onCommit(listener: CommitListener): () => void {
  commitListeners.add(listener);
  return () => commitListeners.delete(listener);
}

export function undo(): string | null {
  if (undoStack.length && blockedByPast()) return null;
  const item = undoStack.pop();
  if (!item) return null;
  redoStack.push({ label: item.label, change: perform(item.change, `Undo ${item.label}`) });
  return item.label;
}

export function redo(): string | null {
  if (redoStack.length && blockedByPast()) return null;
  const item = redoStack.pop();
  if (!item) return null;
  undoStack.push({ label: item.label, change: perform(item.change, `Redo ${item.label}`) });
  return item.label;
}

// ——— Domain actions ———————————————————————————————————————————————

export function runningEntry(s: DataState = getData()): RunningEntry | null {
  for (const e of s.entries.values()) if (isRunning(e)) return e;
  return null;
}

/** A new entry; untimed on today unless the fields say otherwise. */
export function draftEntry(fields: Partial<Entry>): Entry {
  const now = Date.now();
  return normalizeEntry({
    id: newId(),
    description: '',
    note: '',
    projectId: null,
    day: dayKey(fields.start ?? now),
    start: null,
    end: null,
    duration: 0,
    billable: false,
    locked: false,
    createdAt: now,
    updatedAt: now,
    ...fields,
  });
}

/**
 * Saves entries; a new running entry stops the one that is running. Locked entries stay as they are,
 * unless `editLocked` says the user chose to edit them (they're saved, and stay locked).
 */
export function saveEntries(
  input: Entry[],
  label: string,
  options: { editLocked?: boolean } = {},
): void {
  const stored = getData().entries;
  const editLocked: string[] = [];
  const entries = input.filter((e) => {
    const old = stored.get(e.id);
    if (!(old?.locked && e.locked)) return true;
    if (options.editLocked) editLocked.push(e.id);
    return options.editLocked === true;
  });
  if (entries.length < input.length) toast('Locked entries can’t be changed — unlock them first');
  if (entries.length === 0) return;
  const upsertEntries: Entry[] = [];
  const running = runningEntry();
  const now = Date.now();
  if (running && entries.some((e) => isRunning(e) && e.id !== running.id))
    upsertEntries.push({ ...running, end: Math.max(now, running.start), updatedAt: now });
  upsertEntries.push(...entries.map((e) => ({ ...e, updatedAt: now })));
  commit(editLocked.length ? { upsertEntries, editLocked } : { upsertEntries }, label);
}

export function saveEntry(
  entry: Entry,
  label = 'Save entry',
  options: { editLocked?: boolean } = {},
): void {
  saveEntries([entry], getData().entries.has(entry.id) ? label : 'Create entry', options);
}

export function updateEntry(
  id: string,
  patch: Partial<Entry>,
  label = 'Edit entry',
  options: { editLocked?: boolean } = {},
): void {
  const entry = getData().entries.get(id);
  if (entry) saveEntry({ ...entry, ...patch }, label, options);
}

/** "entry", "3 entries", "2 entries and 1 note" … */
export function describeItems(entries: number, notes: number): string {
  const part = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
  const parts = [
    entries ? part(entries, entries + notes > 1 ? '1 entry' : 'entry', 'entries') : '',
    notes ? part(notes, entries + notes > 1 ? '1 note' : 'note', 'notes') : '',
  ];
  return parts.filter(Boolean).join(' and ');
}

/** Deletes entries and notes in one undoable change. Locked entries are kept. */
export function deleteItems(entryIds: string[], noteIds: string[] = []): void {
  const entries = getData().entries;
  const deletable = entryIds.filter((id) => !entries.get(id)?.locked);
  const kept = entryIds.length - deletable.length;
  if (kept > 0) toast(`${describeItems(kept, 0)} ${kept === 1 ? 'is' : 'are'} locked — kept`);
  if (deletable.length + noteIds.length === 0) return;
  const what = describeItems(deletable.length, noteIds.length);
  commit({ deleteEntries: deletable, deleteNotes: noteIds }, `Delete ${what}`);
  toast(`${what[0].toUpperCase()}${what.slice(1)} deleted`, { undo: true });
}

export function deleteEntries(ids: string[]): void {
  deleteItems(ids);
}

export function createProject(
  name: string,
  fields: Partial<Pick<Project, 'color' | 'rate' | 'currency'>> = {},
): Project {
  const projects = getData().projects;
  const project: Project = {
    id: newId(),
    name: name.trim(),
    color: fields.color ?? PROJECT_COLORS[projects.size % PROJECT_COLORS.length],
    rate: fields.rate ?? null,
    currency: fields.currency ?? defaultCurrency(projects.values()),
    archived: false,
    createdAt: Date.now(),
  };
  commit({ upsertProjects: [project] }, 'Create project');
  return project;
}

export function updateProject(project: Project): void {
  commit({ upsertProjects: [project] }, 'Edit project');
}

export function deleteProject(id: string): void {
  const entries = [...getData().entries.values()].filter((e) => e.projectId === id);
  const locked = entries.filter((e) => e.locked).length;
  if (locked > 0) {
    toast(
      `This project has ${describeItems(locked, 0).replace('entry', '1 entry')} that ${locked === 1 ? 'is' : 'are'} locked — unlock them first`,
      { tone: 'error' },
    );
    return;
  }
  const affected = entries.map((e) => ({ ...e, projectId: null }));
  commit({ upsertEntries: affected, deleteProjects: [id] }, 'Delete project');
  toast('Project deleted', { undo: true });
}

export function projectByName(name: string): Project | undefined {
  const key = name.trim().toLowerCase();
  for (const p of getData().projects.values()) if (p.name.toLowerCase() === key) return p;
  return undefined;
}

export function saveNote(note: Note): void {
  const exists = getData().notes.has(note.id);
  const days = [...new Set(note.days)].sort();
  commit(
    { upsertNotes: [{ ...note, days, updatedAt: Date.now() }] },
    exists ? 'Edit note' : 'Add note',
  );
}

export function deleteNote(id: string): void {
  deleteItems([], [id]);
}
