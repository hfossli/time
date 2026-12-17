import type { Entry, History, Note, Project, Snapshot } from '../shared/types.ts';
import { type Db, transaction } from './db.ts';
import { diffRows, listHistory, readTouched, recordChange, type Touched } from './journal.ts';
import {
  type EntryRow,
  NOTES_SQL,
  type NoteRow,
  type ProjectRow,
  toEntry,
  toNote,
  toProject,
} from './rows.ts';
import { changeInput, type ChangeInput, describeError } from './schema.ts';

/** A request that is well-formed but not acceptable (constraint violations, bad input). */
export class ValidationError extends Error {}

export function listProjects(db: Db): Project[] {
  const rows = db.prepare('SELECT * FROM projects ORDER BY name COLLATE NOCASE').all();
  return (rows as unknown as ProjectRow[]).map(toProject);
}

const ORDER = 'ORDER BY day, start_at IS NOT NULL, start_at, created_at';

/**
 * Entries overlapping [from, to) (epoch ms). Running entries overlap everything after their start;
 * untimed entries count when their day (in the server's local time) is inside the range.
 */
export function listEntries(db: Db, range?: { from: number; to: number }): Entry[] {
  const rows = range
    ? db
        .prepare(
          `SELECT * FROM entries
           WHERE (start_at IS NOT NULL AND start_at < :to AND (end_at IS NULL OR end_at > :from))
              OR (start_at IS NULL
                  AND day >= date(:from / 1000, 'unixepoch', 'localtime')
                  AND day < date(:to / 1000, 'unixepoch', 'localtime'))
           ${ORDER}`,
        )
        .all({ from: range.from, to: Math.min(range.to, 253402300799000) })
    : db.prepare(`SELECT * FROM entries ${ORDER}`).all();
  return (rows as unknown as EntryRow[]).map(toEntry);
}

export function listNotes(db: Db): Note[] {
  const rows = db.prepare(`${NOTES_SQL} GROUP BY n.id ORDER BY min(d.day), n.created_at`).all();
  return (rows as unknown as NoteRow[]).map(toNote);
}

export function snapshot(db: Db): Snapshot {
  return { projects: listProjects(db), entries: listEntries(db), notes: listNotes(db) };
}

/** The change log and the current data, read together so they match. */
export function history(db: Db): History {
  return { events: listHistory(db), snapshot: snapshot(db) };
}

/** Validates a request body (throws ValidationError with a readable message). */
export function parseChange(body: unknown): ChangeInput {
  const result = changeInput.safeParse(body);
  if (!result.success) throw new ValidationError(describeError(result.error));
  return result.data;
}

/**
 * Applies a change set atomically, records it in the change log (server/journal.ts) and returns the
 * rows as stored. See `Change` (shared/types.ts) for the order of application.
 */
