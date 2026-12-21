/**
 * Accounts: who can sign in, how (codes sent by email, passkeys) and on which browsers (sessions). One
 * accounts database for everyone — data/accounts.sqlite on a computer, the Accounts Durable Object on
 * Cloudflare — while each account's hours are in a time database of its own (server/migrations.ts).
 *
 * Everything here is synchronous SQL. Hashing (codes, session tokens) happens in the caller
 * (server/auth.ts).
 */

import type { Account, Passkey } from '../shared/types.ts';
import { ValidationError } from './errors.ts';
import type { Db, Migration } from './sql.ts';

export const ACCOUNTS_MIGRATIONS: Migration[] = [
  `
  CREATE TABLE users (
    id          TEXT PRIMARY KEY,
    email       TEXT NOT NULL,       -- lower case
    password    TEXT,                -- server/password.ts; null: signs in with passkeys only
    created_at  INTEGER NOT NULL,
    data        TEXT                 -- on a computer: the time database, relative to the data folder
  );
  CREATE UNIQUE INDEX users_email ON users(email);

  CREATE TABLE sessions (
    id          TEXT PRIMARY KEY,    -- SHA-256 of the cookie's token, never the token itself
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    agent       TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    seen_at     INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE passkeys (
    id          TEXT PRIMARY KEY,    -- the credential's id (base64url)
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    public_key  TEXT NOT NULL,       -- COSE key, base64url
    counter     INTEGER NOT NULL DEFAULT 0,
    transports  TEXT NOT NULL DEFAULT '',
    name        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    used_at     INTEGER
  );
  CREATE INDEX passkeys_user ON passkeys(user_id);

  -- A passkey ceremony in progress; the browser holds the id in a cookie.
  CREATE TABLE challenges (
    id          TEXT PRIMARY KEY,
    purpose     TEXT NOT NULL,       -- 'login' | 'add' (a passkey to user_id) | 'signup' (email, user_id)
    challenge   TEXT NOT NULL,
    user_id     TEXT,
    email       TEXT,
    expires_at  INTEGER NOT NULL
  );

  -- Wrong passwords, to slow down guessing.
  CREATE TABLE failed_logins (
    email  TEXT NOT NULL,
    at     INTEGER NOT NULL
  );
  CREATE INDEX failed_logins_email ON failed_logins(email, at);
  `,
  // No more passwords: a code and a link sent by email, or a passkey. failed_logins now counts wrong codes.
  `
  ALTER TABLE users DROP COLUMN password;
  DELETE FROM challenges WHERE purpose = 'signup';

  -- A sign-in code sent by email, with its link. Works once, until expires_at.
  CREATE TABLE email_codes (
    id          TEXT PRIMARY KEY,    -- SHA-256 of the link's token
    email       TEXT NOT NULL,       -- lower case; there may be no account with it yet
    code        TEXT NOT NULL,       -- SHA-256 of the email and the code
    ip          TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
  CREATE INDEX email_codes_email ON email_codes(email);
  CREATE INDEX email_codes_ip ON email_codes(ip);
  `,
];

const DAY = 24 * 60 * 60_000;
/** A session lasts this long after it was last used. */
export const SESSION_MS = 90 * DAY;
/** A passkey ceremony must finish within this time. */
export const CHALLENGE_MS = 5 * 60_000;
/** A code sent by email (and its link) works for this long. */
export const CODE_MS = 15 * 60_000;
/** At most this many codes that still work, per email and per sender's IP address. */
export const MAX_CODES = 5;
export const MAX_CODES_PER_IP = 20;
/** More wrong codes than this for one email within `FAILURE_WINDOW_MS` pause signing in. */
export const MAX_FAILURES = 10;
export const FAILURE_WINDOW_MS = 15 * 60_000;

export interface User {
  id: string;
  email: string;
  createdAt: number;
}

export interface StoredPasskey {
  id: string;
  userId: string;
  publicKey: string;
  counter: number;
  transports: string[];
}

export type ChallengePurpose = 'login' | 'add';

export interface Challenge {
  purpose: ChallengePurpose;
  challenge: string;
  userId: string | null;
  email: string | null;
}

interface UserRow {
  id: string;
  email: string;
  created_at: number;
  data: string | null;
}

interface PasskeyRow {
  id: string;
  user_id: string;
  public_key: string;
  counter: number;
  transports: string;
  name: string;
  created_at: number;
  used_at: number | null;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const toUser = (r: UserRow): User => ({ id: r.id, email: r.email, createdAt: r.created_at });
const toPasskey = (r: PasskeyRow): Passkey => ({
  id: r.id,
  name: r.name,
  createdAt: r.created_at,
  usedAt: r.used_at,
});
const toStored = (r: PasskeyRow): StoredPasskey => ({
  id: r.id,
  userId: r.user_id,
  publicKey: r.public_key,
  counter: r.counter,
  transports: r.transports ? r.transports.split(',') : [],
});

export class Accounts {
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  private row(id: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n;
  }

