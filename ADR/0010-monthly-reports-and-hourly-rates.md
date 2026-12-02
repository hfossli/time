# 0010 — Monthly reports and hourly rates

- Status: accepted
- Date: 2026-12-01

## Context

Clients are billed per calendar month. To invoice, you need each month's hours per client (project),
how many of them are billable, and what that comes to at the client's hourly rate — plus the task
breakdown to put on the invoice, in a form that pastes into a spreadsheet.

## Decision

- **Rates live on the project**: `Project.rate` (per hour, nullable = no rate) and `Project.currency`
  (ISO 4217, default `NOK`) — migration 5. Set in the project dialog, or from the report ("Set rate").
  A new project gets the currency most of your rated projects use (`defaultCurrency`).
- **A month is the month of the entry's `day`** (its local calendar day), the same day every other view
  uses. An entry that crosses midnight at the end of a month counts in the month it starts.
- **Amount = billable hours × rate, rounded to cents**, per project line (what an invoice says) and per
  task. Hours are shown and exported as **decimal hours** (7.5, not 7:30) because that's what gets
  multiplied by the rate. A running timer counts up to now.
- Billable time on a project without a rate (or without a project) is **not guessed at**: it's left out
  of the amount and called out in a notice. Several currencies are totalled separately, never converted.
- The report is computed on the client from the snapshot (`src/lib/report.ts`, pure and unit tested);
  there's no report endpoint or stored report. It respects the sidebar project filter like other views.
- **A report covers a period of whole days**, a month by default. Any week, quarter, year or span can be
  picked in a period picker (click, Shift+click, drag across a timeline of quarters, months and weeks),
  and a period with several months or weeks is broken down by them.
- Export (Copy / CSV) is a **flat sheet, one row per month, project and task** — a period is split into
  its calendar months even when it's a week or a custom span — so each month can be invoiced on its own
  and several exports can be pasted under each other and summed or pivoted. Numbers use the locale's
  decimal mark.

## Consequences

- Rates aren't versioned: changing a project's rate reprices earlier months too. Lock invoiced entries
  (ADR 0009) to protect the hours; if rates change often, rate history (a rate with a "from" month) is
  the next step.
- Rates are stored as REAL. Amounts are rounded to cents when computed, which is precise enough for
  invoices of any realistic size.
