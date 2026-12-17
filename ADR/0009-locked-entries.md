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

## Amendment (TIM-14): editing a locked entry on purpose

Unlock → edit → lock → Save used to drop the edits (the dialog turned read-only again and Save just
closed it). Now the track dialog has **Edit…** on a locked entry, behind a confirmation; once approved
(or after switching the lock off there) it stays editable and Save keeps the entry locked. The change
lists those entries in `Change.editLocked`; `assertUnlocked` skips exactly those, so accidental
changes are still refused. Undo/redo carry the same list (`invert` copies it). `Modal` closes only the
topmost dialog on Escape, since the confirmation opens over the track dialog.

Several selected entries can be edited together in the track dialog too (**Edit N entries…** in the
quick menu, `TrackInit` kind `entries`). Fields they don't share are "Mixed" and only change when set
(`src/lib/group.ts`); locked ones in the selection go through the same **Edit…** confirmation and
`editLocked`. Read-only, the dialog can still lock the unlocked ones.

## Consequences

- Undo history may contain steps that touch an entry that was locked later; replaying them is refused by
  the server like any other change (error toast, state refetched).
