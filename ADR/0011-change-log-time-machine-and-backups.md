# 0011 — Change log, the Changes time machine, and backups

- Status: accepted
- Date: 2026-12-02

## Context

Real hours now live in the app, pasted to and from Excel. An edit or delete in the wrong place
replaces data for good. Undo only reaches back through one browser session. Nothing protects against
a deleted or broken database file. We want to see how the data got where it is, and get any earlier
version back.

## Decision

**A change log on the server.**

- Table `changes` (migration 6). `applyChange` (server/repo.ts) runs one transaction that:
  - reads every row the change can touch, including entries a project deletion clears;
  - applies the change;
  - reads those rows again;
  - appends one row: `at`, the client's `label` ("Paste 5 rows", "Undo Delete entry"), and the
    records that changed (`{ kind, id, before, after }` as JSON).
- Saves that change nothing (only `updatedAt` moves) aren't logged. Failed changes roll back with
  their log row.
- The log is append-only. Restores and undos are new rows.
- `/api/change` takes an optional `label`. `GET /api/history` returns the log together with the
  snapshot it leads to.

**Data from before the log.** Migration 6 gives each existing row a creation event at its
`createdAt`, as it looks now. Rows created together share an event. These events are marked
`reconstructed`. Earlier edits and deletes weren't recorded, and the UI says so ("From before the
log").

**The time machine is client-side replay** (src/lib/history.ts, src/store/timeMachine.ts).

- `moveThrough` sets touched rows to their `after` values going forward and their `before` values
  going back. Scrubbing applies only the events between two positions.
- "Now" is the server snapshot, so a gap in the log can't make the present wrong.
- While an earlier version is shown, `useData` reads it instead of the live query (src/store/past.ts).
  Every view, the sidebar and Reports show that version with no per-view code.
- Changes are blocked (commit, undo/redo, track and project dialogs) with a "Back to now" toast. A view
  that let you edit a past version would be ambiguous.
- Positions are by change, not by time: every change gets one step and there is no zoom. The bar draws
  one tick per change, taller for bigger changes, colored by add, edit or delete.
- Pop animations use the Web Animations API on `[data-entry-id]` / `[data-note-id]` elements
  (src/views/changeAnimations.ts):
  - appearing entries pop in, with a stagger so a pasted week pops in one by one;
  - changed entries pulse;
  - removed entries shrink away from a fixed-position copy.
- The view follows a change to its days when none of them is visible.

**Restore** commits `restoreChange(now, then)` as one undoable change.

- Locked entries it would have to change are left alone.
- A restored running timer is upserted last, so the one-timer index holds at every step.

**Backups** (server/backup.ts).

- `VACUUM INTO` writes a consistent copy while the database is in use: one per day (`time-YYYY-MM-DD.sqlite`,
  last 30 kept) and one before a migration changes an existing database (`time-before-vN-….sqlite`).
- Copies go to `backups/` next to the database, or `TIME_BACKUP_DIR`. Point it at iCloud Drive or
  Dropbox for an off-machine copy.
- `TIME_BACKUP=off` disables the daily copy; in-memory databases are never copied.

## Consequences

- Every change also writes its before/after rows: a large paste stores its rows twice. For one person's
  hours that's kilobytes a day. If the log ever gets large, it can be compacted (e.g. into a snapshot
  event) without changing the replay model.
- The log rows carry full copies of private notes. They stay local, like the database itself.
- Opening Changes loads the whole log. That's fine for years of single-user data; a paged
  `/api/history?after=` can come later.
- Anything that writes outside `applyChange` (none today) would bypass the log. Replay still starts
  from the real snapshot, so it would only show up as a wrong past.