  /** The account as its owner sees it, or null when there's no such user. */
  account(userId: string): Account | null {
    const row = this.row(userId);
    if (!row) return null;
    const passkeys = this.db
      .prepare('SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at')
      .all(userId) as PasskeyRow[];
    return { ...toUser(row), passkeys: passkeys.map(toPasskey) };
  }

  userByEmail(email: string): User | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(normalizeEmail(email)) as UserRow | undefined;
    return row ? toUser(row) : null;
  }

  /** A new account. `data` says where its time database is, on a computer. */
  createUser(input: { id?: string; email: string; data?: string | null }, now = Date.now()): User {
    const email = normalizeEmail(input.email);
    if (this.userByEmail(email))
      throw new ValidationError('There’s already an account with that email — sign in instead');
    const id = input.id ?? crypto.randomUUID();
    this.db
      .prepare('INSERT INTO users (id, email, created_at, data) VALUES (?, ?, ?, ?)')
      .run(id, email, now, input.data ?? null);
    return toUser(this.row(id)!);
  }

  /** Where the account's time database is (on a computer), or null. */
  dataOf(userId: string): string | null {
    return this.row(userId)?.data ?? null;
  }

  setData(userId: string, data: string): void {
    this.db.prepare('UPDATE users SET data = ? WHERE id = ?').run(data, userId);
  }

  /** Removes the account with its sessions and passkeys (its hours are the caller's to remove). */
  deleteUser(userId: string): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  // ——— Sessions —————————————————————————————————————————————————————

  /** Starts a session; `id` is the hash of the token in the browser's cookie. Returns when it ends. */
  createSession(id: string, userId: string, agent: string, now = Date.now()): number {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    const expiresAt = now + SESSION_MS;
    this.db
      .prepare(
        'INSERT INTO sessions (id, user_id, agent, created_at, seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, userId, agent.slice(0, 300), now, now, expiresAt);
    return expiresAt;
  }

  /**
   * The user of a session that hasn't ended. A session in use is extended (at most once a day);
   * `renewed` then says the cookie should be sent again with the new end.
   */
  session(
    id: string,
    now = Date.now(),
  ): { user: User; expiresAt: number; renewed: boolean } | null {
    const row = this.db
      .prepare(
        `SELECT s.seen_at, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.expires_at > ?`,
      )
      .get(id, now) as (UserRow & { seen_at: number; expires_at: number }) | undefined;
    if (!row) return null;
    if (now - row.seen_at < DAY)
      return { user: toUser(row), expiresAt: row.expires_at, renewed: false };
    const expiresAt = now + SESSION_MS;
    this.db
      .prepare('UPDATE sessions SET seen_at = ?, expires_at = ? WHERE id = ?')
      .run(now, expiresAt, id);
    return { user: toUser(row), expiresAt, renewed: true };
  }

  deleteSession(id: string): void {
    this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
  }

  /** Signs the account out everywhere but `keep`. */
  deleteOtherSessions(userId: string, keep: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keep);
  }

  // ——— Passkeys —————————————————————————————————————————————————————

  passkey(id: string): StoredPasskey | null {
    const row = this.db.prepare('SELECT * FROM passkeys WHERE id = ?').get(id) as
      | PasskeyRow
      | undefined;
    return row ? toStored(row) : null;
  }

  passkeysOf(userId: string): StoredPasskey[] {
    const rows = this.db.prepare('SELECT * FROM passkeys WHERE user_id = ?').all(userId);
    return (rows as PasskeyRow[]).map(toStored);
  }

