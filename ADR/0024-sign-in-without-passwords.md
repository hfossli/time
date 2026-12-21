# 0024 — Sign in without passwords: a code or link by email, or a passkey

- Status: accepted (replaces the passwords of ADR 0022; its databases, sessions and passkeys stand)
- Date: 2026-12-21

## Context

ADR 0022 gave accounts an email and a password, with passkeys as an extra. Passwords are the weak
part: people reuse them, forget them, and there was no way to reset one (no email). Every account
already has an email address, and that's a way in on its own.

## Decision

- **Two ways in: a passkey, or a code by email.** No passwords. Migration 2 of the accounts database
  drops the `password` column, so no hash is kept around.
- **The email has a six-digit code and a link.** `POST /api/auth/email` sends both; the code is typed
  on the sign-in page (`/email/code`), the link opens the app at `/#signin=<token>` and the page sends
  the token on (`/email/link`). Either works once, within 15 minutes, and using one ends every other
  code for that email. The token is after `#`, so it never reaches a server or proxy log; and since
  the page posts it, a mail scanner that only follows links can't use it up. The code can be typed on
  the device that asked, while the link also works on another (a phone).
- **No separate sign-up.** Verifying an email that has no account makes the account. This is also why
  there's no "create an account with a passkey": a passkey account made without verifying its email
  would let someone claim another person's address before they arrive. New accounts are offered a
  passkey right after (a confirm dialog), and the account dialog adds more.
- **Stored as hashes.** The link's token and the code (with its email) are stored as SHA-256, like
  session tokens. A code is only 10⁶ guesses, so: 10 wrong codes in 15 minutes pause the email, at
  most 5 working codes per email and 20 per IP address (`cf-connecting-ip`) at a time, to keep the
  sender from being used to flood an inbox.
- **Sending is the host's job** (`Mailer`, `server/mail.ts`). On Cloudflare: Email Service through
  the `EMAIL` binding, from `signin@time.freiste.com` (the subdomain onboarded for sending, like the
  account's other site). On a computer there's no email: the code is printed in the terminal running
  Time, and `/api/auth/me` says so (`delivery: 'terminal'`) so the sign-in page can tell. The e2e
  tests keep mail in memory (`TIME_TEST_MAIL=1`) and read it from `/api/auth/test-mail/:email`.
- **Closed sign-up** (`TIME_SIGNUP=closed`) sends codes only to emails with an account, and says so
  for others: on a private instance that's more useful than hiding which emails have accounts.

## Consequences

- Signing in by email needs working email on Cloudflare: if Email Service is down, only passkeys get
  in. The sign-in page says the email couldn't be sent.
- Anyone who can read your email can sign in, as with any "forgot password" flow; a passkey is the
  stronger way, which is why it's offered.
- Any passkey can be removed: the email is always a way back in.
- Running `pnpm start` on a server for other people would need real email; a `Mailer` for Email
  Service's REST API or SMTP is a small addition when that's wanted.
