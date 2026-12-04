# 0020 — The table's period is picked from its title

- Status: accepted (replaces the table's Week/Month/Year/All/Custom buttons)
- Date: 2026-12-04

## Context

The table had its own period buttons in the top bar — Week, Month, Year, All and Custom — while the
month, week and day views pick their period from the title (a month, week or day picker). Two ways to
do the same thing, and Custom already opened the period picker, which can pick every one of the others.

## Decision

- The table shows one period of days, `ui.tableRange` (`DayRange | null`, `null` = all time), like
  Reports' `reportRange`. The `tableUnit` (week/month/year/all/custom) is gone.
- The title ("2026", "December 2026", "Q4 2026", "1 Oct – 30 Nov 2026", "All time") is a button that
  opens `RangeDialog`, the period picker, with **All time** next to Cancel.
- It starts on this year. ‹ › / `[` `]` step by the period's own kind (`shiftRange`); Today / `T` goes
  to the period of that kind around today (`periodAround`).
- It's remembered as `tablePeriod` (a new preference key, so earlier Week/Month choices don't carry
  over and everyone starts on the year): a whole week, month, quarter or year comes back as the
  current one, a span exactly as it was.
- The table and the calendar views keep each other in view: picking or stepping a table period moves
  the shared date to its first day (unless the date is already in it); switching to the table, or the
  Changes panel following a change, with a date outside the period moves the period to the one of the
  same kind around that date (`goToDate`).

- Reports does the same (2026-12-04): its title opens the same dialog (`{ kind: 'period', target:
  'reports' }`, "Show report", no All time), and the picker no longer sits at the top of the page.

## Consequences

One way to pick a period across all views. The table can now show quarters with ‹ › stepping by
quarter. A remembered span stays put across days, which is what a span is for.
