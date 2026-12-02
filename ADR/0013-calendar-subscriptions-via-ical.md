# 0013 — Calendar subscriptions via secret iCal addresses

- Status: accepted
- Date: 2026-12-02

## Context

Comparing tracked time with your calendar is the quickest way to see whether every hour is tracked.
The calendars in question are mostly Google Calendar, but also Outlook / Microsoft 365 and iCloud.
Time is a local, single-user app with no accounts.

Options considered:

- **Secret iCal address (ICS feed)**: Google's "Secret address in iCal format", Outlook's published
  ICS link, iCloud's public webcal link. Read-only, no setup, one URL. Polling only (no push).
  Whoever has the URL can read the calendar.
- **Google Calendar API (OAuth)**: incremental sync, push notifications, attendee responses. It needs
  a Google Cloud project, an OAuth client and a consent screen. An unverified app's refresh tokens
  expire after 7 days, so you'd sign in again every week. It only covers Google.
- **CalDAV**: Google only allows it with OAuth; iCloud needs app-specific passwords. It's more
  protocol for the same read-only need.
- **Google's `calendar/u/0?cid=…` link** only opens the calendar in the web app (the `cid` is the
  calendar id in base64). Reading it needs a Google login, so it isn't an option.

## Decision

- **Subscribe by iCal address.** The server fetches feeds (browsers can't read them across origins),
  using ical.js for parsing, repeating events, exceptions and VTIMEZONEs. TZIDs the feed doesn't
  define are read as IANA names via Intl. Floating times use `X-WR-TIMEZONE`.
- **The address is a secret.**
  - It's stored only in the `calendars` table (migration 7). It's never returned to the browser, which
    gets `host` only, and never logged.
  - Error messages name the host, not the address.
  - Calendars aren't a `Change`: they're settings, not tracked data, so they stay out of the change log
    and undo.
- **Pasted addresses are cleaned.**
  - Whitespace is removed, since long addresses wrap when pasted, and `webcal://` is read as https.
  - Google's `?cid=` links are refused with directions to the secret address.
- **Fetching.**
  - A feed is fetched when it's added (so a wrong address is refused at once), then when a request
    finds it older than 5 minutes. Google sends `no-cache`, so there's nothing to revalidate.
  - The last good copy is kept in the database. A failed fetch records an error, shown in the sidebar,
    and keeps the old events.
  - Parsed feeds and per-year occurrences are cached in memory.
- **What's shown.** Cancelled events and events the owner declined are left out. The owner is taken
  from `X-WR-CALNAME`, or the email in a Google address. `TRANSP:TRANSPARENT` events are "free".
- **Tracked or not** (src/lib/calendar.ts). A meeting is _tracked_ when timed entries cover at least
  75% of it. Entries from every project count, whatever the filter, and overlapping entries count once.
  Upcoming, free and all-day events are never asked for.
- **Where it shows.**
  - Week/day: dashed blocks behind the entries, with a **Track** button on untracked meetings and a
    count in the day header.
  - All-day events sit in the "no time" lane.
  - Month: a count per day that opens the day.
- **Tracking a meeting** — the button, or a click inside it — opens the track dialog with its time,
  title, and the project its title names (`guessProject`).

## Consequences

- No sign-in and nothing to register. Any calendar app that can publish an ICS link works.
- Changes in the calendar show up within about 5 minutes, not instantly.
- Anyone who gets the secret address can read the calendar. It lives in the local database and its
  backups, like the rest of your data. If it leaks, reset it in Google Calendar and paste the new one.
- A very large feed is parsed once per fetch. Repeating events are expanded per year and cached.
