/**
 * The `Db` of server/sql.ts over a Durable Object's own SQLite storage (`ctx.storage.sql`), which is
 * synchronous like node:sqlite. Differences it smooths over:
 *
 * - Only `?` parameters: named ones (`:id`, given as one object) are turned into `?` in order.
 * - No BEGIN/COMMIT: transactions are `storage.transactionSync`.
 * - The migration count is kept in a table, `_time_meta`, instead of `PRAGMA user_version`.
 */

import type { Db, Statement } from '../server/sql.ts';

/**
 * `:name` parameters as `?`, and the names in the order they appear (null when there are none).
 * Quoted text, quoted names and comments are left alone.
 */
export function positional(sql: string): { text: string; names: string[] | null } {
  const names: string[] = [];
  let text = '';
  for (let i = 0; i < sql.length;) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === ch && sql[j + 1] !== ch)) j += sql[j] === ch ? 2 : 1;
      text += sql.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      const j = end === -1 ? sql.length : end;
      text += sql.slice(i, j);
      i = j;
    } else if (ch === ':' && /[A-Za-z_]/.test(sql[i + 1] ?? '')) {
      let j = i + 1;
      while (j < sql.length && /\w/.test(sql[j])) j++;
      names.push(sql.slice(i + 1, j));
      text += '?';
      i = j;
    } else {
      text += ch;
      i++;
    }
  }
  return { text, names: names.length ? names : null };
}

/**
 * SQL without its `--` comments (quoted text kept): a Durable Object refuses a script that ends in
 * a comment after its last statement, as some migrations do.
 */
export function withoutComments(sql: string): string {
  let out = '';
  for (let i = 0; i < sql.length;) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === ch && sql[j + 1] !== ch)) j += sql[j] === ch ? 2 : 1;
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

/** SQLite has no booleans or undefined. */
const value = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export class DurableDb implements Db {
  readonly storage: DurableObjectStorage;

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
  }

  prepare(sql: string): Statement {
    const { text, names } = positional(sql);
    const run = (params: unknown[]) => {
      const values = names ? names.map((n) => (params[0] as Record<string, unknown>)[n]) : params;
      return this.storage.sql.exec(text, ...values.map(value));
    };
    return {
      all: (...params) => run(params).toArray(),
      get: (...params) => run(params).toArray()[0],
      run: (...params) => {
        const cursor = run(params);
        cursor.toArray();
        return { changes: cursor.rowsWritten };
      },
    };
  }

  exec(sql: string): void {
    this.storage.sql.exec(withoutComments(sql));
  }

  transaction<T>(fn: () => T): T {
    return this.storage.transactionSync(fn);
  }

  getVersion(): number {
    this.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS _time_meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL)',
    );
    const row = this.storage.sql
      .exec<{ value: number }>("SELECT value FROM _time_meta WHERE key = 'version'")
      .toArray()[0];
    return row?.value ?? 0;
  }

  setVersion(version: number): void {
    this.storage.sql.exec(
      "INSERT INTO _time_meta (key, value) VALUES ('version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      version,
    );
  }

  close(): void {}
}
