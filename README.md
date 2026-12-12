# Time

A calm, fast time tracker. Sign in with email and password; everyone's hours are private, each
Account in a SQLite file of its own.

![Week view](screenshots/week-dark.png)

## Quick start

Needs Node 24+ and pnpm.

```sh
pnpm install
pnpm dev        # http://localhost:5173 — create an account on the sign-in page
```

Want something to look at first? `pnpm seed` fills an empty database with a few weeks of demo data
(it belongs to the first account that signs up).

## What it does

- **Month, week, day and table views.** Drag in the calendar, type "Acme 6.5 design review", or paste
  a whole week straight from Excel or Google Sheets. (Time logs hours; it doesn't run a stopwatch.)
- **Reports** per calendar month (or any period) with hourly rates, billable amounts, a chart of the
  hours, and copy / CSV for invoicing.
- **Changes:** scrub back through every edit in any view, and restore an earlier version.
- **Calendars:** subscribe to your calendar's secret iCal address — or drop an exported .ics file on
  the app — and see the meetings you haven't tracked yet.

## Your data

Everything is in `data/` (git-ignored): `accounts.sqlite` with the accounts, `time.sqlite` for the
first account (what was there before accounts existed stays theirs) and `users/<id>/time.sqlite` for
the rest. A copy of each goes to a `backups/` folder every day. Set `TIME_BACKUP_DIR` to a synced folder
(iCloud Drive, Dropbox) to keep one off the machine as well. `TIME_DB=/path/to.sqlite` uses another
data folder; `TIME_SIGNUP=closed` stops new sign-ups.

## Development

```sh
pnpm check                             # types, lint, formatting, unit tests
pnpm exec playwright install chromium  # once, for the browser tests
pnpm e2e                               # end-to-end tests (regenerates screenshots/)
pnpm build && pnpm start               # production server on http://127.0.0.1:4321
```

How it fits together: [ARCHITECTURE.md](ARCHITECTURE.md), the vocabulary: [GLOSSARY.md](GLOSSARY.md),
decisions: [ADR/](ADR/README.md), working on it: [AGENTS.md](AGENTS.md).
