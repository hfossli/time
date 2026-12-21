# 0022 — Accounts: email + password and passkeys, one time database per account

- Status: accepted; its passwords are replaced by codes by email (ADR 0024). (Time was single-person
  and without sign-in; ADR 0001 still holds for a computer)
- Date: 2026-12-21

## Context

Time was one person's tracker on their own machine: no accounts, one SQLite file. It's going online
(time.freiste.com, ADR 0023) for more than one person, so it needs accounts — signing in with an
email and a password, or a passkey — and one person's hours must never show up for another.

## Decision

- **One time database per account.** The schema of the hours (`server/migrations.ts`) is unchanged;
  each account has a database of its own: `data/users/<id>.sqlite` on a computer, a Durable Object
  on Cloudflare. No query needs a `user_id`, and nothing can leak through a forgotten `WHERE`.
- **One accounts database** (`server/accounts.ts`): `users` (email, password hash), `sessions`,
  `passkeys`, `challenges` (passkey ceremonies in progress) and `failed_logins`. On a computer
  `data/accounts.sqlite`; on Cloudflare the `AccountsObject` Durable Object.
- **The server code runs on either** through `Db` (`server/sql.ts`): `prepare` / `exec` /
  `transaction` / a migration count, over `node:sqlite` (`server/db.ts`) or a Durable Object's
  storage (`worker/durable-db.ts`). Both are synchronous SQLite, so queries, transactions and
  migrations are shared.
- **Passwords** are PBKDF2-SHA256 with WebCrypto (Node and Workers both have it), 100 000 iterations
  (the most Workers allow) and a 16-byte salt, stored with the count so it can go up. Hashing happens
  in the request handler, not in the accounts database. A wrong email takes as long as a wrong
  password (`NO_PASSWORD`); more than 10 wrong passwords for an email in 15 minutes pause it (429).
- **Passkeys** with SimpleWebAuthn: discoverable credentials (`residentKey: 'required'`), so signing
  in needs no email; the sign-in page also offers them in the email field's autofill (conditional
  mediation). The relying party is the site's host (`TIME_ORIGIN` when requests don't show it).
  An account can be made with a passkey and no password, and its last way in can't be removed.
- **Sessions**: a random 256-bit token in an HttpOnly, SameSite=Lax cookie (`Secure` over https);
  the database keeps only its SHA-256. A session lasts 90 days from its last use (extended at most
  once a day). A new password signs out the account's other browsers. Writes from another site's
  page are refused (`Origin` check, `server/http.ts`) on top of SameSite.
- **The API**: `/api/auth/*` (`server/auth.ts`) signs in; everything else (`dataRoutes`,
  `server/app.ts`) needs a session and reads the account's database from `c.var.db`.
- **Hours from before accounts**: on a computer, `data/time.sqlite` stays where it is and belongs
  to the first account made (the sign-up page says so). Moving hours anywhere else is an **export**
  (`GET /api/export`: projects, entries, notes, the change log, calendars with their addresses) and
  an **import** into an empty account (`POST /api/import`), from the account dialog.
- **Deleting an account** (`POST /api/auth/delete`, the email typed again) removes it with its
  sessions, passkeys and hours: a Durable Object's `deleteAll()` on Cloudflare; on a computer the
  file is moved to `backups/deleted-<name>-<time>.sqlite` rather than erased.
- Sign-up is open; `TIME_SIGNUP=closed` closes it. No email is sent: no verification and no
  password reset by email yet — an account with a passkey and a password has two ways in.

## Consequences

Each account is isolated by construction, and the same code runs locally and on Cloudflare. The e2e
tests run signed in (a setup project saves the session) and use `localhost` (passkeys need a host
name); passkeys are tested with Chrome's virtual authenticator. Forgetting the password of an
account without a passkey means asking whoever runs the server; email-based reset needs an email
service first.
