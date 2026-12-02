/**
 * The change log: every change applied through `/api/change` is recorded with how the rows it touched
 * looked before and after. Nothing an edit or a delete replaces is lost, and the client can replay the
 * log (the Changes time machine) or restore an earlier version from it.
 */

import type { DatabaseSync } from 'node:sqlite';
import type { Entry, HistoryEvent, HistoryRecord, Note, Project } from '../shared/types.ts';
import {
  type EntryRow,
  NOTES_SQL,
  type NoteRow,
  type ProjectRow,
  rowsById,
  toEntry,
  toNote,
  toProject,
} from './rows.ts';

export const CHANGES_TABLE = `
  CREATE TABLE changes (
    seq            INTEGER PRIMARY KEY AUTOINCREMENT,
    at             INTEGER NOT NULL,           -- epoch ms, when the server applied it
    label          TEXT NOT NULL DEFAULT '',   -- what the user did, e.g. 'Paste 5 rows'
    reconstructed  INTEGER NOT NULL DEFAULT 0, -- 1: rebuilt from creation times (see backfillJournal)
    records        TEXT NOT NULL               -- JSON HistoryRecord[]
  );`;

export interface Touched {
  projects: Set<string>;
  entries: Set<string>;
  notes: Set<string>;
}

export interface TouchedRows {
  projects: Map<string, Project | null>;
  entries: Map<string, Entry | null>;
  notes: Map<string, Note | null>;
}

/** How the touched rows look right now (read before and after applying a change). */
export function readTouched(db: DatabaseSync, touched: Touched): TouchedRows {
  const read = rowsById(db);
  return {
    projects: read.projects(touched.projects),
    entries: read.entries(touched.entries),
    notes: read.notes(touched.notes),
  };
}

/** Same content: `updatedAt` alone moving (saving without changing anything) isn't a change. */
function same(a: object | null, b: object | null): boolean {
  if (a === null || b === null) return a === b;
  const strip = (o: object) => JSON.stringify({ ...o, updatedAt: 0 });
  return strip(a) === strip(b);
}

/** The rows whose content changed between `before` and `after`. */
export function diffRows(before: TouchedRows, after: TouchedRows): HistoryRecord[] {
  const records: HistoryRecord[] = [];
  for (const [id, b] of before.projects) {
    const a = after.projects.get(id) ?? null;
    if (!same(b, a)) records.push({ kind: 'project', id, before: b, after: a });
  }
  for (const [id, b] of before.entries) {
    const a = after.entries.get(id) ?? null;
    if (!same(b, a)) records.push({ kind: 'entry', id, before: b, after: a });
  }
  for (const [id, b] of before.notes) {
    const a = after.notes.get(id) ?? null;
    if (!same(b, a)) records.push({ kind: 'note', id, before: b, after: a });
  }
  return records;
}

/** Appends a change to the log (nothing when no row actually changed). */
export function recordChange(
  db: DatabaseSync,
  at: number,
  label: string,
  records: HistoryRecord[],
  reconstructed = false,
): void {
  if (records.length === 0) return;
  db.prepare('INSERT INTO changes (at, label, reconstructed, records) VALUES (?, ?, ?, ?)').run(
    at,
    label,
    reconstructed ? 1 : 0,
    JSON.stringify(records),
  );
}

interface ChangeRow {
  seq: number;
  at: number;
  label: string;
  reconstructed: number;
  records: string;
}

/** The whole change log, oldest first. */
export function listHistory(db: DatabaseSync): HistoryEvent[] {
  const rows = db.prepare('SELECT * FROM changes ORDER BY seq').all() as unknown as ChangeRow[];
  return rows.map((r) => ({
    seq: r.seq,
    at: r.at,
    label: r.label,
    reconstructed: r.reconstructed === 1,
    records: JSON.parse(r.records) as HistoryRecord[],
  }));
}

/**
 * Data from before the change log was kept gets a creation event at its creation time, as it looks
 * now (earlier edits weren't recorded). Rows created together (one paste, one save) share an event.
 */
export function backfillJournal(db: DatabaseSync): void {
  const byTime = new Map<number, HistoryRecord[]>();
  const add = (at: number, record: HistoryRecord) => {
    const list = byTime.get(at);
    if (list) list.push(record);
    else byTime.set(at, [record]);
  };
  for (const r of db.prepare('SELECT * FROM projects').all() as unknown as ProjectRow[]) {
    const p = toProject(r);
    add(p.createdAt, { kind: 'project', id: p.id, before: null, after: p });
  }
  const entries = db.prepare('SELECT * FROM entries ORDER BY day, start_at, created_at').all();
  for (const r of entries as unknown as EntryRow[]) {
    const e = toEntry(r);
    add(e.createdAt, { kind: 'entry', id: e.id, before: null, after: e });
  }
  for (const r of db.prepare(`${NOTES_SQL} GROUP BY n.id`).all() as unknown as NoteRow[]) {
    const n = toNote(r);
    add(n.createdAt, { kind: 'note', id: n.id, before: null, after: n });
  }
  for (const at of [...byTime.keys()].sort((a, b) => a - b))
    recordChange(db, at, '', byTime.get(at)!, true);
}
