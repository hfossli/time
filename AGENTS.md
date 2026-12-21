# TIME

"Time" is a time tracking app. Everyone signs in (a passkey, or a code by email) and has hours of their
own. It runs on a computer (Node + SQLite files) and on Cloudflare at https://time.freiste.com (a Worker

- Durable Objects), with the same server code.

## Where things are

| Path                                                    | What                                                                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `shared/types.ts`                                       | Domain + wire types (`Entry`, `Project`, `Note`, `Change`) shared by server and client                     |
| `server/app.ts`                                         | The Hono API (`/api/*`); exports `AppType` for the typed client                                            |
| `server/schema.ts`                                      | zod request schemas (validation lives here)                                                                |
| `server/repo.ts`                                        | SQL: snapshot/list queries and the atomic `applyChange`                                                    |
| `server/sql.ts`, `server/db.ts`                         | `Db`: the SQLite interface all server code uses, and its `node:sqlite` version; `migrate`                  |
| `server/migrations.ts`                                  | The schema of a time database (one per account), append-only                                               |
| `server/accounts.ts`, `server/auth.ts`                  | Accounts, sessions, passkeys, codes (SQL), and the `/api/auth` routes (codes, SimpleWebAuthn, cookies)     |
| `server/mail.ts`, `server/tokens.ts`                    | The sign-in email (`Mailer`: Email Service, the terminal, the e2e outbox); codes, tokens, SHA-256          |
| `server/local.ts`                                       | On a computer: the data folder (accounts.sqlite, a time database per account), `createLocalApp`            |
| `server/transfer.ts`                                    | Export an account as JSON / import it into an empty account                                                |
| `worker/`, `wrangler.jsonc`                             | Cloudflare: the Worker, the Durable Objects (`AccountsObject`, `TimeObject`), `Db` over their storage      |
| `.github/workflows/ci.yml`                              | Checks and e2e on every push/PR; deploys `main` to Cloudflare                                              |
| `server/vite-plugin.ts`                                 | Mounts the Hono app inside the Vite dev server (`pnpm dev` is one process)                                 |
| `server/main.ts`                                        | Production server on a computer (`@hono/node-server`): `dist/` + API                                       |
| `server/sample.ts`                                      | Deterministic demo data (seed script, e2e tests, screenshots)                                              |
| `src/lib/`                                              | Pure logic, unit tested — see below                                                                        |
| `src/lib/entry.ts`                                      | Entry rules: timed / untimed / running, `normalizeEntry` (day + duration follow the times)                 |
| `src/lib/quick.ts`                                      | Quick entry parser: "Huma 6.5 review", "9-17", "Note: …" → project, duration, range, description, notes    |
| `src/lib/track.ts`                                      | Turns days + optional time ranges + duration into entry times (auto-placement)                             |
| `src/lib/group.ts`                                      | Editing several entries in the track dialog: shared vs "Mixed" fields, what saving applies                 |
| `src/lib/table.ts`, `tsv.ts`                            | Spreadsheet semantics and the Excel/Sheets clipboard format                                                |
| `src/lib/report.ts`, `money.ts`                         | Billing reports (project/task totals, amounts per currency), hourly rates and money formatting             |
| `src/lib/period.ts`, `src/components/PeriodPicker.tsx`  | Periods (weeks, months, quarters, spans) and the timeline picker (`RangeDialog`, from the title)           |
| `src/lib/chart.ts`, `src/components/HoursChart.tsx`     | The Reports hours chart: hours per day/week/month stacked by project, axis ticks, tooltip, table view      |
| `src/components/AccumulationChart.tsx`                  | Reports: hours added up through the period, against the previous period (`accumulation`)                   |
| `server/journal.ts`, `server/backup.ts`                 | The change log (every change with rows before/after) and daily database backups                            |
| `src/lib/history.ts`, `src/store/timeMachine.ts`        | Replaying the change log, restore; the Changes panel's state (`ChangesPanel`, `changeAnimations.ts`)       |
| `src/store/past.ts`                                     | While Changes shows an earlier version: views read it (`useData`) and editing is blocked                   |
| `server/calendars.ts`, `server/ical.ts`                 | Subscribed calendars: fetching iCal feeds (secret addresses stay server-side), events via ical.js          |
| `src/lib/calendar.ts`, `src/store/calendars.ts`         | Is a meeting tracked, events by day, project from title; calendar queries (`CalendarDialog`, sidebar)      |
| `src/components/CalendarDrop.tsx`                       | Drop an .ics file anywhere to import a calendar (a newer export updates it)                                |
| `src/components/MeetingCard.tsx`                        | A calendar meeting in full, on hover or click (TimeGrid's strips, blocks and all-day chips)                |
| `src/lib/time.ts`, `parse.ts`, `stats.ts`, `layout.ts`  | Calendar math, forgiving input parsing, totals, overlapping blocks                                         |
| `src/lib/grid.ts`                                       | The hour grid's 15-minute snapping and what a click or drag tracks                                         |
| `src/store/data.ts`                                     | TanStack Query client + snapshot query, `commit` (optimistic, ordered, undoable changes), domain actions   |
| `src/store/api.ts`                                      | Typed Hono RPC client (`hono/client`)                                                                      |
| `src/store/auth.ts`, `SignIn.tsx`, `AccountDialog.tsx`  | Who is signed in (`['me']`), signing in/up/out, passkeys, the account dialog                               |
| `src/store/ui.ts`                                       | View, date, dialogs, preferences (localStorage)                                                            |
| `src/store/memory.ts`                                   | What the track dialog remembers (last project, description, billable)                                      |
| `src/store/draft.ts`                                    | The track dialog's draft (what saving would do), drawn behind it in the month/week/day views               |
| `src/store/trail.ts`, `src/paintToggle.ts`              | The fading trail a zoom out leaves; click-and-drag toggles (calendars, columns)                            |
| `src/components/TrackDialog.tsx`                        | The track dialog: quick entry, pills, days/time ranges, private-note mode                                  |
| `src/views/`                                            | `MonthView`, `TimeGrid` (+ `CalendarViews` for week/day), `TableView`, `ReportsView`                       |
| `src/views/pageTransition.ts`, `src/lib/wheel.ts`       | Page slides between periods; one-step-per-gesture wheel navigation                                         |
| `src/views/marquee.tsx`                                 | Ctrl/⌘ + drag rectangle selection of entries                                                               |
| `src/components/ContextMenu.tsx`, `src/store/menu.ts`   | The right-click quick menu (Delete)                                                                        |
| `src/components/`                                       | Shell (sidebar, header), dialogs, command palette, popovers                                                |
| `src/filterNotice.ts`, `src/components/FlyingCards.tsx` | Explains entries landing in a hidden project (cards → sidebar, toast)                                      |
| `src/components/SlotGrid.tsx`                           | The track dialog's days as a mini spreadsheet                                                              |
| `src/components/DatePicker.tsx`                         | Month calendar popover                                                                                     |
| `src/components/ColumnsMenu.tsx`                        | The toolbar's Columns button + menu (hide/show columns) for the Table and Reports                          |
| `src/lib/cat.ts`, `src/components/Cat.tsx`              | The Cat: the pixel-art mascot walking along the bottom (sprites as text, a pure walk step function)        |
| `src/lib/theme.ts`, `src/components/LoveHearts.tsx`     | Themes (dark, light, Pink) and the order the theme button cycles; the Pink theme's floating Love Hearts    |
| `src/actions.ts`                                        | User actions shared by views, shortcuts, palette and buttons (`track`, `editEntry`, `editNote`, …)         |
| `src/styles/app.css`                                    | All styling; design tokens at the top (dark, light, pink)                                                  |
| `e2e/`                                                  | Playwright tests; `screenshots.spec.ts` regenerates `screenshots/`                                         |
| `ADR/`                                                  | Architecture decision records                                                                              |
| `data/`                                                 | The data folder (git-ignored, `TIME_DATA`): accounts.sqlite, users/<id>.sqlite, time.sqlite (pre-accounts) |
| `data/backups/`                                         | Daily + pre-migration copies of the database (`TIME_BACKUP_DIR`, `TIME_BACKUP=off`)                        |

See ARCHITECTURE.md for how it fits together and GLOSSARY.md for the vocabulary. README.md is the
short introduction for people trying it out — keep it short, and keep its quick start true.

## Commands

Requires Node ≥ 24 (built-in `node:sqlite`, TypeScript type stripping) and pnpm.

```sh
pnpm install
pnpm dev            # http://localhost:5173 — Vite + API in one process, data in data/
pnpm seed [email]   # demo data in an account (made if needed; default demo@example.com)
pnpm build && pnpm start   # production: http://127.0.0.1:4321 (PORT, HOST, TIME_DATA, TIME_SIGNUP=closed, TIME_ORIGIN)

pnpm check          # typecheck (tsc 7) + oxlint + oxfmt --check + unit tests (vitest)
pnpm test           # unit tests only
pnpm e2e            # Playwright against a fresh production build with an in-memory db
pnpm e2e screenshots   # regenerate screenshots/
pnpm e2e:worker     # the e2e suite against the Cloudflare Worker (wrangler dev, local Durable Objects)
pnpm worker         # the Worker locally (wrangler dev)
pnpm deploy         # build + wrangler deploy to time.freiste.com (CI does this for main)
pnpm format         # oxfmt --write
```

## Before you say it works

1. `pnpm check` passes (types, lint, formatting, unit tests).
2. `pnpm e2e` passes. It builds and starts its own server on port 5199 with `TIME_DATA=:memory:` and
   `TIME_ALLOW_RESET=1`, so it never touches `data/`. Sign-in codes go to an in-memory outbox
   (`TIME_TEST_MAIL=1`) that tests read with `mailTo(request, email)` (e2e/helpers.ts).
3. For UI changes, look at the result: run `pnpm e2e screenshots` and open the PNGs in `screenshots/`,
   or add a screenshot for the new feature there.
4. Manual testing while the user's own `pnpm dev` is running: Vite refuses a second dev server for the
   same project; use `TIME_DATA=/tmp/x pnpm dev --port 5188 --bypass-lock` so you don't write
   to the user's data.
5. Server changes run on Cloudflare too: `pnpm typecheck` checks `worker/` against Cloudflare's types,
   and `pnpm e2e:worker` runs the e2e suite against the Worker. Run it when `server/` or `worker/`
   changes.

## Architecture and codebase

This codebase is yours: what it's for and how it's built are your call, and you'll keep building on it. Update AGENTS.md, GLOSSARY.md and ARCHITECTURE.md as you see fit. Architectural decisions should be tracked to ADR/ folder.

Conventions:

- TypeScript everywhere, imports with explicit `.ts`/`.tsx` extensions (Node runs server code directly).
  Only erasable syntax (`erasableSyntaxOnly`): no enums, namespaces or parameter properties.
- Domain logic goes in `src/lib/` as pure functions with unit tests; components stay thin.
- Server state is read with TanStack Query (`useData(selector)` / `useQuery(snapshotQuery)`).
  Every data mutation is a `Change` committed through `src/store/data.ts` (`commit`), which makes it
  optimistic, ordered and undoable. Don't call the API or `useMutation` directly from components.
- API routes are Hono with zod validation (`server/schema.ts`); the client calls them through the typed
  `hono/client` in `src/store/api.ts`. Add a route in `server/app.ts` and it's typed on the client.
- New ways to create time should go through `track(days, { start, end })` in `src/actions.ts`, which
  opens the track dialog.
- Timestamps are epoch ms (UTC) in storage and on the wire; local time only in presentation and parsing.
  An entry's time of day is optional (`start`/`end` may be null); `day` and `duration` are always set.
- Server code (`server/`, except `db.ts`, `local.ts`, `backup.ts`, `main.ts`, `seed.ts`,
  `vite-plugin.ts`) runs in Cloudflare Workers too: no `node:*` imports, no `process`, and SQL only
  through `Db` (`server/sql.ts`). Migrations are append-only and must work on both (a Durable Object
  allows no `BEGIN`/`PRAGMA user_version`; `worker/durable-db.ts` covers the rest).
- Data routes get the signed-in account's database from `c.var.db`; nothing reads another account's.
  e2e tests run signed in as the e2e account (`e2e/auth.setup.ts`); tests of signing in use a fresh
  context (`test.use({ storageState: { cookies: [], origins: [] } })`).
- Format dates with `dateFormat(options)` from `src/lib/time.ts` (made once, cached), not
  `new Intl.DateTimeFormat(...)` in code that runs per render or per cell — making a formatter is slow.
- oxlint runs React Compiler-style rules (purity, no setState in effects, no ref reads in render).
  Fix the code rather than disabling rules.

## Approach

Write unit tests and e2e tests. Take screenshots of new features and dump them to screenshots/ folder. Git commit locally along the way.

## Glossary

Keep GLOSSARY.md updated so we have a common shared ubiquitous language. We both use the ubiquitous language in Capital Casing so it is easy to identify when either of us uses ubiquitous language.
