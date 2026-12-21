# Glossary

Shared vocabulary for code, UI and conversations. Code names in `backticks`.

## Domain

**Entry** (`Entry`) — One block of tracked time: start, end, description, optional project, billable flag.
Called a "time entry" in the UI.

**Running entry** — An entry whose `end` is `null`; its duration counts up to now. Time no longer starts
timers (ADR 0017: recording time belongs in another app), but a running entry from before is still
shown and can be given an end in the track dialog. At most one entry can run.

**Project** (`Project`) — A named, colored bucket for entries (a client, product or area). Names are
unique ignoring case. Deleting a project keeps its entries but clears their project.

**Description** — Free text saying what was done. May be empty or multi-line.

**Locked** — An entry that can't be changed or deleted (e.g. already invoiced). Toggled like Billable:
the table's Locked column (Space/Enter/click), the **Locked** pill in the track dialog, or Lock/Unlock
in the quick menu. Unlocking more than one entry asks for confirmation. The server refuses changes to
locked entries too; unlocking (and changing in the same step) is allowed.

**Edit locked entry** — The track dialog's **Edit…** on a locked entry asks "Edit locked entry?"; once
confirmed (or once the Locked pill is switched off there) the dialog stays editable, and Save keeps the
entry locked with the edits. The change names it in `Change.editLocked`, so the server lets it through.

**Edit several entries** — **Edit N entries…** in the quick menu of a selection (table rows, or a
Ctrl/⌘-drag marquee) opens the track dialog for all of them (running timers left out): one row per
entry with its own day and times. A field they don't share shows as **Mixed** and stays as each entry
has it unless you set it; what you set applies to all. If any are locked, **Edit…** asks once
(`src/lib/group.ts`).

**Billable** — Flag marking an entry as billable to a client. In the table, Space/Enter toggles it for
every selected row: if all are billable they all turn off, otherwise they all turn on.

**Hourly rate** (`Project.rate`, `Project.currency`) — What a project's billable time is billed at per
hour, set in the project dialog. Optional; a project without one has no amount.

**Report** — The Reports view (key 5). Covers a **report period** — a calendar month by default, since
clients are billed per month — and shows hours, billable hours, the **amount** (billable hours × rate, per
currency), a breakdown by month or week when the period has several, and the time by project and
**task** (entries grouped by description). Hours are **decimal hours** (7.5 = 7:30). Copy / CSV give a
flat sheet, one row per month, project and task. Its tables' columns can be hidden (**Columns** menu),
which also leaves them out of Copy / CSV.

**Hours chart** (`HoursChart`) — In Reports: columns of hours per day, week or month of the report
period, stacked by project in the projects' colors (small projects folded into "other projects").
Hover or arrow keys show a column's numbers; the table button lists them all; a click opens the day,
or makes the week or month the report period.

**Accumulated hours** (`AccumulationChart`) — In Reports: the period's hours added up day by day,
against the previous period of the same kind (gray), with how far ahead or behind you are ("4.25 h
ahead of November at this point").

**Report period** (`DayRange`) — Whole days, both ends included: a week, month, quarter, year or any
span. Picked in the **period picker**, opened from the title (`RangeDialog`, as for the table): a
**timeline** of years — each a row for the year, its quarters, months and weeks (weeks under their
months) — one year wide, scrolled sideways (wheel, trackpad, ‹ ›) to the years before and after. Click
one to pick it; Shift+click or drag to another for everything in between, across years too (December
to January, 2025 and 2026); a drag past the edge scrolls along. Presets (This week, Last month, …). ‹ ›
and [ ] in the top bar step by the period's own kind; a custom span steps by its length.

**Breakdown** — The report's "By month" / "By week" table. A row expands in place into that period's
projects; **Open week / Open month** on the row makes it the report period.

**Private note** (sticky-note icon) — Text only for you; never copied, exported or shown as the description.
A **day note** (`Note`) is attached to one or more calendar days and shows on those days in every
calendar view — for the whole day (in the lane), or at a **time of day** (`Note.time`, the same on each
of its days) as a block in the hour grid. Drag a time range and switch to Private note to make one. An **entry note** (`Entry.note`) is attached to a single entry (shown with a lock icon).

**Duration** — How long an entry is; required for every entry. For a timed entry it is `end − start`
(`now − start` while running). Shown as `h:mm`, e.g. `1:30`. An untimed entry without one shows as
_required_.

**Time of day** — An entry's optional start and end. An entry with one is **timed** (shown in the hour
grid); without one it is **untimed** — just hours on a day ("8h on Tuesday"), shown in the lane under
the week/day headers and with empty Start/End in the table.