  addPasskey(
    userId: string,
    p: { id: string; publicKey: string; counter: number; transports: string[]; name: string },
    now = Date.now(),
  ): Passkey {
    if (this.passkey(p.id)) throw new ValidationError('That passkey is already added');
    this.db
      .prepare(
        `INSERT INTO passkeys (id, user_id, public_key, counter, transports, name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(p.id, userId, p.publicKey, p.counter, p.transports.join(','), p.name.slice(0, 100), now);
    return toPasskey(
      this.db.prepare('SELECT * FROM passkeys WHERE id = ?').get(p.id) as PasskeyRow,
    );
  }

  /** After signing in with a passkey: its new signature counter and when it was used. */
  usePasskey(id: string, counter: number, now = Date.now()): void {
    this.db
      .prepare('UPDATE passkeys SET counter = ?, used_at = ? WHERE id = ?')
      .run(counter, now, id);
  }

  renamePasskey(userId: string, id: string, name: string): void {
    this.db
      .prepare('UPDATE passkeys SET name = ? WHERE id = ? AND user_id = ?')
      .run(name.slice(0, 100), id, userId);
  }

  /** Removes a passkey (a code by email still signs in). */
  deletePasskey(userId: string, id: string): void {
    if (!this.passkeysOf(userId).some((k) => k.id === id))
      throw new ValidationError('No such passkey');
    this.db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(id, userId);
  }

  // ——— Passkey ceremonies ——————————————————————————————————————————————

  saveChallenge(id: string, c: Challenge, now = Date.now()): void {
    this.db.prepare('DELETE FROM challenges WHERE expires_at <= ?').run(now);
    this.db
      .prepare(
        'INSERT INTO challenges (id, purpose, challenge, user_id, email, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, c.purpose, c.challenge, c.userId, c.email, now + CHALLENGE_MS);
  }

  /** The challenge of a ceremony, once: it's removed, and null when it ended or is for something else. */
  takeChallenge(id: string, purpose: ChallengePurpose, now = Date.now()): Challenge | null {
    const row = this.db.prepare('SELECT * FROM challenges WHERE id = ?').get(id) as
      | {
          purpose: ChallengePurpose;
          challenge: string;
          user_id: string | null;
          email: string | null;
          expires_at: number;
        }
      | undefined;
    if (!row) return null;
    this.db.prepare('DELETE FROM challenges WHERE id = ?').run(id);
    if (row.expires_at <= now || row.purpose !== purpose) return null;
    return {
      purpose: row.purpose,
      challenge: row.challenge,
      userId: row.user_id,
      email: row.email,
    };
  }

  // ——— Codes sent by email ——————————————————————————————————————————————

  /** A code just sent: `id` is the hash of its link's token, `code` the hash of the email and code. */
  saveEmailCode(
    c: { id: string; email: string; code: string; ip: string },
    now = Date.now(),
  ): void {
    this.db.prepare('DELETE FROM email_codes WHERE expires_at <= ?').run(now);
    this.db
      .prepare(
        'INSERT INTO email_codes (id, email, code, ip, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(c.id, normalizeEmail(c.email), c.code, c.ip, now, now + CODE_MS);
  }

  /** Codes that still work, sent to this email and asked for from this IP address. */
  codesSent(email: string, ip: string, now = Date.now()): { email: number; ip: number } {
    const count = (column: 'email' | 'ip', value: string) =>
      (
        this.db
          .prepare(`SELECT count(*) AS n FROM email_codes WHERE ${column} = ? AND expires_at > ?`)
          .get(value, now) as { n: number }
      ).n;
    return { email: count('email', normalizeEmail(email)), ip: ip ? count('ip', ip) : 0 };
  }

  /** Whether `code` (its hash) is one that works for this email. Using one ends all of the email's codes. */
  takeEmailCode(email: string, code: string, now = Date.now()): boolean {
    const found = this.db
      .prepare('SELECT 1 FROM email_codes WHERE email = ? AND code = ? AND expires_at > ?')
      .get(normalizeEmail(email), code, now);
    if (found)
      this.db.prepare('DELETE FROM email_codes WHERE email = ?').run(normalizeEmail(email));
    return found !== undefined;
  }

  /** The email a sign-in link (its token's hash) was sent to, while it works — once. */
  takeEmailLink(id: string, now = Date.now()): string | null {
    const row = this.db
      .prepare('SELECT email FROM email_codes WHERE id = ? AND expires_at > ?')
      .get(id, now) as { email: string } | undefined;
    if (row) this.db.prepare('DELETE FROM email_codes WHERE email = ?').run(row.email);
    return row?.email ?? null;
  }

  // ——— Guessing ———————————————————————————————————————————————————————

  /** Wrong codes for this email within the window. */
  recentFailures(email: string, now = Date.now()): number {
    const row = this.db
      .prepare('SELECT count(*) AS n FROM failed_logins WHERE email = ? AND at > ?')
      .get(normalizeEmail(email), now - FAILURE_WINDOW_MS) as { n: number };
    return row.n;
  }

  recordFailure(email: string, now = Date.now()): void {
    this.db.prepare('DELETE FROM failed_logins WHERE at <= ?').run(now - FAILURE_WINDOW_MS);
    this.db
      .prepare('INSERT INTO failed_logins (email, at) VALUES (?, ?)')
      .run(normalizeEmail(email), now);
  }

  clearFailures(email: string): void {
    this.db.prepare('DELETE FROM failed_logins WHERE email = ?').run(normalizeEmail(email));
  }
}

/** The methods of `Accounts`, possibly over RPC (the Accounts Durable Object): every result may be a promise. */
export type AccountStore = {
  [
    K in keyof Accounts as Accounts[K] extends (...args: never[]) => unknown ? K : never
  ]: Accounts[K] extends (...args: infer A) => infer R ? (...args: A) => R | Promise<R> : never;
};
