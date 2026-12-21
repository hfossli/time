/**
 * SQLite on a computer, with `node:sqlite`: the `Db` of server/sql.ts over a database file (or
 * `:memory:`). `PRAGMA user_version` counts the migrations that have run. Cloudflare's counterpart is
 * worker/durable-db.ts.
 */

import { mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupDir, copyDatabase } from './backup.ts';
import { TIME_MIGRATIONS } from './migrations.ts';
import { type Db, type Migration, migrate as runMigrations, type Statement } from './sql.ts';

export type { Db } from './sql.ts';

export class NodeDb implements Db {
  readonly raw: DatabaseSync;

  constructor(raw: DatabaseSync) {
    this.raw = raw;
  }

  prepare(sql: string): Statement {
    return this.raw.prepare(sql) as unknown as Statement;
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    }
  }

  getVersion(): number {
    return (this.raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  }

  setVersion(version: number): void {
    this.raw.exec(`PRAGMA user_version = ${Math.trunc(version)}`);
  }

  close(): void {
    if (this.raw.isOpen) this.raw.close();
  }
}

/**
 * Opens (creating) a database file and runs its migrations. An existing file is copied to the
 * backups folder first when migrations are about to change it (server/backup.ts), as
 * `<name>-before-v<N>-<time>.sqlite`.
 */
export function openSqlite(
  file: string,
  migrations: Migration[],
  backups = backupDir(file),
): NodeDb {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new NodeDb(new DatabaseSync(file));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const version = db.getVersion();
  if (file !== ':memory:' && version > 0 && version < migrations.length) {
    const name = basename(file).replace(/\.sqlite$/, '');
    copyDatabase(db, join(backups, `${name}-before-v${version + 1}-${Date.now()}.sqlite`));
  }
  runMigrations(db, migrations);
  return db;
}

/** Opens a time database (one account's projects, entries, notes, change log and calendars). */
export function openDatabase(file: string): NodeDb {
  return openSqlite(file, TIME_MIGRATIONS);
}

/** Runs a time database's migrations up to `target` (for tests of a migration). */
export function migrate(db: Db, target = TIME_MIGRATIONS.length): void {
  runMigrations(db, TIME_MIGRATIONS, target);
}
