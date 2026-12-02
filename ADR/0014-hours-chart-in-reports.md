# 0014 — An hours chart in Reports, in the projects' own colors

- Status: accepted
- Date: 2026-12-02

## Context

Reports list totals per project, task, month and week. How the hours are spread over the period
(days without time, heavy weeks, which project took a week) is hard to see in tables.

## Decision

- **Form.** Stacked columns of hours per day, week or month of the report period, one stack per
  column, projects stacked biggest first (`hoursChart` in src/lib/chart.ts).
  - The unit follows the period: days up to a month, weeks up to ~4 months, months beyond.
  - The others can be picked while they give 2–62 columns. The pick resets when the period changes.
- **Color follows the project.** Columns use each project's own color, as everywhere else in the
  app, rather than a separate chart palette.
- **Readable even where colors are close.** The project palette is user-assigned. It fails a
  categorical palette check: grey next to blue is too close, and some hues are very light on dark.
  So identity never rests on color alone:
  - 2px surface gaps between segments;
  - a fixed stacking order;
  - a legend;
  - a tooltip listing every project;
  - a table view with every number.
- **Few series.** At most 6 projects on their own; the rest fold into "N other projects" (one
  project alone is never folded). "No project" and "other" get neutral greys.
- **Plain HTML/CSS, no chart library.** A grid of columns with flex stacks and a hand-made axis
  (`hourTicks`).
  - Marks follow the usual chart specs: ≤ 24px columns, a 4px rounded top, square on the baseline,
    hairline grid.
  - Hover or arrow keys show a column's tooltip (values first, a short line in the project's color).
  - A click drills in: a day opens the day view; a week or month becomes the report period.
- Same data as the rest of the report: the sidebar project filter applies, and a running timer
  counts up to now.

## Consequences

- No dependency and full control over the look, at the cost of writing axis and tooltip logic.
- If someone gives two projects near-identical colors, the chart still reads through the legend,
  tooltip and table.
