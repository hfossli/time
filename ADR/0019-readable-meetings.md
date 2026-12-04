# 0019 — Readable meetings: strips for tracked ones, a card for every one

- Status: accepted (refines 0013 and 0018)
- Date: 2026-12-03

## Context

Since meetings sit beside entries (ADR 0018), a meeting overlapping an entry gets half a day column,
about 75px in the week view. Titles were cut to a few letters. Room was kept for a Track button even
when there was none, and tracked meetings were faded to 55%. Short meetings had one line, with no way
to read them in full.

## Decision

- **Tracked (and free) meetings are strips**: a 5px bar in the calendar's color at the day column's
  right edge, beside the entries that cover them, with the entries keeping their width. Most meetings
  that overlap entries are exactly these, and checking what isn't tracked doesn't need their text.
- **Meetings to act on (untracked, upcoming) stay blocks** beside the entries, readable:
  - normal text color on a plain tint, not faded;
  - the title wraps over as many lines as the block's height allows;
  - room for the track button only when there is one, and it's a small **+**.
- **A card for every meeting** (`MeetingCard`): the full title, day, time and duration, place, calendar
  and whether it's tracked, beside the meeting. It shows on hover, after a short delay so passing over
  doesn't flash. A click, tap or Enter keeps it open, for strips and all-day chips too. It has **Track
  this meeting** when the meeting isn't tracked. A drag that starts on a meeting still creates time.
- A meeting's **+** tracks it in one go. A click on the meeting no longer tracks it; it opens the card.
- Revised (2026-12-04): with the card already on hover, a click that only kept it open did nothing
  you could see. A click now acts on the meeting (`actOnMeeting`): one not tracked yet is tracked (the
  track dialog, filled in from it); a tracked one opens the entry that covers most of it. A tap on a
  touch screen (no hover there) and Enter still show the card, which has Track / Open entry, and the
  card on hover says what a click will do.

## Consequences

- Untracked meetings, the ones to act on, are what you read first. Tracked ones stay visible as
  colored strips.
- Every meeting can be read in full, whatever its size.
