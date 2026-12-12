/**
 * Accounts and Sessions, in their own small database (`accounts.sqlite`, next to the data).
 *
 * An Account is an email and a password; its tracked data lives in a database of its own
 * (`db_file`, opened by server/databases.ts), so one Account can never see another's.
 * A Session is a random token in an httpOnly cookie; only its SHA-256 is stored.
 */

import { DatabaseSync } from 'node:sqlite';
import type { Account } from '../shared/types.ts';
import { hashPassword, hashToken, randomToken, verifyPassword } from './password.ts';

export type AccountsDb = DatabaseSync;

/** How long a Session lasts without being used; using it extends it (sliding). */
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60_000;
/** A Session is extended at most once a day, not written on every request. */
const EXTEND_AFTER_MS = 24 * 60 * 60_000;

const MIGRATIONS = [
  `
  CREATE TABLE accounts (
    id             TEXT PRIMARY KEY,
    email          TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    db_file        TEXT NOT NULL,   -- the Account's database, relative to the data directory
    created_at     INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX accounts_email ON accounts(email COLLATE NOCASE);

  CREATE TABLE sessions (
    token_hash  TEXT PRIMARY KEY,   -- SHA-256 of the cookie's token
    account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
  CREATE INDEX sessions_account ON sessions(account_id);
  `,
];

export function openAccounts(file: string): AccountsDb {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as {
    user_version: number;
  };
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return db;
}

/** A refusal with the HTTP status it becomes (server/app.ts). */
export class AuthError extends Error {
  status: 400 | 401 | 403 | 404 | 409 | 429;
  constructor(status: AuthError['status'], message: string) {
    super(message);
    this.status = status;
  }
}

export interface AccountRow {
  id: string;
  email: string;
  password_hash: string;
  db_file: string;
  created_at: number;
}

export const toAccount = (row: AccountRow): Account => ({
  id: row.id,
  email: row.email,
  createdAt: row.created_at,
});

/** Emails compare case-insensitively and without surrounding space. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function countAccounts(db: AccountsDb): number {
  return (db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number }).n;
}

export function accountById(db: AccountsDb, id: string): AccountRow | undefined {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
}

const accountByEmail = (db: AccountsDb, email: string) =>
  db.prepare('SELECT * FROM accounts WHERE email = ? COLLATE NOCASE').get(normalizeEmail(email)) as
    | AccountRow
    | undefined;

export async function createAccount(
  db: AccountsDb,
  input: { id: string; email: string; password: string; dbFile: string },
  now = Date.now(),
): Promise<AccountRow> {
  const email = normalizeEmail(input.email);
  if (accountByEmail(db, email))
    throw new AuthError(409, 'There is already an account with that email');
  const passwordHash = await hashPassword(input.password);
  try {
    db.prepare(
      'INSERT INTO accounts (id, email, password_hash, db_file, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(input.id, email, passwordHash, input.dbFile, now);
  } catch {
    // Two sign-ups with the same email at once: the unique index refuses the second.
    throw new AuthError(409, 'There is already an account with that email');
  }
  return accountById(db, input.id)!;
}

/** A made-up hash to verify against when there's no such account, so both take as long. */
let decoy: Promise<string> | undefined;

/** The Account with this email and password, or null (the same answer for either being wrong). */
export async function authenticate(
  db: AccountsDb,
  email: string,
  password: string,
): Promise<AccountRow | null> {
  const row = accountByEmail(db, email);
  if (!row) {
    await verifyPassword(password, await (decoy ??= hashPassword('decoy')));
    return null;
  }
  return (await verifyPassword(password, row.password_hash)) ? row : null;
}

/** Checks the Account's current password (before changing the email or password, or deleting). */
export async function confirmPassword(
  db: AccountsDb,
  accountId: string,
  password: string,
): Promise<AccountRow> {
  const row = accountById(db, accountId);
  if (!row) throw new AuthError(401, 'Signed out');
  if (!(await verifyPassword(password, row.password_hash)))
    throw new AuthError(403, 'That’s not your current password');
  return row;
}

export function changeEmail(db: AccountsDb, accountId: string, email: string): void {
  const clash = accountByEmail(db, email);
  if (clash && clash.id !== accountId)
    throw new AuthError(409, 'There is already an account with that email');
  db.prepare('UPDATE accounts SET email = ? WHERE id = ?').run(normalizeEmail(email), accountId);
}

export async function changePassword(
  db: AccountsDb,
  accountId: string,
  password: string,
): Promise<void> {
  const hash = await hashPassword(password);
  db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(hash, accountId);
}

/** Removes the Account and its Sessions (its database is removed by the caller). */
export function deleteAccount(db: AccountsDb, accountId: string): void {
  db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
}

/** Starts a Session; returns the token for the cookie. */
export async function createSession(
  db: AccountsDb,
  accountId: string,
  now = Date.now(),
): Promise<string> {
  const token = randomToken();
  db.prepare(
    'INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  ).run(await hashToken(token), accountId, now, now + SESSION_MS);
  return token;
}

/** The Account a Session token belongs to, or null when it's unknown or expired. Extends it. */
export async function sessionAccount(
  db: AccountsDb,
  token: string,
  now = Date.now(),
): Promise<AccountRow | null> {
  const hash = await hashToken(token);
  const session = db
    .prepare('SELECT account_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(hash) as { account_id: string; expires_at: number } | undefined;
  if (!session) return null;
  if (session.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  if (session.expires_at - now < SESSION_MS - EXTEND_AFTER_MS)
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(
      now + SESSION_MS,
      hash,
    );
  return accountById(db, session.account_id) ?? null;
}

export async function endSession(db: AccountsDb, token: string): Promise<void> {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(await hashToken(token));
}

/** Signs the Account out everywhere but this Session. Returns how many Sessions ended. */
export async function endOtherSessions(
  db: AccountsDb,
  accountId: string,
  token: string,
): Promise<number> {
  const result = db
    .prepare('DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?')
    .run(accountId, await hashToken(token));
  return Number(result.changes);
}

/** Sessions of the Account that haven't expired (this one included). */
export function countSessions(db: AccountsDb, accountId: string, now = Date.now()): number {
  return (
    db
      .prepare('SELECT count(*) AS n FROM sessions WHERE account_id = ? AND expires_at > ?')
      .get(accountId, now) as { n: number }
  ).n;
}

/**
 * Slows down password guessing: after `max` wrong passwords for an email (or from an address)
 * within `windowMs`, sign-in for it is refused until the window has passed.
 */
export class Throttle {
  #failures = new Map<string, { count: number; since: number }>();
  max: number;
  windowMs: number;
  constructor(max = 10, windowMs = 15 * 60_000) {
    this.max = max;
    this.windowMs = windowMs;
  }

  /** Throws when `key` has failed too often lately. */
  check(key: string, now = Date.now()): void {
    const f = this.#failures.get(key);
    if (!f) return;
    if (now - f.since > this.windowMs) this.#failures.delete(key);
    else if (f.count >= this.max)
      throw new AuthError(429, 'Too many attempts. Wait a few minutes and try again.');
  }

  fail(key: string, now = Date.now()): void {
    const f = this.#failures.get(key);
    if (!f || now - f.since > this.windowMs) this.#failures.set(key, { count: 1, since: now });
    else f.count++;
  }

  succeed(key: string): void {
    this.#failures.delete(key);
  }
}
