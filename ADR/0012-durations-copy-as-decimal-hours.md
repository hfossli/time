# 0012 — Durations are copied as decimal hours

- Status: accepted (supersedes the Duration format of 0003)
- Date: 2026-12-02

## Context

ADR 0003 copied durations as `h:mm` (`2:00`) so that no locale's decimal mark could get them wrong.
In practice Excel reads `2:00` as a time of day (02:00), not as a number of hours. It doesn't sum like
hours, and a rate × hours formula gives nonsense. People paste the table into Excel to do sums and
invoices, so a duration needs to arrive as a number.

## Decision

- Copy, Copy all and CSV give durations as **decimal hours**: `2`, `1.5`, `1.33`. They use the browser
  locale's decimal mark (`1,5` in Norway) and no thousands grouping (`sheetNumber`, as the reports
  export does).
- Rounded to 2 decimals. That's within 0.3 minutes of the exact value, and pasting back rounds to the
  minute (`parseDuration`), so a copy → paste round trip still changes nothing.
- The table itself still shows `h:mm`, and editing a duration cell starts from `h:mm`. Pasting accepts
  both forms, as before.

## Consequences

- Excel and Sheets sum the Duration column as hours directly.
- Seconds (from a timer) are lost in the copy, as they were with `h:mm`.
- If the browser and Excel use different locales (e.g. an English browser with Norwegian Excel),
  Excel may read `1.5` as text. We follow the browser locale, which is the best signal we have.
