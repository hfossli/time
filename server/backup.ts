/**
 * Copies of the database, so a broken disk, a deleted file or a bad migration doesn't take your hours
 * with it. `VACUUM INTO` writes a consistent copy even while the database is in use.
 *
 * - One copy a day (`time-YYYY-MM-DD.sqlite`), the last `KEEP_BACKUPS` kept.
 * - A copy before migrations change an existing database (`time-before-vN-….sqlite`, never removed).
 *
 * They go to `backups/` next to the database, or `TIME_BACKUP_DIR` — point that at iCloud Drive or
 * Dropbox for a copy off the machine. `TIME_BACKUP=off` turns daily copies off.
 */

import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export const KEEP_BACKUPS = 30;
const DAILY = /^time-\d{4}-\d{2}-\d{2}\.sqlite$/;

/**
 * Where a database's copies go. `folder` keeps the copies of an Account's own database apart from the
 * others' when they all go to `TIME_BACKUP_DIR` (server/databases.ts).
 */
export function backupDir(dbPath: string, folder?: string): string {
  const shared = process.env.TIME_BACKUP_DIR;
  if (shared) return folder ? join(shared, folder) : shared;
  return join(dirname(dbPath), 'backups');
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Writes a consistent copy of the database to `file` (which must not exist). */
export function copyDatabase(db: DatabaseSync, file: string): void {
  mkdirSync(dirname(file), { recursive: true });
  db.prepare('VACUUM INTO ?').run(file);
}

/**
 * Today's copy, unless there already is one; then removes the oldest daily copies beyond `keep`.
 * Returns the new file, or null when today's copy existed.
 */
export function dailyBackup(
  db: DatabaseSync,
  dir: string,
  today = new Date(),
  keep = KEEP_BACKUPS,
): string | null {
  const file = join(dir, `time-${dayKey(today)}.sqlite`);
  if (existsSync(file)) return null;
  copyDatabase(db, file);
  const daily = readdirSync(dir)
    .filter((f) => DAILY.test(f))
    .sort();
  for (const old of daily.slice(0, Math.max(0, daily.length - keep))) rmSync(join(dir, old));
  return file;
}

/** A daily copy now and then (checked hourly) while the server runs. Returns a function to stop. */
export function scheduleBackups(
  db: DatabaseSync,
  dbPath: string,
  dir = backupDir(dbPath),
): () => void {
  if (dbPath === ':memory:' || process.env.TIME_BACKUP === 'off') return () => {};
  const run = () => {
    try {
      dailyBackup(db, dir);
    } catch (error) {
      console.error(`Time: couldn't back up the database to ${dir}:`, error);
    }
  };
  run();
  const timer = setInterval(run, 60 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
