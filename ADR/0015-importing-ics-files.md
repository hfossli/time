# 0015 — Importing calendars from .ics files

- Status: accepted (extends 0013)
- Date: 2026-12-02

## Context

Some calendars can't be subscribed to: a work account may block publishing or secret addresses but
still allow exporting the calendar as an .ics file. Checking hours against such a calendar should be
as easy as dropping the latest export on the app.

## Decision

- **Calendars have a source.** `source` is `url` (subscribed, ADR 0013) or `file` (imported); migration 8
  adds it, along with `file_name` and `feed_name`. Imported calendars keep the file's text in `feed`, like
  the last fetched copy of a subscription, and are never fetched. Their events show exactly like
  subscribed ones (meetings, Track, untracked counts).
- **Drop anywhere, or choose a file.** Dropping files on the window (`CalendarDrop`) or choosing one in
  the calendar dialog imports them.
  - Only drags that carry files react, so dragging entries in the views is unaffected.
  - An overlay says what dropping does.
  - The browser reads the file and posts its text to `POST /api/calendars/import`.
- **A newer export updates, it doesn't duplicate.**
  - The import replaces the imported calendar with the same name in the file (`X-WR-CALNAME`), or else
    the same file name, so `work (1).ics` from the Downloads folder updates "Work".
  - The calendar's dialog can also replace a specific one.
  - The whole copy is replaced: events left out of a newer export disappear.
- **Naming.** A new import is named after the calendar in the file (or the file), unless a name is
  given in the dialog. The name and color can be changed later, as for subscriptions.

## Consequences

- No address, no network: works for calendars that can only be exported.
- An imported calendar is as fresh as its last export. Its dialog says when it was imported.
- The export's range decides what's shown. Exporting "the next 30 days" hides older meetings once a
  newer export replaces it, so export a range that covers the period you're checking.
