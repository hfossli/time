/**
 * Moving an account's hours, e.g. from a computer to time.freiste.com: `exportAccount` writes
 * everything in a time database as one JSON file (`AccountExport`) — projects, entries, notes, the
 * change log, and calendars with their feed addresses — and `importAccount` reads it into an empty
 * account exactly as it was (ids, times and the change log kept).
 */

import { z } from 'zod';
import type { AccountExport, HistoryRecord } from '../shared/types.ts';
import { ValidationError } from './errors.ts';
import { listHistory } from './journal.ts';
import { listEntries, listNotes, listProjects } from './repo.ts';
import { color, day, describeError, id, timestamp } from './schema.ts';
import type { Db } from './sql.ts';

interface CalendarRow {
  id: string;
  name: string;
  url: string;
  source: 'url' | 'file';
  file_name: string | null;
  feed_name: string | null;
  color: string;
  hidden: number;
  created_at: number;
  fetched_at: number | null;
  feed: string | null;
  error: string | null;
}

export function exportAccount(db: Db, now = Date.now()): AccountExport {
  const calendars = db
    .prepare('SELECT * FROM calendars ORDER BY created_at')
    .all() as CalendarRow[];
  return {
    format: 'time-export',
    version: 1,
    exportedAt: now,
    projects: listProjects(db),
    entries: listEntries(db),
    notes: listNotes(db),
    history: listHistory(db),
    calendars: calendars.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      hidden: r.hidden === 1,
      source: r.source,
      host: r.source === 'url' ? new URL(r.url).host : '',
      fileName: r.file_name,
      createdAt: r.created_at,
      fetchedAt: r.fetched_at,
      error: r.error,
      url: r.url,
      feed: r.feed,
      feedName: r.feed_name,
    })),
  };
}

const text = (max: number) => z.string().max(max);

const exported = z.object({
  format: z.literal('time-export', 'That isn’t a Time export file'),
  version: z.literal(1, 'That export is from a newer version of Time'),
  projects: z.array(
    z.object({
      id,
      name: text(200).min(1),
      color,
      rate: z.number().finite().nonnegative().nullable(),
      currency: z.string().regex(/^[A-Z]{3}$/),
      archived: z.boolean(),
      createdAt: timestamp,
    }),
  ),
  entries: z.array(
    z.object({
      id,
      description: text(10_000),
      note: text(20_000),
      projectId: id.nullable(),
      day,
      start: timestamp.nullable(),
      end: timestamp.nullable(),
      duration: z.number().int().nonnegative(),
      billable: z.boolean(),
      locked: z.boolean(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  ),
  notes: z.array(
    z.object({
      id,
      text: text(20_000).min(1),
      days: z.array(day).min(1),
      time: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  ),
  history: z.array(
    z.object({
      seq: z.number().int().positive(),
      at: timestamp,
      label: text(200),
      reconstructed: z.boolean(),
      records: z.array(z.looseObject({ kind: z.enum(['project', 'entry', 'note']), id })),
    }),
  ),
  calendars: z.array(
    z.object({
      id,
      name: text(200).min(1),
      color,
      hidden: z.boolean(),
      source: z.enum(['url', 'file']),
      url: text(4000),
      fileName: text(255).nullable(),
      feedName: text(500).nullable(),
      createdAt: timestamp,
      fetchedAt: timestamp.nullable(),
      feed: z.string().nullable(),
      error: text(2000).nullable(),
    }),
  ),
});

/** Nothing tracked yet: no projects, entries, notes or calendars. */
export function isEmpty(db: Db): boolean {
  const row = db
    .prepare(
      `SELECT (SELECT count(*) FROM projects) + (SELECT count(*) FROM entries)
            + (SELECT count(*) FROM notes) + (SELECT count(*) FROM calendars) AS n`,
    )
    .get() as { n: number };
  return row.n === 0;
}

/** Reads an export into this (empty) account, all of it or nothing. Returns what was added. */
export function importAccount(
  db: Db,
  body: unknown,
): { projects: number; entries: number; notes: number; calendars: number } {
  const parsed = exported.safeParse(body);
  if (!parsed.success)
    throw new ValidationError(`Can’t import that file: ${describeError(parsed.error)}`);
  const data = parsed.data;
  if (!isEmpty(db))
    throw new ValidationError(
      'This account already has hours — a copy can only be imported into an empty account',
    );
  try {
    db.transaction(() => {
      db.exec('DELETE FROM changes');
      const project = db.prepare(
        `INSERT INTO projects (id, name, color, rate, currency, archived, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const p of data.projects)
        project.run(p.id, p.name, p.color, p.rate, p.currency, p.archived ? 1 : 0, p.createdAt);
      const entry = db.prepare(
        `INSERT INTO entries (id, description, note, project_id, day, start_at, end_at, duration_ms,
           billable, locked, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const e of data.entries)
        entry.run(
          e.id,
          e.description,
          e.note,
          e.projectId,
          e.day,
          e.start,
          e.end,
          e.duration,
          e.billable ? 1 : 0,
          e.locked ? 1 : 0,
          e.createdAt,
          e.updatedAt,
        );
      const note = db.prepare(
        `INSERT INTO notes (id, text, start_min, end_min, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      const noteDay = db.prepare('INSERT INTO note_days (note_id, day) VALUES (?, ?)');
      for (const n of data.notes) {
        note.run(
          n.id,
          n.text,
          n.time?.start ?? null,
          n.time?.end ?? null,
          n.createdAt,
          n.updatedAt,
        );
        for (const d of new Set(n.days)) noteDay.run(n.id, d);
      }
      const change = db.prepare(
        'INSERT INTO changes (seq, at, label, reconstructed, records) VALUES (?, ?, ?, ?, ?)',
      );
      for (const h of data.history)
        change.run(
          h.seq,
          h.at,
          h.label,
          h.reconstructed ? 1 : 0,
          JSON.stringify(h.records as unknown as HistoryRecord[]),
        );
      const calendar = db.prepare(
        `INSERT INTO calendars (id, name, url, source, file_name, feed_name, color, hidden,
           created_at, fetched_at, feed, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const c of data.calendars)
        calendar.run(
          c.id,
          c.name,
          c.url,
          c.source,
          c.fileName,
          c.feedName,
          c.color,
          c.hidden ? 1 : 0,
          c.createdAt,
          c.fetchedAt,
          c.feed,
          c.error,
        );
    });
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError(`Can’t import that file: ${(error as Error).message}`);
  }
  return {
    projects: data.projects.length,
    entries: data.entries.length,
    notes: data.notes.length,
    calendars: data.calendars.length,
  };
}
