# Architecture

Time is a time tracker for several people, each with an account and hours of their own: a React
client talking JSON to a small Hono server over SQLite. It runs in two places with the same server
code:

- **On a computer** (Node, `pnpm dev` / `pnpm start`): one process, SQLite files in the data folder —
  `accounts.sqlite` plus one time database per account. Binds to `127.0.0.1` by default.
- **On Cloudflare** (time.freiste.com): a Worker plus Durable Objects — one for the accounts, one per
  account for its hours — each with its own SQLite storage (ADR 0023).

```
 Browser                                          Node (one process)  ─or─  Cloudflare
┌──────────────────────────────────────────┐    ┌─────────────────────────────────────────────┐
│ Root: SignIn until ['me'] has an account │    │ /api/auth/*  server/auth.ts                 │
│ Views: Month · Week/Day · Table · Reports│    │   sign up / in / out, passkeys, sessions    │
│   useData(selector) = ['snapshot']       │    │   AccountStore ─► accounts database         │
│ TanStack Query cache                     │ hono/   (accounts.sqlite │ AccountsObject, RPC) │
│   commit(change) ─► optimistic + undo    │ client │ requireUser ─► the account's time database │
│                 ─► ['change'] (serial)   ├───────►│   dataRoutes (server/app.ts) on c.var.db    │
│   last change settles ─► refetch         │    │   (users/<id>.sqlite │ TimeObject per id)   │
│ Changes panel: replay /history           │    │   repo.ts · journal.ts · calendars.ts       │
└──────────────────────────────────────────┘    └─────────────────────────────────────────────┘
```

## Accounts and signing in

ADR 0022, and ADR 0024 for signing in without passwords.

- **Databases.** One accounts database for everyone (`server/accounts.ts`: users, sessions,
  passkeys, passkey ceremonies, sign-in codes, wrong codes) and one time database per account (the schema in
  `server/migrations.ts`). The server code only sees `Db` (`server/sql.ts`): `node:sqlite` in
  `server/db.ts`, a Durable Object's storage in `worker/durable-db.ts`.
- **On a computer** (`server/local.ts`): the data folder (`TIME_DATA`, default `./data`; `:memory:`
  for e2e) holds `accounts.sqlite`, `users/<id>.sqlite` per account, and `time.sqlite` — the hours
  from before accounts, which the first account made gets (`existingData` in `/api/auth/me`).
  Daily backups of every database in `backups/`.
- **On Cloudflare** (`worker/index.ts`): the Worker serves `/api/auth/*` with the accounts object as
  an `AccountStore` over RPC, then hands every other `/api/*` request to the account's `TimeObject`,
  which runs the same `dataRoutes`.
- **Sessions.** A random token in an HttpOnly `time_session` cookie; the database has its SHA-256.
  `requireUser` finds the user, extends the session at most once a day, and sets `c.var.user`.
  Writes from another site's page are refused (`sameOrigin`, `server/http.ts`).
- **Codes by email**: `POST /api/auth/email` stores a six-digit code and a link token (as SHA-256,
  `server/tokens.ts`) and sends both (`signInMail`, `server/mail.ts`). `/email/code` or `/email/link`
  (the page at `/#signin=<token>` posts it, `meQuery`) signs in, or makes the account the first time
  (`created`). 15 minutes, once; 10 wrong codes in 15 minutes pause an email; at most 5 working codes
  per email and 20 per IP address. The `Mailer` comes from the host: Cloudflare Email Service (the
  `EMAIL` binding), printed in the terminal on a computer (`delivery: 'terminal'` in `/api/auth/me`),
  an in-memory outbox for e2e (`TIME_TEST_MAIL=1`, read at `/api/auth/test-mail/:email`).
- **Passkeys**: SimpleWebAuthn on both ends. Options → the browser's prompt → verify, with the
  challenge kept in the accounts database and its id in a short-lived `time_ceremony` cookie. Signing
  in needs no email (discoverable credentials); the sign-in page also offers passkeys in the email
  field's autofill. A new account is offered one right away (`offerPasskey`, a confirm dialog once
  the app is up).
