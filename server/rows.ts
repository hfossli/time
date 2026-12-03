/** SQL rows ↔ domain objects, and reading rows by id. No dependency on the rest of the server. */

import type { DatabaseSync } from 'node:sqlite';
import type { Entry, Note, Project } from '../shared/types.ts';

export interface EntryRow {
  id: string;
  description: string;
  note: string;
  project_id: string | null;
  day: string;
  start_at: number | null;
  end_at: number | null;
  duration_ms: number;
  billable: number;
  locked: number;
  created_at: number;
  updated_at: number;
}

export interface ProjectRow {
  id: string;
  name: string;
  color: string;
  rate: number | null;
  currency: string;
  archived: number;
  created_at: number;
}

export interface NoteRow {
  id: string;
  text: string;
  start_min: number | null;
  end_min: number | null;
  created_at: number;
  updated_at: number;
  days: string;
}

export const toEntry = (r: EntryRow): Entry => ({
  id: r.id,
  description: r.description,
  note: r.note,
  projectId: r.project_id,
  day: r.day,
  start: r.start_at,
  end: r.end_at,
  duration: r.duration_ms,
  billable: r.billable === 1,
  locked: r.locked === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const toProject = (r: ProjectRow): Project => ({
  id: r.id,
  name: r.name,
  color: r.color,
  rate: r.rate,
  currency: r.currency,
  archived: r.archived === 1,
  createdAt: r.created_at,
});

export const toNote = (r: NoteRow): Note => ({
  id: r.id,
  text: r.text,
  days: r.days ? r.days.split(',').sort() : [],
  time:
    r.start_min !== null &&
    r.start_min !== undefined &&
    r.end_min !== null &&
    r.end_min !== undefined
      ? { start: r.start_min, end: r.end_min }
      : null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const NOTES_SQL = `
  SELECT n.*, group_concat(d.day) AS days
  FROM notes n LEFT JOIN note_days d ON d.note_id = n.id`;

/** Reads rows by id: a map with an entry for every id asked for (null when there is no such row). */
export function rowsById(db: DatabaseSync) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?');
  const entry = db.prepare('SELECT * FROM entries WHERE id = ?');
  const note = db.prepare(`${NOTES_SQL} WHERE n.id = ? GROUP BY n.id`);
  const read = <R, T>(stmt: typeof project, map: (row: R) => T, ids: Iterable<string>) =>
    new Map(
      [...ids].map((id) => {
        const row = stmt.get(id) as R | undefined;
        return [id, row ? map(row) : null] as const;
      }),
    );
  return {
    projects: (ids: Iterable<string>) => read(project, toProject, ids),
    entries: (ids: Iterable<string>) => read(entry, toEntry, ids),
    notes: (ids: Iterable<string>) => read(note, toNote, ids),
  };
}
