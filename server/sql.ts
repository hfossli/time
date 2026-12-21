/**
 * The SQLite database the server code runs on, whatever is underneath: `node:sqlite` on a computer
 * (server/db.ts) or a Durable Object's own SQLite storage on Cloudflare (worker/durable-db.ts). Both
 * are synchronous, so the same queries, transactions and migrations run on either.
 *
 * Statements take positional (`?`) or named (`:name`, with one object) parameters. Booleans are
 * stored as 0/1 by the callers.
 */

export interface Statement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): unknown;
}

export interface Db {
  prepare(sql: string): Statement;
  /** Runs one or more statements without parameters. */
  exec(sql: string): void;
  /** Runs `fn` as one transaction: all of its writes, or none when it throws. Don't nest. */
  transaction<T>(fn: () => T): T;
  /** How many migrations have run. */
  getVersion(): number;
  setVersion(version: number): void;
  close(): void;
}

/** A migration: SQL, or a function for data work. */
export type Migration = string | ((db: Db) => void);

/**
 * Runs the migrations that haven't run yet, up to `target` (for tests), each in a transaction with the
 * version bump. Migration lists are append-only: never edit one that has shipped — add a new one.
 */
export function migrate(db: Db, migrations: Migration[], target = migrations.length): void {
  for (let version = db.getVersion(); version < target; version++) {
    const migration = migrations[version];
    db.transaction(() => {
      if (typeof migration === 'string') db.exec(migration);
      else migration(db);
      db.setVersion(version + 1);
    });
  }
}
