# 0008 — A time of day is optional; day and duration are required

- Status: accepted (amends 0003 and 0007)
- Date: 2026-12-01

## Context

Entries were stored as a start and an end instant. Logging "8 hours on Tuesday" — from the track dialog
or by pasting a column of dates and hours — had to invent times (09:00, stacked after the previous
entry). Those made-up times showed up in the table and in copies to Excel. People think of a timesheet
as _date + hours_, with times only when they matter.

## Decision

- `Entry` gets `day` (`YYYY-MM-DD`, required) and `duration` (ms, required); `start`/`end` become
  optional. Untimed: both null. Timed: both set, `duration = end − start`. Running: start set, end null.
- `normalizeEntry` keeps `day`/`duration` consistent with the times for every committed change; the
  server recomputes timed durations and checks `end ⇒ start` and `end ≥ start`.
- Migration 3 rebuilds `entries` (SQLite can't drop NOT NULL in place) and gives existing rows their
  local day and duration. The one-running-timer index now requires `start_at IS NOT NULL`.
- Nothing invents times any more: the track dialog creates untimed entries for days without a range,
  and pasted rows without Start/End stay untimed. A row created without a duration has `duration = 0`,
  shown as _required_ in the table and counted in the footer, so sheets can still be pasted one column at
  a time.
- Table writes have two modes: **keep** (paste — blanks never clear date/times/duration) and **clear**
  (⌫ or typing an empty value — clearing Start/End removes the time of day, clearing Duration leaves it
  required). Typing over a multi-cell selection fills every selected cell.
- Calendars: timed entries in the hour grid; untimed entries in the lane under the week/day headers and
  as chips in the month view. Totals count an untimed entry fully on its day.

## Consequences

- Copying to Excel gives exactly what was entered: empty Start/End for hours-only rows.
- Code that needs times must check `start !== null` (`isTimed`, `isRunning` in `src/lib/entry.ts`).
