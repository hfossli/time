# 0007 — One track dialog with quick entry; private notes on days and entries

- Status: accepted (auto placement replaced by untimed entries in 0008)
- Date: 2026-12-01

## Context

Logging a day should be as fast as "tap Thursday, type 8, Enter". People also log several days at once
("9–5 these three days", "8 hours Mon–Wed") and want private notes — about a day, a span of days, or one
entry — that never end up in what they copy to a client.

## Decision

- One dialog (`TrackDialog`) for creating and editing time and notes, opened with a list of **slots**
  (days, each with an optional time range). Entry points: week-day headers (tap or drag), week grid
  drag (one range applied to every dragged day), month cells (click or drag), `C`.
- A single **quick entry** input, placeholder "8 hours", parsed on every keystroke (`src/lib/quick.ts`):
  duration, time range, project (full name, `#prefix`, or a leading first word that matches exactly one
  project), `$`, and `Note:`; the rest is the description. Bare numbers count as hours only when ≤ 24
  and no number with a unit is present.
- Feedback: recognized tokens are highlighted inside the input (a mirror layer behind a transparent
  input) and the corresponding pills switch to an accent style with a check mark and a short pop
  animation. Missing information is only shown as an error after a save attempt.
- New time defaults to the last used project, description and billable flag (localStorage), shown with
  a history icon. Editing a pill strips the competing token from the input, so the effective value is
  always "typed text, else pill".
- The date is always required (≥ 1 slot); a time range is optional. Untimed slots are placed after the
  day's last entry, else 09:00 (`resolveSlots`), shown as placeholder times marked "auto".
- Private notes: `Entry.note` (a column) for one entry; `Note { text, days[] }` (tables `notes` +
  `note_days`) for one or more days. Note mode is entered by typing `Note:` or pressing **Private note** (the typed text carries over;
  Enter saves, Shift+Enter adds a line);
  editing an entry offers "Attach to: This entry | <day>". Notes are excluded from table copy and CSV.

## Consequences

- Every new way to create time is just `track(days, range?)`.
- Dates in notes are local calendar days (strings), deliberately not timestamps.
