import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupDir, copyDatabase } from './backup.ts';
import { backfillJournal, CHANGES_TABLE } from './journal.ts';

/**
 * Append-only list of schema migrations (SQL, or a function for data work). `PRAGMA user_version`
 * stores how many have run. Never edit a migration that has shipped — add a new one.
 */
const MIGRATIONS: (string | ((db: DatabaseSync) => void))[] = [
  `
  CREATE TABLE projects (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    color       TEXT NOT NULL,
    archived    INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX projects_name ON projects(name COLLATE NOCASE);

  CREATE TABLE entries (
    id           TEXT PRIMARY KEY,
    description  TEXT NOT NULL DEFAULT '',
    project_id   TEXT REFERENCES projects(id) ON DELETE SET NULL,
    start_at     INTEGER NOT NULL,
    end_at       INTEGER,
    billable     INTEGER NOT NULL DEFAULT 0,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    CHECK (end_at IS NULL OR end_at >= start_at)
  );
  CREATE INDEX entries_start ON entries(start_at);
  CREATE INDEX entries_project ON entries(project_id);
  -- At most one running timer: every running row has the same index key.
  CREATE UNIQUE INDEX entries_one_running ON entries((end_at IS NULL)) WHERE end_at IS NULL;
  `,
  // 2: private notes — on entries, and on one or more calendar days.
  `
  ALTER TABLE entries ADD COLUMN note TEXT NOT NULL DEFAULT '';

  CREATE TABLE notes (
    id          TEXT PRIMARY KEY,
    text        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE TABLE note_days (
    note_id  TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    day      TEXT NOT NULL, -- local calendar day, YYYY-MM-DD
    PRIMARY KEY (note_id, day)
  );
  CREATE INDEX note_days_day ON note_days(day);
  `,
  // 3: a time of day is optional — every entry has a day and a duration; start/end may be null.
  // SQLite can't relax NOT NULL in place, so the table is rebuilt. Existing rows get their local day.
  `
  CREATE TABLE entries_v3 (
    id           TEXT PRIMARY KEY,
    description  TEXT NOT NULL DEFAULT '',
    note         TEXT NOT NULL DEFAULT '',
    project_id   TEXT REFERENCES projects(id) ON DELETE SET NULL,
    day          TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    start_at     INTEGER,
    end_at       INTEGER,
    duration_ms  INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
    billable     INTEGER NOT NULL DEFAULT 0,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    CHECK (start_at IS NOT NULL OR end_at IS NULL),
    CHECK (end_at IS NULL OR end_at >= start_at)
  );
  INSERT INTO entries_v3 (id, description, note, project_id, day, start_at, end_at, duration_ms, billable, created_at, updated_at)
    SELECT id, description, note, project_id,
           date(start_at / 1000, 'unixepoch', 'localtime'),
           start_at, end_at, COALESCE(end_at - start_at, 0), billable, created_at, updated_at
    FROM entries;
  DROP TABLE entries;
  ALTER TABLE entries_v3 RENAME TO entries;
  CREATE INDEX entries_day ON entries(day);
  CREATE INDEX entries_start ON entries(start_at);
  CREATE INDEX entries_project ON entries(project_id);
  -- At most one running timer (a start without an end).
  CREATE UNIQUE INDEX entries_one_running ON entries((end_at IS NULL))
    WHERE end_at IS NULL AND start_at IS NOT NULL;
  `,
  // 4: locked entries can't be changed or deleted until unlocked.
  `
  ALTER TABLE entries ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
  `,
  // 5: hourly rates for monthly billing reports.
  `
  ALTER TABLE projects ADD COLUMN rate REAL;
  ALTER TABLE projects ADD COLUMN currency TEXT NOT NULL DEFAULT 'NOK';
  `,
  // 6: the change log (server/journal.ts), starting with what's already here.
  (db) => {
    db.exec(CHANGES_TABLE);
    backfillJournal(db);
  },
  // 7: subscribed calendars (server/calendars.ts). The feed address is a secret.
  `
  CREATE TABLE calendars (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    url         TEXT NOT NULL,              -- the feed's address; never sent to the browser
    color       TEXT NOT NULL,
    hidden      INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    fetched_at  INTEGER,                    -- last successful fetch
    feed        TEXT,                       -- the iCal text of that fetch
    error       TEXT                        -- why the last fetch failed; null when it worked
  );
  `,
  // 8: calendars imported from an .ics file (dropped or chosen), updated by importing a newer export.
  `
  ALTER TABLE calendars ADD COLUMN source TEXT NOT NULL DEFAULT 'url'; -- 'url' (subscribed) or 'file'
  ALTER TABLE calendars ADD COLUMN file_name TEXT; -- imported: the file's name
  ALTER TABLE calendars ADD COLUMN feed_name TEXT; -- imported: X-WR-CALNAME, to recognize a newer export
  `,
  // 9: a note can have a time of day on its days (minutes after midnight); null = the whole day.
  `
  ALTER TABLE notes ADD COLUMN start_min INTEGER CHECK (start_min BETWEEN 0 AND 1439);
  ALTER TABLE notes ADD COLUMN end_min INTEGER CHECK (end_min BETWEEN 1 AND 1440);
  `,
];

export type Db = DatabaseSync;

export function defaultDbPath(): string {
  return process.env.TIME_DB ?? resolve(process.cwd(), 'data/time.sqlite');
}

/** Opens (and migrates) a database; `backups` is where the copy before a migration goes. */
export function openDatabase(file: string = defaultDbPath(), backups = backupDir(file)): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  // A copy before migrations change an existing database (server/backup.ts).
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as {
    user_version: number;
  };
  if (file !== ':memory:' && version > 0 && version < MIGRATIONS.length)
    copyDatabase(db, join(backups, `time-before-v${version + 1}-${Date.now()}.sqlite`));
  migrate(db);
  return db;
}

/** Runs the migrations that haven't run yet (up to `target`, for tests). */
export function migrate(db: Db, target = MIGRATIONS.length): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let version = row.user_version; version < target; version++) {
    const migration = MIGRATIONS[version];
    transaction(db, () => {
      if (typeof migration === 'string') db.exec(migration);
      else migration(db);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
