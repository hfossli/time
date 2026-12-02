# 0009 — Locked entries

- Status: accepted
- Date: 2026-12-01

## Context

Once hours are invoiced or reported they shouldn't change by accident — a stray paste, a drag in the
calendar, a fill over a selection.

## Decision

- `Entry.locked` (migration 4). Locked entries can't be changed or deleted; the only allowed change is
  unlocking (optionally together with other edits, as the track dialog does when you switch the lock off
  and save).
- Enforced in three layers: the UI (read-only dialog, no dragging, table writes skip locked rows and say
  so), the store (`saveEntries` / `deleteItems` keep locked entries and toast), and the server
  (`assertUnlocked` in `server/repo.ts` refuses with 422).
- Toggled like Billable: table column (Space/Enter/click, all selected rows), dialog pill, quick menu
  (Lock/Unlock + Delete, Delete counts only unlocked entries). Pasted/cleared blanks never unlock.
- Unlocking more than one entry goes through a confirmation dialog (`confirmAction`).
- A running timer can't be locked. A project with locked entries can't be deleted.
- Private notes moved from the padlock icon to a sticky-note icon so the padlock means "locked".

## Consequences

- Undo history may contain steps that touch an entry that was locked later; replaying them is refused by
  the server like any other change (error toast, state refetched).
