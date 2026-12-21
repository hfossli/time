/**
 * Copies of the databases on a computer, so a broken disk, a deleted file or a bad migration doesn't
 * take your hours with it. `VACUUM INTO` writes a consistent copy even while a database is in use.
 *
 * - One copy a day of each database (`<name>-YYYY-MM-DD.sqlite`: `accounts`, `time` for the first
 *   account's, an account id for the others), the last `KEEP_BACKUPS` of each kept.
 * - A copy before migrations change an existing database (`<name>-before-vN-….sqlite`, never removed).
 *
 * They go to `backups/` in the data folder, or `TIME_BACKUP_DIR` — point that at iCloud Drive or
 * Dropbox for a copy off the machine. `TIME_BACKUP=off` turns daily copies off. (On Cloudflare, Durable
 * Objects keep 30 days of point-in-time recovery instead.)
 */

import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Db } from './sql.ts';

export const KEEP_BACKUPS = 30;

export function backupDir(dbPath: string): string {
  return process.env.TIME_BACKUP_DIR ?? join(dirname(dbPath), 'backups');
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Writes a consistent copy of the database to `file` (which must not exist). */
export function copyDatabase(db: Db, file: string): void {
  mkdirSync(dirname(file), { recursive: true });
  db.prepare('VACUUM INTO ?').run(file);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Today's copy of the database called `name`, unless there already is one; then removes its oldest
 * daily copies beyond `keep`. Returns the new file, or null when today's copy existed.
 */
export function dailyBackup(
  db: Db,
  dir: string,
  today = new Date(),
  keep = KEEP_BACKUPS,
  name = 'time',
): string | null {
  const file = join(dir, `${name}-${dayKey(today)}.sqlite`);
  if (existsSync(file)) return null;
  copyDatabase(db, file);
  const daily = new RegExp(`^${escape(name)}-\\d{4}-\\d{2}-\\d{2}\\.sqlite$`);
  const copies = readdirSync(dir)
    .filter((f) => daily.test(f))
    .sort();
  for (const old of copies.slice(0, Math.max(0, copies.length - keep))) rmSync(join(dir, old));
  return file;
}

/**
 * A daily copy of every database now and then (checked hourly) while the server runs. `databases`
 * lists them by name when it's called. Returns a function to stop.
 */
export function scheduleBackups(dir: string, databases: () => [string, Db][]): () => void {
  if (process.env.TIME_BACKUP === 'off') return () => {};
  const run = () => {
    for (const [name, db] of databases())
      try {
        dailyBackup(db, dir, new Date(), KEEP_BACKUPS, name);
      } catch (error) {
        console.error(`Time: couldn't back up ${name} to ${dir}:`, error);
      }
  };
  run();
  const timer = setInterval(run, 60 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
