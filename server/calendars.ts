/**
 * Subscribed calendars: iCal feeds fetched by the server (browsers can't read them across origins),
 * kept in the database with their last good copy, and refreshed when older than `FEED_TTL_MS`.
 * A feed's address works like a password: it's stored here and never sent back to the browser.
 * Table `calendars` (migration 7 in server/db.ts).
 */

import type { DatabaseSync } from 'node:sqlite';
import { type Calendar, type CalendarEvent, PROJECT_COLORS } from '../shared/types.ts';
import { type Feed, FeedError, occurrences, parseFeed } from './ical.ts';
import { ValidationError } from './repo.ts';

export const FEED_TTL_MS = 5 * 60_000;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_FEED_BYTES = 30 * 1024 * 1024;

interface CalendarRow {
  id: string;
  name: string;
  /** '' for imported files. */
  url: string;
  source: 'url' | 'file';
  file_name: string | null;
  feed_name: string | null;
  color: string;
  hidden: number;
  created_at: number;
  fetched_at: number | null;
  feed: string | null;
  error: string | null;
}

const hostOf = (url: string) => new URL(url).host;

const toCalendar = (r: CalendarRow): Calendar => ({
  id: r.id,
  name: r.name,
  color: r.color,
  hidden: r.hidden === 1,
  source: r.source,
  host: r.source === 'url' ? hostOf(r.url) : '',
  fileName: r.file_name,
  createdAt: r.created_at,
  fetchedAt: r.fetched_at,
  error: r.error,
});

/**
 * A pasted address as a feed URL: whitespace removed (addresses wrap when pasted), `webcal://` read as
 * https. Google Calendar links that only open the web app are refused with directions.
 */
export function normalizeFeedUrl(input: string): string {
  const raw = input.replace(/\s+/g, '');
  if (!raw) throw new ValidationError('Paste the calendar’s iCal address');
  let url: URL;
  try {
    url = new URL(raw.replace(/^webcals?:\/\//i, 'https://'));
  } catch {
    throw new ValidationError('That isn’t a web address — paste the calendar’s iCal address');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new ValidationError('Calendar addresses start with https:// or webcal://');
  if (url.hostname === 'calendar.google.com' && !url.pathname.includes('/ical/'))
    throw new ValidationError(
      'That link opens the calendar in Google Calendar and needs your Google login. ' +
        'Use its “Secret address in iCal format” instead (Settings → your calendar → Integrate calendar).',
    );
  return url.toString();
}

/** Downloads a feed. Errors say what went wrong without repeating the (secret) address. */
export async function fetchFeed(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const host = hostOf(url);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5', 'user-agent': 'Time' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'follow',
    });
  } catch {
    throw new FeedError(`Couldn’t reach ${host}`);
  }
  if ([401, 403, 404, 410].includes(response.status))
    throw new FeedError(
      `${host} doesn’t know this address any more (HTTP ${response.status}) — it may have been reset`,
    );
  if (!response.ok) throw new FeedError(`${host} answered HTTP ${response.status}`);
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > MAX_FEED_BYTES) throw new FeedError('That calendar is too large to read');
  const text = await response.text();
  if (text.length > MAX_FEED_BYTES) throw new FeedError('That calendar is too large to read');
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 4096)))
    throw new FeedError(
      `${host} didn’t return a calendar in iCal format — check that it’s the iCal (.ics) address`,
    );
  return text;
}

// ——— Parsed feeds and their occurrences, cached in memory —————————————————

interface Cached {
  fetchedAt: number;
  feed: Feed;
  /** Occurrences by year, expanded on demand. */
  years: Map<number, CalendarEvent[]>;
}
const cache = new Map<string, Cached>();

function parsed(row: CalendarRow): Cached | null {
  if (!row.feed || row.fetched_at === null) return null;
  const hit = cache.get(row.id);
  if (hit && hit.fetchedAt === row.fetched_at) return hit;
  try {
    const entry = {
      fetchedAt: row.fetched_at,
      feed: parseFeed(row.feed, row.url),
      years: new Map(),
    };
    cache.set(row.id, entry);
    return entry;
  } catch {
    return null;
  }
}

