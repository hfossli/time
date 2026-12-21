# 0001 — SQLite via `node:sqlite`, API in the same process as Vite

- Status: accepted (HTTP layer superseded by 0005 — Hono; one database per account since 0022, and on Cloudflare Durable Objects instead, 0023)
- Date: 2026-12-01

## Context

Time is a single-user app with no login. It needs durable, queryable storage that is trivial to back up
and needs no separate service. We want `pnpm dev` to be one command and one port.

## Decision

- Store data in one SQLite file (`data/time.sqlite`, override with `TIME_DB`) using Node's built-in
  `node:sqlite` (`DatabaseSync`). No native addon to compile, no ORM.
- Schema migrations are an append-only list in `server/db.ts`, versioned with `PRAGMA user_version`.
- WAL mode and foreign keys on. Integrity lives in the schema: `CHECK (end_at >= start_at)`, unique
  project names (case-insensitive), and a partial unique index allowing only one running timer.
- The API is a connect-style handler (`server/api.ts`). In development a Vite plugin mounts it in the dev
  server; in production `server/main.ts` serves `dist/` and the same handler with `node:http`.
- Node ≥ 24 runs the server TypeScript directly (type stripping), so the server has no build step.
- Bind to `127.0.0.1` by default because there is no authentication.

## Consequences

- Requires Node ≥ 24. `node:sqlite` is synchronous, which is fine for one user and keeps transactions simple.
- Vite restarts when server files change (they are dependencies of the config).
- Exposing the app on a network requires putting auth in front of it first.
