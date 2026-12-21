# Architecture decision records

One file per decision: `NNNN-short-title.md` with Status, Date, Context, Decision, Consequences.
Supersede rather than edit accepted decisions.

- [0001 — SQLite via `node:sqlite`, API in the same process as Vite](0001-sqlite-with-node-sqlite-in-one-process.md)
- [0002 — One write path: change sets, optimistic updates, undo by inverse](0002-change-sets-optimistic-updates-and-undo.md)
- [0003 — Spreadsheet clipboard format and cell semantics](0003-spreadsheet-clipboard-format.md)
- [0004 — Oxc-based toolchain](0004-oxc-toolchain.md)
- [0005 — Hono with zod validation and a typed RPC client](0005-hono-zod-typed-client.md)
- [0006 — TanStack Query for server state](0006-tanstack-query-for-server-state.md)
- [0007 — One track dialog with quick entry; private notes](0007-track-dialog-quick-entry-and-private-notes.md)
- [0008 — A time of day is optional; day and duration are required](0008-time-of-day-is-optional.md)
- [0009 — Locked entries](0009-locked-entries.md)
- [0010 — Monthly reports and hourly rates](0010-monthly-reports-and-hourly-rates.md)
- [0011 — Change log, the Changes time machine, and backups](0011-change-log-time-machine-and-backups.md)
- [0012 — Durations are copied as decimal hours](0012-durations-copy-as-decimal-hours.md)
- [0013 — Calendar subscriptions via secret iCal addresses](0013-calendar-subscriptions-via-ical.md)
- [0014 — An hours chart in Reports, in the projects' own colors](0014-hours-chart-in-reports.md)
- [0015 — Importing calendars from .ics files](0015-importing-ics-files.md)
- [0016 — Accumulated hours in Reports, against the period before](0016-accumulated-hours-in-reports.md)
- [0017 — No timer: Time logs hours, it doesn't record them](0017-no-timer.md)
- [0018 — Notes at a time of day; entries, notes and meetings side by side](0018-timed-notes-and-side-by-side.md)
- [0019 — Readable meetings: strips for tracked ones, a card for every one](0019-readable-meetings.md)
- [0020 — The table's period is picked from its title](0020-table-period-from-the-title.md)
- [0021 — The period picker is a timeline of years](0021-period-picker-timeline.md)
- [0022 — Accounts: email + password and passkeys, one time database per account](0022-accounts-passwords-and-passkeys.md)
- [0023 — On Cloudflare: a Worker, Durable Objects with SQLite, deployed by CI](0023-cloudflare-workers-and-durable-objects.md)
- [0024 — Sign in without passwords: a code or link by email, or a passkey](0024-sign-in-without-passwords.md)
