# 0018 — Notes at a time of day; entries, notes and meetings side by side

- Status: accepted (extends 0007 and 0013)
- Date: 2026-12-03

## Context

Private notes were for whole days. Dragging a time range in the week view and switching to "Private
note" dropped the time, so the note landed in the day's lane. Separately, calendar meetings were drawn
behind entries (ADR 0013): a tracked meeting was hidden by the entry that tracked it, which defeats
comparing the two.

## Decision

- **A note can have a time of day.** `Note.time = { start, end }` in minutes after midnight, the same on
  each of its days (a note spans days, so an instant wouldn't do); null for the whole day. Migration 9
  adds `notes.start_min` / `end_min`; the schema requires `end > start`.
  - The track dialog's note mode gets a **Time** field: a dragged range carries over, "9-11" can be
    typed, and **All day** clears it. Editing a timed note brings its time back into the days grid.
- **Timed notes are drawn in the hour grid** (`.tg-note`, note colors); whole-day notes stay in the
  lane. The month view shows a timed note's start time. The draft preview (src/store/draft.ts) draws a
  timed note at its time too.
- **Side by side, by kind.** Each day column lays out entries, timed notes and meetings together with
  `layoutGroups` (src/lib/layout.ts). Where blocks of different kinds overlap, each kind gets its own
  share of the width: entries left, notes, meetings right. Within a kind, overlaps share as before.
  A block with nothing of another kind around it keeps the full width.
  - Meetings are no longer behind entries, so they take pointer events. A click on an untracked
    meeting tracks it; a drag starting on one still creates time.

## Consequences

- Nothing hides anything. Where time is busy the columns get narrow, and titles are cut short, as in
  any calendar; the tooltip and the dialog have the full text.
- Change-log records from before migration 9 have notes without `time`, read as whole-day notes.