function yearOf(calendarId: string, entry: Cached, year: number): CalendarEvent[] {
  let list = entry.years.get(year);
  if (!list) {
    list = occurrences(entry.feed, calendarId, {
      from: new Date(year, 0, 1).getTime(),
      to: new Date(year + 1, 0, 1).getTime(),
      fromDay: `${year}-01-01`,
      toDay: `${year + 1}-01-01`,
    });
    entry.years.set(year, list);
  }
  return list;
}

// ——— Storage ————————————————————————————————————————————————————————

const rows = (db: DatabaseSync) =>
  db.prepare('SELECT * FROM calendars ORDER BY created_at').all() as unknown as CalendarRow[];

const rowById = (db: DatabaseSync, id: string) => {
  const row = db.prepare('SELECT * FROM calendars WHERE id = ?').get(id) as CalendarRow | undefined;
  if (!row) throw new ValidationError('No such calendar');
  return row;
};

export function listCalendars(db: DatabaseSync): Calendar[] {
  return rows(db).map(toCalendar);
}

const messageOf = (error: unknown) =>
  error instanceof FeedError || error instanceof ValidationError
    ? error.message
    : 'Couldn’t read that calendar';

/** Fetches and parses a feed; a failure becomes a ValidationError with a readable message. */
async function load(url: string, fetchImpl?: typeof fetch): Promise<{ text: string; feed: Feed }> {
  try {
    const text = await fetchFeed(url, fetchImpl);
    return { text, feed: parseFeed(text, url) };
  } catch (error) {
    throw new ValidationError(messageOf(error));
  }
}

