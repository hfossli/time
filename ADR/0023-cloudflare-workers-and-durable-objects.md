# 0023 — On Cloudflare: a Worker, Durable Objects with SQLite, deployed by CI

- Status: accepted
- Date: 2026-12-21

## Context

Time should be online at time.freiste.com (the freiste.com zone is on Cloudflare) and deploy itself
when `main` changes, while still running on a computer with `pnpm dev` / `pnpm start` (ADR 0001).

## Decision

- **A Worker** (`worker/index.ts`, `wrangler.jsonc`) on the custom domain `time.freiste.com`
  (workers.dev and preview URLs off). The built client (`dist/`) is static assets with the SPA
  fallback; only `/api/*` runs the Worker (`run_worker_first`).
- **Durable Objects with SQLite storage** rather than D1: their SQL API is synchronous like
  `node:sqlite`, so `server/` runs unchanged through `Db` (ADR 0022), with real transactions
  (`transactionSync`). `AccountsObject` (one, named `accounts`, placed in western Europe) holds
  accounts; `TimeObject` (one per account, named by its id) holds that account's hours and serves
  the same `dataRoutes` as Node. The Worker signs requests in — calling the accounts object over RPC,
  with errors returned as values so validation messages survive — and passes the rest to the
  account's object. Durable Objects keep 30 days of point-in-time recovery in place of the daily
  file backups.
- What differs from Node is handled in `worker/durable-db.ts`: named parameters become `?`, SQL
  comments are removed from scripts (a script ending in a comment is refused), and the migration
  count is a `_time_meta` row instead of `PRAGMA user_version`. Workers run on UTC, so the browser
  sends its time zone with calendar requests (`tz`), which decides the days and floating times.
- **CI** (`.github/workflows/ci.yml`): every push and pull request runs `pnpm check` and `pnpm e2e`;
  a push to `main` that passes is deployed with `wrangler deploy` (secrets `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`) and checked at `/api/health`.
- `pnpm e2e:worker` runs the whole e2e suite against `wrangler dev` (workerd with local Durable
  Objects), so the Worker path is tested like the Node one.

## Consequences

One codebase for both hosts; a change to `server/` is a change to both. The accounts object is a
single point every sign-in goes through (fine at this size; sessions could be cached in the Worker
later). Schema migrations run when each object first wakes up after a deploy, so they must stay
append-only and quick. A Worker deploy is live in seconds; rolling back is `wrangler rollback`.
