/**
 * Time on a computer (Node): accounts and hours in SQLite files in the data folder — `TIME_DATA`,
 * default `./data`:
 *
 * - `accounts.sqlite`: accounts, passkeys, sessions and sign-in codes (server/accounts.ts).
 * - `time.sqlite`: the hours from before there were accounts. The first account made gets them.
 * - `users/<account id>.sqlite`: every other account's hours.
 * - `backups/`: daily copies of all of them (server/backup.ts).
 *
 * `TIME_DATA=:memory:` keeps everything in memory (e2e tests). Used by the Vite plugin (`pnpm dev`)
 * and server/main.ts (`pnpm start`). There's no email on a computer: sign-in codes are printed in the
 * terminal (`TIME_TEST_MAIL=1` keeps them for the e2e tests instead).
 */

import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { ACCOUNTS_MIGRATIONS, Accounts, type User } from './accounts.ts';
import { createApp } from './app.ts';
import { scheduleBackups } from './backup.ts';
import { type NodeDb, openSqlite } from './db.ts';
import { outbox, printMail } from './mail.ts';
import { TIME_MIGRATIONS } from './migrations.ts';

/** The time database from before accounts, relative to the data folder. */
export const LEGACY_DATA = 'time.sqlite';

export function dataDir(): string {
  return process.env.TIME_DATA ?? resolve(process.cwd(), 'data');
}

/** Accounts on a computer: each new account gets a time database file of its own. */
export class LocalAccounts extends Accounts {
  readonly dir: string | null;

  constructor(db: NodeDb, dir: string | null) {
    super(db);
    this.dir = dir;
  }

  /** The hours from before accounts are still waiting for an account. */
  existingData(): boolean {
    return this.dir !== null && this.count() === 0 && existsSync(join(this.dir, LEGACY_DATA));
  }

  override createUser(
    input: { id?: string; email: string; data?: string | null },
    now = Date.now(),
  ): User {
    const id = input.id ?? crypto.randomUUID();
    const data = input.data ?? (this.existingData() ? LEGACY_DATA : `users/${id}.sqlite`);
    return super.createUser({ ...input, id, data }, now);
  }

  /** Every account's time database file. */
  files(): { id: string; data: string }[] {
    return this.db.prepare('SELECT id, data FROM users WHERE data IS NOT NULL').all() as {
      id: string;
      data: string;
    }[];
  }
}

export interface LocalStore {
  accounts: LocalAccounts;
  /** The time database of an account, opened (and migrated) on first use. */
  dbOf(userId: string): NodeDb;
  /**
   * Puts a deleted account's time database away: closed and moved to the backups folder as
   * `deleted-<name>-<time>.sqlite`, never erased (it may hold the hours from before accounts).
   */
  deleteData(userId: string): void;
  close(): void;
}

export function openLocal(dir = dataDir()): LocalStore {
  const memory = dir === ':memory:';
  const backups = memory ? '' : (process.env.TIME_BACKUP_DIR ?? join(dir, 'backups'));
  const open = (file: string, migrations = TIME_MIGRATIONS) =>
    openSqlite(memory ? ':memory:' : join(dir, file), migrations, backups);
  const accounts = new LocalAccounts(
    open('accounts.sqlite', ACCOUNTS_MIGRATIONS),
    memory ? null : dir,
  );
  const dbs = new Map<string, NodeDb>();
  const dbOf = (userId: string) => {
    let db = dbs.get(userId);
    if (!db) {
      const file = accounts.dataOf(userId);
      if (!file) throw new Error(`No time database for account ${userId}`);
      db = open(file);
      dbs.set(userId, db);
    }
    return db;
  };
  const stopBackups = memory
    ? () => {}
    : scheduleBackups(backups, () => [
        ['accounts', accounts.db],
        ...accounts
          .files()
          .map(
            ({ id, data }) =>
              [basename(data).replace(/\.sqlite$/, ''), dbOf(id)] as [string, NodeDb],
          ),
      ]);
  const deleteData = (userId: string) => {
    dbs.get(userId)?.close();
    dbs.delete(userId);
    const file = accounts.dataOf(userId);
    if (memory || !file) return;
    mkdirSync(backups, { recursive: true });
    const name = `deleted-${basename(file).replace(/\.sqlite$/, '')}-${Date.now()}.sqlite`;
    for (const suffix of ['', '-wal', '-shm'])
      if (existsSync(join(dir, file + suffix)))
        renameSync(join(dir, file + suffix), join(backups, name + suffix));
  };
  return {
    accounts,
    dbOf,
    deleteData,
    close() {
      stopBackups();
      for (const db of dbs.values()) db.close();
      accounts.db.close();
    },
  };
}

/** The API with accounts and hours from the data folder, configured from the environment. */
export function createLocalApp(dir = dataDir()) {
  const store = openLocal(dir);
  const app = createApp({
    accounts: store.accounts,
    dbOf: store.dbOf,
    auth: {
      signup: process.env.TIME_SIGNUP !== 'closed',
      existingData: () => store.accounts.existingData(),
      origin: process.env.TIME_ORIGIN,
      deleteData: store.deleteData,
      mailer: process.env.TIME_TEST_MAIL === '1' ? outbox() : printMail,
    },
    allowReset: process.env.TIME_ALLOW_RESET === '1',
  });
  return { app, store, close: () => store.close() };
}