/** Subscribes to a feed. It's fetched first, so a wrong address is refused right away. */
export async function addCalendar(
  db: DatabaseSync,
  input: { url: string; name?: string; color?: string },
  fetchImpl?: typeof fetch,
): Promise<Calendar> {
  const url = normalizeFeedUrl(input.url);
  if (rows(db).some((r) => r.url === url))
    throw new ValidationError('You already subscribe to that calendar');
  const { text, feed } = await load(url, fetchImpl);
  const now = Date.now();
  const id = crypto.randomUUID();
  const count = rows(db).length;
  db.prepare(
    `INSERT INTO calendars (id, name, url, color, created_at, fetched_at, feed)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name || feed.name || hostOf(url),
    url,
    input.color ?? PROJECT_COLORS[(count + 6) % PROJECT_COLORS.length],
    now,
    now,
    text,
  );
  return toCalendar(rowById(db, id));
}

export async function updateCalendar(
  db: DatabaseSync,
  id: string,
  patch: { url?: string; name?: string; color?: string; hidden?: boolean },
  fetchImpl?: typeof fetch,
): Promise<Calendar> {
  const row = rowById(db, id);
  if (patch.url !== undefined && patch.url.trim() !== '' && row.source === 'url') {
    const url = normalizeFeedUrl(patch.url);
    const { text } = await load(url, fetchImpl);
    db.prepare(
      'UPDATE calendars SET url = ?, feed = ?, fetched_at = ?, error = NULL WHERE id = ?',
    ).run(url, text, Date.now(), id);
    cache.delete(id);
  }
  db.prepare('UPDATE calendars SET name = ?, color = ?, hidden = ? WHERE id = ?').run(
    patch.name ?? row.name,
    patch.color ?? row.color,
    patch.hidden === undefined ? row.hidden : patch.hidden ? 1 : 0,
    id,
  );
  return toCalendar(rowById(db, id));
}

export function deleteCalendar(db: DatabaseSync, id: string): void {
  db.prepare('DELETE FROM calendars WHERE id = ?').run(id);
  cache.delete(id);
}

const inflight = new Map<string, Promise<void>>();
/** When each feed was last tried, so a failing one isn't retried on every request. */
const attempted = new Map<string, number>();

/**
 * Fetches feeds older than `FEED_TTL_MS` (all with `force`). A failed fetch keeps the last good copy
 * and records the error.
 */
export async function refreshCalendars(
  db: DatabaseSync,
  { force = false, fetchImpl }: { force?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<void> {
  const now = Date.now();
  await Promise.all(
    rows(db)
      .filter(
        (r) =>
          r.source === 'url' &&
          (force || now - Math.max(r.fetched_at ?? 0, attempted.get(r.id) ?? 0) > FEED_TTL_MS),
      )
      .map((r) => {
        const running = inflight.get(r.id);
        if (running) return running;
        attempted.set(r.id, now);
        const job = fetchFeed(r.url, fetchImpl)
          .then((text) => {
            parseFeed(text, r.url); // refuse a broken feed before replacing a good one
            db.prepare(
              'UPDATE calendars SET feed = ?, fetched_at = ?, error = NULL WHERE id = ? AND url = ?',
            ).run(text, Date.now(), r.id, r.url);
            cache.delete(r.id);
          })
          .catch((error: unknown) => {
            db.prepare('UPDATE calendars SET error = ? WHERE id = ? AND url = ?').run(
              messageOf(error),
              r.id,
              r.url,
            );
          })
          .finally(() => inflight.delete(r.id));
        inflight.set(r.id, job);
        return job;
      }),
  );
}

/**
 * Imports an .ics file (an export from a calendar you can't subscribe to). A newer export of a calendar
 * already imported replaces it: recognized by the calendar's own name in the file (`X-WR-CALNAME`), or
 * else by the file's name — or `calendarId` says which one to replace.
 */
export function importCalendar(
  db: DatabaseSync,
  input: { ics: string; fileName: string; calendarId?: string; name?: string; color?: string },
): { calendar: Calendar; created: boolean; events: number } {
  let feed: Feed;
  try {
    feed = parseFeed(input.ics);
  } catch {
    throw new ValidationError(`${input.fileName} isn’t a calendar file (.ics)`);
  }
  const files = rows(db).filter((r) => r.source === 'file');
  const match = input.calendarId
    ? files.find((r) => r.id === input.calendarId)
    : (files.find((r) => feed.name !== null && r.feed_name === feed.name) ??
      files.find((r) => r.file_name === input.fileName));
  if (input.calendarId && !match) throw new ValidationError('No such imported calendar');
  const now = Date.now();
  let id: string;
  if (match) {
    id = match.id;
    db.prepare(
      `UPDATE calendars SET feed = ?, fetched_at = ?, error = NULL, file_name = ?, feed_name = ?
       WHERE id = ?`,
    ).run(input.ics, now, input.fileName, feed.name, id);
    cache.delete(id);
  } else {
    id = crypto.randomUUID();
    const name = input.name || feed.name || input.fileName.replace(/\.(ics|ical|icalendar)$/i, '');
    db.prepare(
      `INSERT INTO calendars (id, name, url, source, file_name, feed_name, color, created_at, fetched_at, feed)
       VALUES (?, ?, '', 'file', ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      name,
      input.fileName,
      feed.name,
      input.color ?? PROJECT_COLORS[(rows(db).length + 6) % PROJECT_COLORS.length],
      now,
      now,
      input.ics,
    );
  }
  return { calendar: toCalendar(rowById(db, id)), created: !match, events: feed.events.length };
}

/**
 * Every calendar's events in the days `[fromDay, toDay)` (hidden calendars too; the client filters),
 * refreshing stale feeds first.
 */
export async function calendarEvents(
  db: DatabaseSync,
  fromDay: string,
  toDay: string,
  fetchImpl?: typeof fetch,
): Promise<CalendarEvent[]> {
  await refreshCalendars(db, { fetchImpl });
  const [fy, fm, fd] = fromDay.split('-').map(Number);
  const [ty, tm, td] = toDay.split('-').map(Number);
  const from = new Date(fy, fm - 1, fd).getTime();
  const to = new Date(ty, tm - 1, td).getTime();
  const lastYear = new Date(to - 1).getFullYear();
  const out = new Map<string, CalendarEvent>();
  for (const row of rows(db)) {
    const entry = parsed(row);
    if (!entry) continue;
    for (let year = fy; year <= lastYear; year++)
      for (const e of yearOf(row.id, entry, year)) {
        const inside = e.allDay
          ? e.firstDay! < toDay && e.lastDay! >= fromDay
          : e.start! < to && (e.end! > from || (e.start! >= from && e.end === e.start));
        if (inside) out.set(e.id, e);
      }
  }
  return [...out.values()];
}
