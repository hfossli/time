/**
 * Everything the server keeps: the Accounts database and one database per Account, opened on first
 * use and kept open. This is the seam for running on Cloudflare later: there, an Account's database
 * would be its own Durable Object, found by the Account's id.
 *
 * Files, in the data directory (the directory of `TIME_DB`, `data/` by default):
 *
 * - `accounts.sqlite` — Accounts and Sessions (`TIME_ACCOUNTS_DB` to put it elsewhere)
 * - `time.sqlite` — the first Account's data: what was there before accounts existed stays theirs
 * - `users/<id>/time.sqlite` — every other Account's data, with its daily copies in `backups/` next to it
 *
 * `TIME_DB=:memory:` keeps all of it in memory (e2e tests).
 */

import { mkdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import {
  type AccountRow,
  type AccountsDb,
  countAccounts,
  deleteAccount,
  openAccounts,
} from './accounts.ts';
import { backupDir, scheduleBackups } from './backup.ts';
import { type Db, defaultDbPath, openDatabase } from './db.ts';

export interface Store {
  accounts: AccountsDb;
  /** Whether anyone may create an Account (`TIME_SIGNUP=closed` turns it off after the first). */
  signupOpen: () => boolean;
  /** Where a new Account's data goes, relative to the data directory. */
  newDbFile: (accountId: string) => string;
  /** The Account's own database, opened (and migrated) on first use. */
  database: (account: AccountRow) => Db;
  /** Closes the Account's database and deletes its files (deleting the Account). */
  removeData: (account: AccountRow) => void;
  /** Deletes every Account and its data (e2e tests, `TIME_ALLOW_RESET=1`). */
  reset: () => void;
  close: () => void;
  /** For the console: where things are. */
  dataDir: string | null;
}

export interface StoreOptions {
  /** The first Account's database; its directory holds the rest. Default `TIME_DB` or data/time.sqlite. */
  dbPath?: string;
  accountsPath?: string;
  signup?: 'open' | 'closed';
}

export function openStore(options: StoreOptions = {}): Store {
  const dbPath = options.dbPath ?? defaultDbPath();
  const memory = dbPath === ':memory:';
  const dataDir = memory ? null : dirname(resolve(dbPath));
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const accountsPath =
    options.accountsPath ??
    process.env.TIME_ACCOUNTS_DB ??
    (dataDir ? join(dataDir, 'accounts.sqlite') : ':memory:');
  const accounts = openAccounts(accountsPath);
  const signup = options.signup ?? (process.env.TIME_SIGNUP === 'closed' ? 'closed' : 'open');
  const firstFile = basename(dbPath);

  const open = new Map<string, { db: Db; stopBackups: () => void }>();

  const location = (account: AccountRow) => {
    if (!dataDir) return { file: ':memory:', backups: '' };
    const file = resolve(dataDir, account.db_file);
    // The first Account keeps the backups it had; the others' go in a folder of their own.
    const backups =
      account.db_file === firstFile ? backupDir(file) : backupDir(file, `users/${account.id}`);
    return { file, backups };
  };

  const closeOne = (id: string) => {
    const opened = open.get(id);
    if (!opened) return;
    opened.stopBackups();
    opened.db.close();
    open.delete(id);
  };

  const store: Store = {
    accounts,
    dataDir,
    signupOpen: () => signup === 'open' || countAccounts(accounts) === 0,
    newDbFile: (id) =>
      countAccounts(accounts) === 0 ? firstFile : join('users', id, 'time.sqlite'),
    database(account) {
      const opened = open.get(account.id);
      if (opened) return opened.db;
      const { file, backups } = location(account);
      const db = openDatabase(file, backups);
      open.set(account.id, { db, stopBackups: scheduleBackups(db, file, backups) });
      return db;
    },
    removeData(account) {
      closeOne(account.id);
      deleteAccount(accounts, account.id);
      if (!dataDir) return;
      const { file } = location(account);
      for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
      // An Account's own folder (users/<id>/), copies and all. The first Account's backups stay.
      if (account.db_file !== firstFile) rmSync(dirname(file), { recursive: true, force: true });
    },
    reset() {
      const rows = accounts.prepare('SELECT * FROM accounts').all() as unknown as AccountRow[];
      for (const row of rows) store.removeData(row);
    },
    close() {
      for (const id of open.keys()) closeOne(id);
      accounts.close();
    },
  };
  return store;
}
