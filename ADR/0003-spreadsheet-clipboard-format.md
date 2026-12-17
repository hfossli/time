# 0003 — Spreadsheet clipboard format and cell semantics

- Status: accepted (blank-cell and new-row rules amended by 0008; Duration format superseded by 0012)
- Date: 2026-12-01

## Context

"The table should be super easy to copy paste to and from Excel and Google Sheets." Both apps put
tab-separated text on the clipboard (cells with tabs/newlines/leading quotes are quoted, `""` escapes a
quote), plus HTML. Their date/number parsing depends on locale; Norwegian Excel uses `,` as decimal
separator and `SANN/USANN` for booleans.

## Decision

- Copy writes `text/plain` TSV with Excel-style quoting and `text/html` `<table>`; paste reads
  `text/plain`. Clipboard events are handled with `copy`/`cut`/`paste` listeners while the table has focus,
  so no permission prompt is needed.
- Cell formats are chosen to be unambiguous in every locale and to parse back losslessly:
  Date `YYYY-MM-DD`, times `HH:MM` (24h), Duration `h:mm`, Billable `Yes/No`, Project by name.
  We do not emit decimal hours (the decimal separator differs by locale).
- Parsing is forgiving (`src/lib/parse.ts`): many time, duration, date and boolean spellings, in English,
  Norwegian and Swedish; numeric dates use the browser locale's day/month order unless unambiguous.
- Paste rules (`src/lib/table.ts`):
  - A header row (≥ 2 recognized column names, or a single recognized name over more rows) maps columns by
    name in any order; unknown columns are ignored. Otherwise columns map by position from the active cell.
  - Pasting always writes from the active row downward; rows past the end are created. With no selection
    (or on the "new entry" row) it appends.
  - A single value pasted over a larger selection fills it.
  - New rows without a start time start where the row above ends (same day) or at 09:00.
  - Empty cells never clear Date/Start/End/Duration. End wins over Duration when both are given.
  - Unknown project names create projects. Unparseable cells are reported and skipped; the rest of the row
    is applied.
- Select-all (⌘A) or a column-header selection copies with a header row so a sheet pasted back is
  recognized by name.

## Consequences

- Copy → edit in Sheets → paste back over the same rows is a no-op when nothing changed (tested).
- Pasting over existing rows overwrites them; undo (⌘Z or the toast) reverts the whole paste.
