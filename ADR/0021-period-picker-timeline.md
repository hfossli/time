# 0021 — The period picker is a timeline of years

- Status: accepted (refines 0010's period picker and 0020)
- Date: 2026-12-04

## Context

The period picker showed one year at a time, with ‹ 2026 › above it to change the year. A period could
not cross New Year (December to January), nor cover two whole years: everything picked had to be
inside the year on screen.

## Decision

- The picker is a **timeline**: the years side by side in a sideways-scrolling strip, each one year
  wide (a little less, so the years either side peek in). It covers the first year with time (at least
  two years back) to next year, and always the period picked (`pickerYears`).
- The year moves into the timeline as its top row: the year with its total (amount · hours). Click it
  to pick the year; its name stays in view while the year is scrolled past (`position: sticky`).
- Clicking, Shift+clicking and dragging work across years, since every cell carries its days
  (`data-from`/`data-to`): December 2025 → January 2026, or 2025 → 2026.
- A drag past the timeline's side scrolls it along, faster the further out (`edgeSpeed`, a
  `requestAnimationFrame` loop), and keeps extending to the cell at the edge — on the row the drag
  started on when the pointer leaves the strip above or below.
- A vertical mouse wheel scrolls sideways; ‹ › in the picker's head scroll a year. The picker opens on
  the period's year (or centred on a period spanning years); a preset out of sight is scrolled to.
- No frames (2026-12-04): the dialog is the only box. The timeline runs to the dialog's sides and
  fades out there (`mask-image`, which also softens a year's name cut off at the edge); the only lines
  are between years and between months. The native scrollbar is hidden — it overlaid the frame's
  border and the weeks — and a slim scrollbar of its own sits below the timeline: drag the handle, or
  press beside it to jump there.
- Each year is its own grid (not one grid of all the days): the selection band is drawn per year,
  open at a year's border when the period goes on.

- Performance (2026-12-04; measured at 4× CPU slowdown: scrolling 81 → 16 ms a frame, a drag step
  ~45 → ~16 ms to the next frame, opening 346 → ~170 ms):
  - scrolling doesn't render: the scrollbar's handle is moved on the element in the `scroll` handler,
    not through React state;
  - the side fades are overlays in the dialog's colour, not a `mask-image` on the scrolling strip
    (which repainted it on every frame);
  - cells are placed by percentages of the year's days (`left`/`width`), not on a 365-column grid;
  - a year (`YearTrack`, memoized) gets the period only when the period touches it, so a pick
    re-renders one or two years; their cells' labels, tooltips and places are built once
    (`yearCells`) and only the in-period classes change;
  - years out of sight skip layout and paint (`content-visibility: auto`);
  - no reading of positions on every drag step (that forced a layout each time);
  - date formatters are made once (`dateFormat` in `src/lib/time.ts`): `formatDays` made two per
    call, ~130 per year rendered.
- The dialog has no title row: the picker is what it's about; Cancel and Esc close it.

## Consequences

Any period can be picked. Week numbers and quarters repeat across years, so they're told apart by
their year (`.pp-track[data-year]`, `data-quarter="2026-Q4"`). Touch still drags to pick; scrolling
on touch is by the ‹ › buttons.