- **Client** (`src/store/auth.ts`): `['me']` says who is signed in. `Root` (App.tsx) shows `SignIn`
  until there's an account, then the app. A 401 from any data call clears it, which brings the sign-in
  page back. Signing out reloads the page and forgets the track dialog's memory. The account dialog
  (`AccountDialog`, from the sidebar's footer) adds and removes passkeys,
  downloads a copy of the account or imports one into an empty account (`server/transfer.ts`), and
  deletes the account (`AuthOptions.deleteData` removes its hours: `TimeObject.erase` on Cloudflare,
  moved to `backups/` on a computer).

## Data model

- **Project** — `id, name (unique, case-insensitive), color, rate?, currency, archived, createdAt`.
  `rate` is the hourly rate for billable time (null = none), in `currency` (ISO 4217; ADR 0010).
- **Entry** — `id, description, note, projectId?, day, start?, end?, duration, billable, …`.
  Every entry has a **day** (`YYYY-MM-DD`) and a **duration**; a time of day is optional:
  - untimed ("8h on Tuesday"): `start = end = null`; `duration = 0` means not filled in yet (shown as
    _required_ in the table),
  - timed: `start`/`end` set and `duration = end − start`,
  - running: `start` set, `end = null` (a partial unique index allows only one). Time no longer
    starts timers (ADR 0017); running entries from before still show and can be ended.
    `normalizeEntry` (`src/lib/entry.ts`) derives `day` and `duration` from the times on every save; the
    server recomputes the duration of timed entries too. `note` is a private note on the entry.
    `locked` entries can't be changed or deleted until unlocked (ADR 0009; enforced in UI, store and
    server).
- **Note** — a private note on one or more calendar days: `id, text, days[], time?`. Stored in `notes` +
  `note_days(note_id, day)` where `day` is a local `YYYY-MM-DD` (a date, not an instant). `time` is a
  time of day in minutes after midnight (`{ start, end }`, migration 9), the same on each of its days;
  null for the whole day (ADR 0018).
- Timestamps are epoch milliseconds. Local time exists only in presentation (`src/lib/time.ts`) and
  parsing (`src/lib/parse.ts`, `src/lib/quick.ts`). Entries may cross midnight; totals split them per day.
- IDs are generated by the client (`crypto.randomUUID()`), so a create can be applied locally before
  the server has seen it, and undoing a delete can restore the very same row.

## Server (Hono)