**Day** (`Entry.day`) — The calendar day an entry belongs to; always set. For timed entries it's the day
the entry starts.

**Day total / week total** — Sum of tracked time inside a local calendar day / week. Entries that cross
midnight count toward each day by the part that falls inside it.

## Time and navigation

**View** (`ViewKind`) — How entries are shown: _Month_, _Week_, _Day_, _Table_ or _Reports_. Switched in
the sidebar or with 1–5 (the top bar has no view buttons).

**Period** — The span of time the current view shows, e.g. "week 49". The **Table Period**
(`ui.tableRange`) is this year to begin with; its title ("2026") is a button that opens the period
picker (`RangeDialog`): any week, month, quarter, year, span — or **All time** (`null`). `[` / `]` and
‹ › step to the next period of the same kind (`shiftRange`), `T` to the one around today
(`periodAround`). It's remembered: a whole week, month, quarter or year comes back as the current one,
a span as it was. The table and the calendar views follow each other's date.

**Zoom-out trail** (`src/store/trail.ts`) — Going from the day view to the week or month view, or from
the week to the month, the days (and the day view's hours) you were looking at are tinted in the wider
view, fading out at once.

**Month / week / day picker** — The title in the month, week and day views opens a picker: the months
of a year (‹ › change year) in the month view, a calendar picking whole weeks (week numbers shown, the
week lights up) in the week view, and a day in the day view.

**Page slide** — Changing month/week/day (scroll, `[` `]`, buttons, Today) slides the old page out
and the new one in: vertically for months, sideways for weeks and days (`usePageTransition`).

**Scroll navigation** — Scrolling in the month view, or Shift + scrolling in the week/day view, moves one
period per **burst** of wheel events (`createWheelStepper`). A new burst starts after a short pause
(~80 ms), when the direction reverses, or when a decaying stream (a trackpad's invisible momentum tail)
speeds up again — the deltas since its low point count, so even a light scroll right after a big one
moves. Ten notches in one flick, or one swipe's momentum, move once. Holding Shift while collecting days
keeps the collection across months.

**Hovered day** — The calendar day under the pointer (month cell, week/day header or column, lane).
N (note) and C (track) act on it; elsewhere they use today / the visible period (`src/hoverDay.ts`).

**Week start** — First day of the week, taken from the browser locale (Monday in Norway).

**Shown / hidden projects** (`ui.hiddenProjects`) — Every project, and "No project" (time without one, always listed last), has a checkbox in
the sidebar, like calendars: click to switch it off or on, drag over the others to do the same, ⌥-click
to show only that one (again: all). Hidden projects are left out of every view and Reports; the sidebar is where you see which are on. With only one
project on, new time defaults to it.
Entries saved into a hidden project are announced: cards glide into its sidebar row and a toast offers
**Show …** (`src/filterNotice.ts`).

## Tracking

**Track dialog** (`TrackDialog`) — The one dialog for adding or editing time (and private notes). Opened
by tapping a day header, dragging in the calendar, clicking a month cell, or `C`.

**Draft** (draft preview, `src/store/draft.ts`) — What the open track dialog would save, drawn dashed in
the month, week and day views behind it (an edited entry moves there). The dialog opens beside it.

**Quick entry** — The dialog's big input ("8 hours"). Understands a duration (`8`, `6.5`, `1h 30m`), a
time range (`9-17`), a project (`Huma`, `#hu`), `$` for billable and `Note:`; the rest is the
description. Parsed by `parseQuick`.

**Token** (`Token`) — A recognized part of the quick entry text (project, duration, range, billable),
highlighted in the input.

**Pill** — The row of property buttons under the input (project, duration, description, billable). A
pill confirms what was understood (accent + check mark) and can be edited by hand.

**Remembered** — New time starts with the project, description and billable flag used last
(`src/store/memory.ts`), marked with a history icon on the pill.

**Slot** (`Slot`) — One day in the track dialog, with an optional start, end and duration of its own.
Tracking several days creates one entry per slot.

**Days grid** (`SlotGrid`) — The slots shown as a small spreadsheet (Date · Start · End · Duration) with
the same keys as the table: select cells, type to fill every selected cell, ⌫ to clear, ⌘C/⌘V,
double-click a date for the date picker, ⌘⌫ to remove days. Values typed in the quick input show in the
accent colour; editing cells by hand first writes them into the rows (`adoptResolved`).

**Lane** — The row under the week/day headers holding private notes and untimed entries.

**Note mode** — The track dialog writing a private note instead of time; entered with `Note:` or the
**Private note** button, keeping what was already typed. Enter saves, Shift+Enter adds a line.

**Quick menu** — The small right-click menu on entries and notes (`ContextMenu`). On purpose it only
offers **Delete** (undo is in the toast). On a table row inside a multi-row selection it deletes every
selected row.

**Collecting days** — In the month view, hold Shift and drag (or click) several rectangles; releasing
Shift opens the track dialog with all of them (Mon–Fri + Mon–Wed = a week and a half off, weekend
skipped). Shift-clicking a collected day removes it; Escape drops the collection.

**Rectangle selection** — Dragging across month cells selects the weekdays between the two corners in
every week between them (Mon–Tue over three weeks = six days); weekends only when inside the rectangle.

**Marquee** — Ctrl/⌘ + drag in the week, day or month view draws a rectangle; every entry and private
note it touches is picked and the quick menu opens for all of them ("Delete 2 entries and 1 note", one
undo). A Ctrl-click without dragging picks just the entry or note under the pointer.

## Table (spreadsheet) terms

**Row** — One entry in the table. **Column** (`ColumnKey`) — Date, Start, End, Duration, Project,
Description, Billable.

**New entry row** — The first of the table's empty rows (see Empty rows).

**Active cell** — The cell with the accent outline; where typing and pasting start.

**Selection** (`Selection`) — The highlighted rectangle of cells (anchor → focus). Selected via a
column header or ⌘A it is a _header selection_ (copy includes the header row); via row numbers it is a
_row selection_ (Delete removes the entries).

**Empty rows** — The table's rows below the data, numbered like a spreadsheet and extended as you
scroll. Typing or pasting into any of them adds entries right after the last one (entries have no gaps).
The first one shows "New entry…"; the table opens scrolled to it, and ⌘↓ jumps there.

**Drag toggles** ("painting", `src/paintToggle.ts`) — Press a toggle to flip it and drag over its
neighbors to set them the same: the sidebar's calendars, the table's Columns menu, and the table's
Billable / Locked checkboxes (dragging up or down the rows; one undoable change, applied on release).

**Auto-scroll** — Selecting cells (or dragging Billable / Locked) past the top or bottom of the table
scrolls it, faster the further out the pointer is, and keeps extending to the row at the edge.

**Hidden columns** — Table columns taken out of view (the toolbar's **Columns** menu, or right-click a
header → Hide). Hidden columns are left out of the grid: selection, copy, Copy all, CSV and positional
paste use the columns shown; a pasted header row still maps by name to any column. Remembered.

**Sort** — Each table column header has a small sort button (shown on hover, and always on the sorted
column with its direction). Click to sort ascending, again to reverse. Empty values sort last; ties stay
chronological. Clicking the header itself still selects the column. The choice is remembered.

**Header row** — A first pasted row whose cells name columns ("Date", "Prosjekt", "Hours"…). When
detected, columns are mapped by name instead of position.

**Write** (`RowWrite`) — Text to put into some cells of one row. Typing, pasting, clearing and fill
down all produce writes.

**Plan** (`Plan`) — The result of interpreting writes against the current rows: entries to create or
update, projects to create, and per-cell errors.

**Fill** — Typing over a multi-cell selection (every selected cell previews the text; Enter commits), or
pasting one value over it, writes the value into every selected cell.

**Date picker** — The small month calendar (`DatePicker`): double-click a Date cell in the table, or a day
chip in the track dialog. Arrows move, PageUp/PageDown change month, Enter picks.

**Clear** — ⌫ / Delete on a selection empties its cells: description, project, billable; Start/End
(removes the time of day, keeps the hours); Duration (left _required_). Every entry keeps its date.
Pasted blank cells, in contrast, never clear dates, times or durations.
**Fill down** (⌘D) copies the top row of the selection into the rows below.

**Round trip** — Copy from the table → paste into Excel/Sheets → copy back → paste over the same rows
changes nothing.

**Decimal hours** — How durations are copied and exported (`2`, `1.5`, `1,5` in Norway), so Excel
sums them as numbers; the table shows `h:mm` (ADR 0012).

## Calendars

**Calendar** (`Calendar`) — A calendar shown next to tracked time: **subscribed** (an iCal feed the
server fetches) or **imported** (an .ics file). Shown and hidden from the sidebar's Calendars section;
its color marks its events.

**Import** (an .ics file) — Drop an exported calendar file anywhere in the app, or choose it in the
calendar dialog. A newer export of the same calendar (same name inside, or same file name) replaces
the imported copy.

**iCal address** (secret address) — The URL of a calendar's iCal feed, e.g. Google's "Secret address
in iCal format". Works like a password: kept only on the server (the browser sees just the host).

**Meeting** (`CalendarEvent`) — One occurrence of a calendar event in the views. Untracked and upcoming
meetings are dashed blocks beside the entries (title wrapping over the lines that fit); tracked and free
ones are a thin **strip** at the day column's edge where an entry on screen takes their place — when
that entry's project is switched off, they stay a calm block (solid border, ✓ when tracked). **All-day** events go in the "no time" lane.

**Meeting card** (`MeetingCard`) — A meeting in full (title, time, place, calendar, whether it's
tracked), beside it: on hover, or kept open by a tap or Enter — strips too. Has **Track this
meeting** when it isn't tracked, **Open entry** when it is.

**Clicking a meeting** (`actOnMeeting`) — In the week and day views a click on a meeting acts on it,
as a click on an entry does: one not tracked yet (or coming up) is tracked — the track dialog, filled
in from it; a tracked one opens the entry that covers most of it (`coveringEntry`). Hovering already
shows its card; a tap on a touch screen shows the card instead, and so does a meeting with nothing to
do (free).

**Tracked / untracked meeting** — A past meeting is _tracked_ when timed entries cover at least 75% of
it; otherwise it's _untracked_: it gets a **+** (track) button, and is counted in the day header and
month cell. Upcoming, free (marked free in the calendar) and all-day events are never counted.

**Track a meeting** (`trackEvent`) — The meeting's **+**, or **Track this meeting** in its card: opens the
track dialog with the meeting's time, title and the project named in its title.

## Data flow

**Change** (`Change`) — An atomic set of project/entry/note upserts and deletes. The only way data
changes.

**Commit** (`commit`) — Applying a change locally at once (optimistic), queueing it for the server and
recording its inverse for undo.

**Inverse** (`invert`) — The change that undoes another change, computed from the state before it.

**Snapshot** (`Snapshot`) — All projects, entries and notes, as loaded from `GET /api/snapshot`; the
`['snapshot']` query in TanStack Query.

**Change mutation** — The `['change']` TanStack Query mutation that sends one change. All share one
scope, so changes reach the server in the order they were made.

**Change log** (`changes` table, `HistoryEvent`) — Every change the server applied, in order: when, what
the user did (its **label**, e.g. "Paste 5 rows") and each touched row before and after
(`HistoryRecord`). Append-only; restores and undos are new events. Data from before the log has
**reconstructed** events at its creation time ("From before the log").

**Changes** (time machine, `ChangesPanel`) — The header button / `H` key that opens the scrub bar over
the change log. Scrubbing shows an **earlier version** in every view, with entries popping in and out.
Play runs through the changes in order. While an earlier version is shown, editing is paused.

**Position** — How many changes of the log are applied: `0` is before the first change, the last one is
**now**.

**Restore this version** — Makes the data look like the version shown, as one undoable change (locked
entries are kept as they are).

**Backup** — A copy of a database file on a computer: one per day of each database (last 30) and one
before each migration, in `data/backups/` or `TIME_BACKUP_DIR`. On Cloudflare, Durable Objects'
point-in-time recovery instead.

## Accounts

**Account** (`Account`, `users` table) — A person who signs in: an email, and maybe **passkeys**. No
passwords. Every account has its own hours — its own **time database** — so nobody sees anyone
else's. Shown in the sidebar's footer; the **account dialog** (`AccountDialog`) adds and removes
passkeys, downloads a copy, signs out and **deletes the account** (with its hours,
after typing its email; on a computer the file is moved to `backups/` as `deleted-…`, not erased).

**Sign in** / **Sign out** — The sign-in page (`SignIn`) comes before the app: sign in with a passkey,
or type an email and get a **sign-in code**. There's no separate sign-up: the first sign-in to an
email makes its account. Signing out ends the session on this browser.

**Sign-in code** / **Sign-in link** (`email_codes` table) — What the **sign-in email** brings: six
digits to type on the sign-in page, and a link (`/#signin=…`) that signs in wherever it's opened.
Either works once, for 15 minutes. On a computer there's no email: the code is printed in the
terminal running Time.

**Passkey offer** — Right after an account is made, the app asks "Add a passkey?" once.

**Passkey** (`Passkey`, `passkeys` table) — A WebAuthn credential kept by the device or password
manager (fingerprint, face or screen lock). Signs in without typing anything; also offered in the
email field's suggestions (**passkey autofill**). Named after where it was made ("Chrome on macOS").
Any of them can be removed: a sign-in code always gets you back in.

**Session** (`sessions` table, `time_session` cookie) — A signed-in browser. Lasts 90 days from its last
use.

**Accounts database** — Accounts, passkeys, sessions and sign-in codes of everyone: `data/accounts.sqlite` on a
computer, the `AccountsObject` Durable Object on Cloudflare.

**Time database** — One account's projects, entries, notes, change log and calendars:
`data/users/<id>.sqlite` (or `data/time.sqlite`, the **hours from before accounts**, which the first
account gets) on a computer, a `TimeObject` Durable Object on Cloudflare.

**Copy of your hours** (`AccountExport`, `/api/export`) — Everything in an account as one JSON file
(**Download a copy**). **Import a copy** reads one into an empty account, exactly as it was — how
hours move from a computer to time.freiste.com.

## Mascot

**Cat** (`Cat`) — The app's mascot: a little pixel-art cat that walks along the bottom of the window,
turns at the edges and sits down now and then. While a floating dialog is open it jumps up onto the
dialog's top edge and walks there instead, and jumps back down when it closes. Floor and dialog top are
both a **Ledge** (`Ledge`). It never takes a click, and sits still on the floor when the system asks for
reduced motion.

## Looks

**Theme** (`Theme`) — How the app looks: **dark**, **light** or **Pink**. The moon/sun/heart button at the
bottom of the sidebar (and "Switch theme" in the command menu) goes to the next one; the choice is
remembered.

**Pink** — The dreamy theme: blush and rose colours, a heart on the **now** line, and **Love Hearts**.

**Love Hearts** (`LoveHearts`) — Soft pink hearts drifting up over the app in the Pink theme. They never
take a click, and stay still where the system asks for reduced motion.
