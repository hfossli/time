# Time

A calm, fast time tracker. Sign in with a passkey or a code sent to your email — no passwords;
everyone's hours are their own. Use it at **https://time.freiste.com**, or run it on your own machine, where it keeps the
hours in SQLite files.

![Week view](screenshots/week-dark.png)

## Quick start

Needs Node 24+ and pnpm.

```sh
pnpm install
pnpm dev        # http://localhost:5173 — sign in with your email; the code shows up in the terminal
```

Want something to look at first? `pnpm seed` makes the account demo@example.com with a few weeks of
demo data.

## What it does

- **Month, week, day and table views.** Drag in the calendar, type "Acme 6.5 design review", or paste
  a whole week straight from Excel or Google Sheets. (Time logs hours; it doesn't run a stopwatch.)
- **Reports** per calendar month (or any period) with hourly rates, billable amounts, a chart of the
  hours, and copy / CSV for invoicing.
- **Changes:** scrub back through every edit in any view, and restore an earlier version.
- **Calendars:** subscribe to your calendar's secret iCal address — or drop an exported .ics file on
  the app — and see the meetings you haven't tracked yet.

## Your data

On your machine everything is in `data/` (git-ignored): `accounts.sqlite`, and a database per account
in `users/`. Hours from before there were accounts stay in `data/time.sqlite` and belong to the first
account you create. A copy of each goes to `data/backups/` every day; set `TIME_BACKUP_DIR` to a synced
folder (iCloud Drive, Dropbox) to keep one off the machine as well. `TIME_DATA=/path` uses another
folder, and `TIME_SIGNUP=closed` stops new accounts.

**Moving your hours** to time.freiste.com (or anywhere): Account (bottom left) → **Download a copy**,
then sign in there and **Import a copy** into the new, empty account.

## Development

```sh
pnpm check                             # types, lint, formatting, unit tests
pnpm exec playwright install chromium  # once, for the browser tests
pnpm e2e                               # end-to-end tests (regenerates screenshots/)
pnpm build && pnpm start               # production server on http://127.0.0.1:4321
pnpm e2e:worker                        # the same tests against the Cloudflare Worker
```

Pushing to `main` runs the checks and the tests on GitHub and deploys to Cloudflare
(`.github/workflows/ci.yml`, ADR 0023).

How it fits together: [ARCHITECTURE.md](ARCHITECTURE.md), the vocabulary: [GLOSSARY.md](GLOSSARY.md),
decisions: [ADR/](ADR/README.md), working on it: [AGENTS.md](AGENTS.md).