`server/app.ts` builds the API: `dataRoutes` (one account's hours, on `c.var.db`) and `createApp`,
which on a computer puts `/api/auth` (`authRoutes`), `requireUser` and the account's database in
front of them, with `basePath('/api')`. Requests are validated with zod
(`server/schema.ts`) through `@hono/zod-validator`; failures and constraint violations become
`422 { error }`, non-JSON bodies `415`. The app type (`AppType`) is exported so the client calls it
through `hono/client` with types — nothing from the server is bundled into the client.

Three hosts serve it:

- dev: `server/vite-plugin.ts` adapts it to Vite's middleware stack with `getRequestListener` from
  `@hono/node-server` → `pnpm dev` is one process; Vite restarts when server files change.
- prod: `server/main.ts` mounts it in a Hono app with `serveStatic` for `dist/` (SPA fallback) and serves
  it with `@hono/node-server`. Node ≥ 24 runs the TypeScript directly, so there's no server build step.
- Cloudflare: `worker/index.ts` (bundled by wrangler) — the static client from `dist/`, `/api/auth` in
  the Worker, the rest in the account's Durable Object (above). `pnpm deploy`; CI deploys `main`.

Migrations are append-only arrays — `TIME_MIGRATIONS` (`server/migrations.ts`) and
`ACCOUNTS_MIGRATIONS` (`server/accounts.ts`) — of SQL, or a function for data work, run by `migrate`
(`server/sql.ts`). The count is `PRAGMA user_version` on a computer and a `_time_meta` row in a
Durable Object.

**Change log** (`server/journal.ts`, ADR 0011). `applyChange` reads the rows a change can touch, applies
it, reads them again and appends `{ at, label, records: [{ kind, id, before, after }] }` to `changes`,
all in one transaction. The client sends a `label` with every change (the undo label, "Undo …", "Restore
version from …"). Data that existed before the log got reconstructed creation events (migration 6).
`GET /api/history` returns the log with the snapshot it leads to.

**Backups** (`server/backup.ts`, on a computer): a `VACUUM INTO` copy of every database per day (last
30 of each) and before every migration of an existing one, in the data folder's `backups/` or
`TIME_BACKUP_DIR`. On Cloudflare, Durable Objects' point-in-time recovery (30 days).

## Client state (TanStack Query) and the one write path

All server state is one query, `['snapshot']` (`snapshotQuery` in `src/store/data.ts`), holding
`Map`s of projects, entries and notes. Components read it with `useData(selector)` (a `useQuery` with
`select`) and `App` uses `useQuery(snapshotQuery)` for loading/error states.

Every mutation — typing in a cell, pasting 200 rows, dragging a block, tracking 3 days, adding a note —
is a `Change` (`shared/types.ts`): `{ upsertProjects, deleteEntries, upsertEntries, deleteProjects,
deleteNotes, upsertNotes }`. `commit(change)`:

1. computes the **inverse** against the current cache and pushes it on the undo stack,
2. writes the result into the query cache (`setQueryData`) — the UI updates immediately,
3. runs a `['change']` mutation. All change mutations share one `scope`, so TanStack Query sends them
   to the server one at a time, in order.

When the last pending change settles, the snapshot is invalidated and refetched. A fetch that overlapped
local changes is discarded (a version counter in `queryFn`), so a refetch never undoes an optimistic
change. On an error: toast, clear undo history, refetch the server's truth. Undo/redo just commits the
stored inverse. The server applies a change in exactly the order listed above, which is chosen so that
every inverse is valid too (see ADR 0002).

## Calendars (subscribed iCal feeds)

ADR 0013.

- **Subscribing.** You paste a secret iCal address in `CalendarDialog`, opened from the sidebar's
  Calendars section. `POST /api/calendars` cleans the address, fetches the feed and stores it in
  `calendars` with the feed text.
- **The address stays on the server.** The browser only ever gets `host`.
- **Events.** `GET /api/calendar-events?from&to&tz` (days in the browser's time zone — servers on
  Cloudflare run on UTC) refreshes feeds older than 5 minutes, then
  expands occurrences with ical.js (`server/ical.ts`): repeats, exceptions, VTIMEZONEs, IANA TZIDs.
  Declined and cancelled events are dropped.
- **Hidden calendars** are filtered on the client.
- **Calendars aren't a `Change`:** they're settings, read-only feeds, kept out of undo and the change
  log.
- **Display.** `useCalendarLayer` (TimeGrid) gives each event a status: tracked (≥ 75% covered by
  timed entries of any project), untracked, upcoming or free (`src/lib/calendar.ts`).
  - Week/day: untracked and upcoming meetings are dashed blocks beside the entries (`layoutGroups`);
    tracked and free ones are thin strips at the column's edge, so their entries keep the width
    (ADR 0019). A meeting's **+** opens the track dialog prefilled (`trackEvent`); hovering shows its
    `MeetingCard`; a click acts on it (`actOnMeeting`: track it, or open the entry that tracks it); a
    tap or Enter keeps the card open (with Track / Open entry). A count of untracked ones per day
    header.
  - All-day events go in the "no time" lane.
  - Month: a count per day that opens the day.

**Imported calendars** (ADR 0015) — `source = 'file'`: an .ics file dropped on the window
(`CalendarDrop`) or chosen in `CalendarDialog`, posted as text to `POST /api/calendars/import`
(`importCalendar`). A newer export of the same calendar (same `X-WR-CALNAME`, else same file name)
replaces the stored copy. They are never fetched; otherwise they work like subscriptions.

## Changes: the time machine

The **Changes** button (header, `H`) opens `ChangesPanel` below the view. It loads `/api/history` once
pending saves are in and puts the position at "now" (`src/store/timeMachine.ts`).

- **Replay.** `moveThrough` (`src/lib/history.ts`) moves the data between any two positions by applying
  the events' `after` rows going forward and their `before` rows going back.
- **Every view shows the past.** While the position isn't "now", `showPast(state)` (`src/store/past.ts`)
  makes `useData` select from that version, so every view, the sidebar and Reports show it.
- **Editing pauses.** `commit`, undo/redo and the track and project dialogs are blocked with a "Back to
  now" toast.
- **Animations.** Each move computes what appeared, changed or disappeared (`movedItems`).
  `src/views/changeAnimations.ts` pops elements in, pulses changed ones and shrinks fixed copies of
  removed ones, found by `data-entry-id` / `data-note-id`.
- **Follow.** The view goes to a change's days when none of them is visible.
- **Play** steps through the changes in order.
- **Restore** commits `restoreChange(now, then)` as one undoable change, which appears at the end of the
  log. Changes saved while the panel is open at "now" reload it (`onSaved`).

## Tracking time: the track dialog

`track(days, { start?, end? })` (`src/actions.ts`) opens `TrackDialog` with one **slot** per day. It is
reached from: tapping/dragging week-view day headers (days, no times), dragging in the week grid (also
across days → the same time range on each day), clicking/dragging month cells (days), `C`, and the
sidebar.

**Draft preview.** While the dialog is open it publishes what saving would do (`src/store/draft.ts`):
the resolved slots (`resolveSlots`) with label and project color, the days of a note in note mode, and
for an edit the entry or note it replaces. The month, week and day views draw it where it would go —
dashed blocks, lane chips, month chips, tinted days — and hide the replaced entry, so the selection
stays in view and moves as the quick input or the days grid change.

- An edit only previews once its time or day changes.
- The dialog opens beside what it's about (`placeAwayFrom` in `src/actions.ts`: right or left of the
  days or entry, whichever leaves them in view), over a lightly dimmed page.

- The big input is parsed on every keystroke by `parseQuick` (`src/lib/quick.ts`): a duration ("8",
  "6.5", "1h 30m"), a time range ("9-17"), a project (full name, `#prefix`, or a leading first word),
  `$` for billable; the rest is the description. Recognized **tokens** are highlighted in the input
  (a mirror layer behind a transparent input) and the matching **pills** pop with a check mark.
- Values not typed come from the pills: the entry being edited, or — for new time — what was used last
  (`src/store/memory.ts`), shown with a "remembered" icon. Editing a pill by hand removes the competing
  token from the input, so the input always wins and nothing is ambiguous.
- The days are a small spreadsheet (`src/components/SlotGrid.tsx`) with the table's keys; each cell edit
  goes through `applySlotCell` (same rules as the table). Hand edits of times/durations first adopt the
  quick input's typed range/duration into the rows (`adoptResolved`) and remove it from the input.
- `resolveSlots` (`src/lib/track.ts`) turns slots + typed range/duration into entries. A day without a
  time range becomes an untimed entry (marked "no time"); a start or an end alone is completed from the
  duration.
- Typing `Note:` (or pressing **Private note**) switches the dialog to note mode; whatever was typed
  carries over (and back again when toggling off). The note field looks like a one-line input: Enter
  saves, Shift+Enter adds a line. The note goes on the selected days (a day `Note`); when editing an
  entry it can attach to the entry instead.

## Views

- **Month** (`src/views/MonthView.tsx`): full-week grid with daily totals, a weekly total column and
  note chips. Pointer-drag across cells selects a rectangle of days (weekday columns × weeks). The cell
  under the pointer is computed from geometry, so with pointer capture the selection keeps following
  past the grid (even outside the window), clamped to the edge. Shift collects several rectangles; the
  dialog opens when Shift is released;
  HTML5 drag-and-drop moves entry chips between days.
- **Week / Day** (`src/views/TimeGrid.tsx`): hour grid for timed entries, timed notes and calendar
  meetings, laid out side by side where they overlap (`layoutGroups`: entries left, notes, meetings
  right; ADR 0018), overlap layout
  (`src/lib/layout.ts`), and a **lane** under the day headers for notes and untimed entries (drag an
  untimed entry to another day), pointer interactions: drag on empty space to create (across days too), drag a
  block to move, drag top/bottom edge to resize, 15-minute snapping (`src/lib/grid.ts`: a drag runs
  between the lines nearest where it was pressed and where it is; a click makes an hour from the
  nearest line). Day adds a summary side panel with
  notes.
- **Table** (`src/views/TableView.tsx`): a spreadsheet of one period of days — this year to begin
  with, or any week, month, quarter, year or span, or all time (`ui.tableRange`, `null` = all time),
  picked in `RangeDialog` (the period picker in a dialog) from the title button;
  `visibleRange`/`dayPeriod`/`setTableRange`/`goToDate` in `src/store/ui.ts`. Virtualized rows, cell selection, in-place
  editing, typing over a selection fills every selected cell, ⌫ clears the selection, fill down, delete
  rows. Untimed rows have empty Start/End; a missing duration shows as _required_ and is counted in the
  footer. Rows are sorted by the column chosen with the headers' sort buttons (`compareRows`, remembered
  in prefs) and then keep their position while you edit. Like a spreadsheet, empty rows continue below
  the data (more appear as you scroll); writes into them are packed right after the last entry
  (`compactNewRows`, inside `planWrites`). The table opens scrolled to the end of the data. Selecting or
  painting Billable / Locked past the edge auto-scrolls (`autoScroll`: a rAF loop while the button is
  down). Billable / Locked are painted by dragging (one `write` / `setLocked` on release). **Hidden
  columns** (`ui.tableHidden`, `visibleColumns`) are left out of the grid: selection indexes, copy and
  positional paste run over the visible columns (`rangeToGrid` / `pasteToWrites` take them).

