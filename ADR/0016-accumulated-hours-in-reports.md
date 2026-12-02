# 0016 — Accumulated hours in Reports, against the period before

- Status: accepted (with 0014)
- Date: 2026-12-02

## Context

The hours chart (ADR 0014) shows each day on its own. For billing per month the question is often
another one: how many hours do I have so far, and am I on track compared with last month?

## Decision

- **A running total.** The report period's hours, added up day by day (`accumulation` in
  src/lib/chart.ts). The line starts from zero and stops at today; days still to come aren't drawn.
- **Against the period before.** The previous period of the same kind (`shiftRange(range, -1)`:
  October for November, last week for a week, the span before for a custom span), lined up by day
  number. When the previous period is longer (31 days before 30), its line ends with the current
  period, and its total is still used once the current period is over.
- **A one-line verdict.** While the period runs: "4.25 h ahead of November at this point". Once it's
  over: "98.5 h more than October". Nothing is said when there's nothing to compare with.
- **Emphasis, not categories.** The period is the accent line with a 10% wash; the previous period is a
  thinner gray line.
  - The pair was checked with the palette validator on both surfaces. The dark gray is a step darker
    (`#6f6f77`) to keep the two apart.
  - End labels in text colors with a surface halo; the gray one is left out where it would collide.
  - A crosshair tooltip on hover and arrow keys (billable hours included), and a table view.
- **SVG drawn in pixels** from the measured width (`useWidth`), so the 2px lines stay crisp. Still no
  chart library.

## Consequences

- Day-number alignment compares "the 18th" with "the 18th", not weekdays, so weekends drift between
  months. That's simple and good enough for a monthly pace check.
- The project filter applies, as everywhere in Reports.
