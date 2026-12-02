# 0005 — Hono with zod validation and a typed RPC client

- Status: accepted (replaces the hand-written router, body parsing and static serving from 0001)
- Date: 2026-12-01

## Context

The first server was hand-rolled on `node:http`: a `switch` on method + path, manual JSON body reading
with size limits, manual validation functions, and a hand-written static file server. The client had its
own untyped `fetch` wrapper. That's a lot of code that isn't about time tracking.

## Decision

- **Hono** for routing, errors and responses (`server/app.ts`, `basePath('/api')`, `onError`, `notFound`).
- **zod** schemas (`server/schema.ts`) with `@hono/zod-validator` for request validation; a failed
  validation or a constraint violation is `422 { error: "<path>: <message>" }`. `POST /api/change`
  requires `Content-Type: application/json` (Hono's JSON validator would otherwise read the body as `{}`
  and apply an empty change).
- **@hono/node-server**: `serve` + `serveStatic` in production; `getRequestListener` (with
  `overrideGlobalObjects: false`) to mount the same app inside Vite's dev server.
- **hono/client** in the browser (`src/store/api.ts`): `hc<AppType>('/')` gives typed calls from the
  route definitions. Only types cross the boundary.

SQLite access stays plain `node:sqlite` in `server/repo.ts` (ADR 0001).

## Consequences

- Adding an endpoint = one chained route in `server/app.ts`; the client sees it typed immediately.
- The app is a standard fetch handler, so it could run on other runtimes if storage were swapped.