Shared by all views:

- **Page slides** (`src/views/pageTransition.ts`): a store subscription sees the visible period change
  before React re-renders, copies the old page's DOM into a ghost layer, and after the re-render the ghost
  slides out while the new page slides in (Web Animations, transform/opacity only, 240 ms). Works for
  every way of navigating; respects `prefers-reduced-motion`.
- **Scroll navigation** (`src/lib/wheel.ts`): `createWheelStepper` turns wheel/trackpad streams into one
  step per burst. A new burst starts after an ~80 ms pause, on a direction change, or when a decaying
  stream (momentum) speeds up again (the deltas since its low point count toward the new burst); within a
  burst deltas accumulate to a 15 px threshold, then the rest of the burst is ignored. Month view: any
  scroll; week/day: Shift + scroll (a native non-passive listener so it doesn't also scroll the hours).
- **Hovered day** (`src/hoverDay.ts`): a `pointerover` listener remembers the `[data-day]` element under
  the pointer inside the view; the N and C shortcuts open the note/track dialog for that day.

- **Quick menu** (`src/components/ContextMenu.tsx`, state in `src/store/menu.ts`): right-click an entry
  or note → one item, Delete. Built by `entryMenu` / `noteMenu` in `src/actions.ts`.
- **Marquee** (`src/views/marquee.tsx`): Ctrl/⌘ + drag anywhere in the week/day view (headers, notes
  row, grid) or the month grid hit-tests every `[data-entry-id]` and `[data-note-id]` element against
  the rectangle and opens the quick menu for the hits; `deleteItems` removes entries and notes in one
  undoable change. While it runs, `contextmenu` is suppressed (Ctrl-click is the secondary click on macOS).
- The app shell has `user-select: none` (inputs excepted) so drag gestures never select text.
- **Filter notice** (`src/filterNotice.ts`, `src/components/FlyingCards.tsx`): `onCommit` listeners see
  every user change; when new or moved entries land in a project switched off in the sidebar (`hiddenByFilter`), cards are
  animated (Web Animations API) from the dialog/pointer into the project's sidebar row
  (`[data-project-row]`), which pulses, and a toast offers to show it. Respects
  `prefers-reduced-motion`.
- **Date picker** (`src/components/DatePicker.tsx`): month calendar in a `Popover`, used by table Date
  cells (double-click) and the track dialog's day chips.
- **Reports** (`src/views/ReportsView.tsx`, logic in `src/lib/report.ts`, `src/lib/period.ts`,
  `src/lib/money.ts`): a report for any period of whole days (`ui.reportRange`, a `DayRange`; a month by
  default), picked like the table's in `RangeDialog` from the title button (`{ kind: 'period', target }`).
  The period picker (`src/components/PeriodPicker.tsx`) is a sideways-scrolling timeline of
  years (`pickerYears`: the first year with time, at least two back, to next year): each year is one
  CSS grid with a column per day, so the year, quarters, months and weeks line up and the selection
  band spans all rows (open at a year's border when the period goes on). Click, Shift+click and drag
  (window pointer listeners + `elementFromPoint`, held inside the timeline) pick a period or a span;
  past the edge a `requestAnimationFrame` loop scrolls along (`edgeSpeed`). No frames: the timeline
  runs to the dialog's sides and fades out there; its scrollbar is its own slim line (`.pp-scrollbar`,
  following `scroll` events), the native one hidden. Built to stay at 60 fps: cells placed by
  percentages, years memoized and only re-rendered when the period touches them, the handle moved
  outside React, years out of sight skipped (`content-visibility`) — see ADR 0021. The page: summary
  cards, notices (billable time without a rate, missing durations, running timer, hidden projects), the **hours
  chart** (`src/components/HoursChart.tsx`, data from `hoursChart` in `src/lib/chart.ts`: columns per
  day/week/month stacked by project in the projects' colors, plain HTML/CSS, tooltip on hover and arrow
  keys, a table view; ADR 0014), **accumulated hours** (`AccumulationChart`, `accumulation`: the running
  total against the previous period of the same kind, SVG in pixels; ADR 0016), a breakdown by month or week (a row expands into its projects; its "Open week/month" button
  makes it the report period) and
  the project table that expands into tasks.
  Entries are grouped by day once (`groupByDay`) so each month/week/period report only reads its own
  days. Copy / CSV export one row per month, project and task (`reportGrid`; ADR 0010). **Hidden
  columns** (`ui.reportHidden`: Hours, Billable, Rate, Amount — the naming column always shows) apply to
  both tables and are left out of Copy / CSV (`withoutColumns`). The Columns menu is the same component
  as the table's (`src/components/ColumnsMenu.tsx`).

## Spreadsheet interop (Excel / Google Sheets)

The clipboard grid format is TSV with Excel-style quoting (`src/lib/tsv.ts`). Copy writes both
`text/plain` (TSV) and `text/html`; paste reads `text/plain`. `src/lib/table.ts` defines what cells mean
(formats that Excel and Sheets read in every locale — durations as decimal hours, ADR 0012 — header-name
mapping in English and Norwegian,
forgiving input, empty cells never clear required fields). Private notes are not part of the table.
See ADR 0003.

## Toolchain

Vite 8 (Rolldown + Oxc transforms), React 19, TanStack Query 5, Hono 4 + zod 4, TypeScript 7 (`tsc`
for type checking only), oxlint, oxfmt, Vitest, Playwright. See ADR 0004.
