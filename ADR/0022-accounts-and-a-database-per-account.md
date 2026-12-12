# 0022 — Accounts, and a database per Account

- Status: accepted
- Date: 2026-12-12

## Context

Time was built for one person on their own machine: no accounts, one SQLite file. TIM-8 asks for
several people to sign in with email and password and manage their accounts. It will be hosted on
Cloudflare, likely with one Durable Object per user.

How should each person's data be kept apart?

- **A user id column on every table** (projects, entries, notes, calendars, the change log), with every
  query filtered by it. One missed `WHERE` leaks someone's hours. Unique names, the "one running entry"
  index and the change log would all need the user in them.
- **A database per Account.** The existing code (`applyChange`, the change log, migrations, backups)
  stays as it is and gets the right database. Nothing can reach another Account's rows. This is also
  what a Durable Object per user is: each DO has its own SQLite database.

## Decision

- **One database per Account**, plus a small Accounts database (`accounts.sqlite`) holding Accounts and
  Sessions. `server/databases.ts` (the `Store`) opens an Account's database on first use and keeps it
  open. Routes behind sign-in get it as `c.var.db`.
- **The first Account keeps what was there**: its database is the existing `data/time.sqlite`, with its
  backups where they were. Later Accounts get `data/users/<id>/time.sqlite` with `backups/` next to it.
- **Email + password.** Passwords are hashed with PBKDF2-SHA256 (100 000 iterations, random salt) from
  WebCrypto: no dependencies, and the same code runs on Cloudflare Workers, which caps PBKDF2 at
  100 000. The cost is in the stored string, so it can be raised later.
- **Sessions** are a random 256-bit token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` over
  https), lasting 30 days from last use. Only the token's SHA-256 is stored. Signing out ends it;
  changing the password ends every other Session; "Sign out other sessions" does just that.
- **Cross-site requests**: `SameSite=Lax` keeps the cookie off other sites' POSTs, and every write with
  a body must be `application/json` (no form can send that without a CORS preflight, which we don't
  allow).
- **Password guessing** is slowed by allowing 10 wrong passwords per email per 15 minutes
  (in memory). An unknown email takes as long as a wrong password and gets the same answer.
- **Sign-up** is open, or closed with `TIME_SIGNUP=closed` (the first Account can always be created).
- **Managing your Account**: change email or password (both ask for the current password), sign out
  other Sessions, delete the Account, which deletes its database too.
- **Not yet: "forgot password"**. That needs email sending, and Time has no email provider. Whoever runs
  the server can still reach the Accounts database.

## Consequences

- Moving to Cloudflare is a change of storage, not of shape: the Accounts database → D1 (or one
  Accounts DO), each Account's database → its own Durable Object, daily backups → DO point-in-time
  recovery. `Store.database(account)` is where a DO stub would be looked up.
- Every e2e test signs in. `resetDb` deletes every Account and creates the test Account, and `open`
  signs the page in.
- `pnpm seed` still writes to `data/time.sqlite`, which is the first Account's data.
- A deleted Account's own folder (`users/<id>/`, backups included) is removed. The first Account's
  backups stay in `data/backups/` for whoever runs the server.
