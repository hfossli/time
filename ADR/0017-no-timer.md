# 0017 — No timer: Time logs hours, it doesn't record them

- Status: accepted (supersedes the timer parts of 0002's examples and of the top bar)
- Date: 2026-12-03

## Context

The top bar had a "What are you working on?" field that started a timer, with `S` to start or stop,
"Start/Stop timer" in the command menu, and "Continue" in the entry dialog. In practice time is
logged after the fact: dragged in the calendar, typed as "Acme 6.5", or pasted from Excel. Recording
time as it happens is a different job, better done by a dedicated app.

## Decision

- Remove the timer and every way of starting one: the top-bar field, `S`, the command-menu items, the
  dialog's "Continue (start a timer like this)", and `startTimer` / `stopTimer`.
- Keep the data model's running entries (`end = null`, at most one): data from before may have one.
  It still counts up to now in the views and reports, and the track dialog can give it an end.
- The top bar keeps Today, ‹ ›, the period, the table's period buttons and an icon for Changes. All
  controls are the same height (28px).

## Consequences

- A quieter top bar and one less concept.
- Running entries can only appear in old data or from another client of the API. The import, paste
  and dialog paths never create them.