export function applyChange(db: Db, change: ChangeInput, now = Date.now()): Snapshot {
  const upsertProject = db.prepare(`
    INSERT INTO projects (id, name, color, rate, currency, archived, created_at)
    VALUES (:id, :name, :color, :rate, :currency, :archived, :createdAt)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, rate = excluded.rate,
      currency = excluded.currency, archived = excluded.archived`);
  const deleteEntry = db.prepare('DELETE FROM entries WHERE id = ?');
  const upsertEntry = db.prepare(`
    INSERT INTO entries (id, description, note, project_id, day, start_at, end_at, duration_ms, billable, locked, created_at, updated_at)
    VALUES (:id, :description, :note, :projectId, :day, :start, :end, :duration, :billable, :locked, :createdAt, :updatedAt)
    ON CONFLICT(id) DO UPDATE SET
      description = excluded.description, note = excluded.note, project_id = excluded.project_id,
      day = excluded.day, start_at = excluded.start_at, end_at = excluded.end_at,
      duration_ms = excluded.duration_ms, billable = excluded.billable, locked = excluded.locked,
      updated_at = excluded.updated_at`);
  const deleteProject = db.prepare('DELETE FROM projects WHERE id = ?');
  const deleteNote = db.prepare('DELETE FROM notes WHERE id = ?');
  const upsertNote = db.prepare(`
    INSERT INTO notes (id, text, start_min, end_min, created_at, updated_at)
    VALUES (:id, :text, :startMin, :endMin, :createdAt, :updatedAt)
    ON CONFLICT(id) DO UPDATE SET text = excluded.text, start_min = excluded.start_min,
      end_min = excluded.end_min, updated_at = excluded.updated_at`);
  const clearNoteDays = db.prepare('DELETE FROM note_days WHERE note_id = ?');
  const addNoteDay = db.prepare('INSERT INTO note_days (note_id, day) VALUES (?, ?)');

  const stored = db.prepare('SELECT * FROM entries WHERE id = ?');
  const entriesOf = db.prepare('SELECT id FROM entries WHERE project_id = ?');
  try {
    transaction(db, () => {
      assertUnlocked(change, (id) => stored.get(id) as EntryRow | undefined);
      // Every row this change can touch — deleting a project also clears it from its entries.
      const touched: Touched = {
        projects: new Set([...change.upsertProjects.map((p) => p.id), ...change.deleteProjects]),
        entries: new Set([
          ...change.deleteEntries,
          ...change.upsertEntries.map((e) => e.id),
          ...change.deleteProjects.flatMap((id) =>
            (entriesOf.all(id) as { id: string }[]).map((r) => r.id),
          ),
        ]),
        notes: new Set([...change.deleteNotes, ...change.upsertNotes.map((n) => n.id)]),
      };
      const before = readTouched(db, touched);

      for (const p of change.upsertProjects)
        upsertProject.run({
          id: p.id,
          name: p.name,
          color: p.color,
          rate: p.rate,
          currency: p.currency,
          archived: p.archived ? 1 : 0,
          createdAt: p.createdAt ?? now,
        });
      for (const id of change.deleteEntries) deleteEntry.run(id);
      for (const e of change.upsertEntries)
        upsertEntry.run({
          id: e.id,
          description: e.description,
          note: e.note,
          projectId: e.projectId,
          day: e.day,
          start: e.start,
          end: e.end,
          duration: e.duration,
          billable: e.billable ? 1 : 0,
          locked: e.locked ? 1 : 0,
          createdAt: e.createdAt ?? now,
          updatedAt: now,
        });
      for (const id of change.deleteProjects) deleteProject.run(id);
      for (const id of change.deleteNotes) deleteNote.run(id);
      for (const n of change.upsertNotes) {
        upsertNote.run({
          id: n.id,
          text: n.text,
          startMin: n.time?.start ?? null,
          endMin: n.time?.end ?? null,
          createdAt: n.createdAt ?? now,
          updatedAt: now,
        });
        clearNoteDays.run(n.id);
        for (const day of n.days) addNoteDay.run(n.id, day);
      }
      recordChange(db, now, change.label, diffRows(before, readTouched(db, touched)));
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('entries_one_running') || message.includes('entries.end_at IS NULL'))
      throw new ValidationError('Only one timer can run at a time');
    if (message.includes('projects.name') || message.includes('projects_name'))
      throw new ValidationError('A project with that name already exists');
    if (message.includes('FOREIGN KEY')) throw new ValidationError('Unknown project');
    throw error;
  }

  const byIds = <T>(sql: string, ids: string[], map: (row: never) => T): T[] => {
    const stmt = db.prepare(sql);
    return ids.flatMap((id) => {
      const row = stmt.get(id);
      return row ? [map(row as never)] : [];
    });
  };
  return {
    projects: byIds(
      'SELECT * FROM projects WHERE id = ?',
      change.upsertProjects.map((p) => p.id),
      toProject,
    ),
    entries: byIds(
      'SELECT * FROM entries WHERE id = ?',
      change.upsertEntries.map((e) => e.id),
      toEntry,
    ),
    notes: byIds(
      `${NOTES_SQL} WHERE n.id = ? GROUP BY n.id`,
      change.upsertNotes.map((n) => n.id),
      toNote,
    ),
  };
}

/**
 * A locked entry may only be unlocked (and changed in the same step); anything else that would change or
 * delete it is refused.
 */
function assertUnlocked(change: ChangeInput, stored: (id: string) => EntryRow | undefined) {
  for (const id of change.deleteEntries)
    if (stored(id)?.locked === 1) throw new ValidationError('Locked entries can’t be deleted');
  const deliberate = new Set(change.editLocked);
  for (const e of change.upsertEntries) {
    const old = stored(e.id);
    if (!old || old.locked !== 1 || !e.locked || deliberate.has(e.id)) continue;
    const same =
      old.description === e.description &&
      old.note === e.note &&
      old.project_id === e.projectId &&
      old.day === e.day &&
      old.start_at === e.start &&
      old.end_at === e.end &&
      old.duration_ms === e.duration &&
      (old.billable === 1) === e.billable;
    if (!same) throw new ValidationError('Locked entries can’t be changed');
  }
}

export function resetAll(db: Db): void {
  transaction(db, () => {
    db.exec(
      'DELETE FROM note_days; DELETE FROM notes; DELETE FROM entries; DELETE FROM projects; DELETE FROM changes; DELETE FROM calendars;',
    );
  });
}
