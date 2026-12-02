import { beforeEach, describe, expect, it } from 'vitest';
import {
  addCalendar,
  calendarEvents,
  deleteCalendar,
  fetchFeed,
  listCalendars,
  normalizeFeedUrl,
  refreshCalendars,
  updateCalendar,
} from './calendars.ts';
import { type Db, openDatabase } from './db.ts';

const SECRET =
  'https://calendar.google.com/calendar/ical/me%40example.com/private-0123456789abcdef0123456789abcdef/basic.ics';

const feed = (title: string, name = 'Work') =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `X-WR-CALNAME:${name}`,
    'BEGIN:VEVENT',
    'UID:e1',
    'DTSTART:20261202T140000Z',
    'DTEND:20261202T150000Z',
    `SUMMARY:${title}`,
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:e2',
    'DTSTART;VALUE=DATE:20261231',
    'DTEND;VALUE=DATE:20270102',
    'SUMMARY:New year',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

/** Fails the test if the network is used. */
const offline = (async () => {
  throw new Error('unexpected fetch');
}) as unknown as typeof fetch;

/** A fake `fetch` answering every address with `body` (or a status). */
function serve(body: string | number) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(String(url));
    return typeof body === 'number'
      ? new Response('nope', { status: body })
      : new Response(body, { headers: { 'content-type': 'text/calendar' } });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
});

describe('calendar addresses', () => {
  it('accepts pasted addresses with line breaks, and webcal://', () => {
    const wrapped = `${SECRET.slice(0, 90)}\n  ${SECRET.slice(90)}`;
    expect(normalizeFeedUrl(wrapped)).toBe(SECRET);
    expect(normalizeFeedUrl('webcal://p01-caldav.icloud.com/published/2/abc')).toBe(
      'https://p01-caldav.icloud.com/published/2/abc',
    );
  });

  it('explains Google Calendar links that need a login, and refuses other things', () => {
    expect(() =>
      normalizeFeedUrl('https://calendar.google.com/calendar/u/0?cid=bWVAZXhhbXBsZS5jb20'),
    ).toThrow(/Secret address in iCal format/);
    expect(() => normalizeFeedUrl('')).toThrow(/Paste/);
    expect(() => normalizeFeedUrl('my calendar')).toThrow(/web address/);
    expect(() => normalizeFeedUrl('ftp://example.com/cal.ics')).toThrow(/https/);
  });

  it('says what went wrong fetching without repeating the secret address', async () => {
    await expect(fetchFeed(SECRET, serve(404).fetchImpl)).rejects.toThrow(
      /calendar.google.com doesn’t know this address any more \(HTTP 404\)/,
    );
    await expect(fetchFeed(SECRET, serve('<html>Sign in</html>').fetchImpl)).rejects.toThrow(
      /didn’t return a calendar/,
    );
    await expect(fetchFeed(SECRET, serve(404).fetchImpl)).rejects.not.toThrow(/private-/);
  });
});

describe('subscribing', () => {
  it('fetches the feed first, names it after the calendar and never returns the address', async () => {
    const { fetchImpl, calls } = serve(feed('Customer call'));
    const calendar = await addCalendar(db, { url: SECRET }, fetchImpl);
    expect(calls).toEqual([SECRET]);
    expect(calendar).toMatchObject({
      name: 'Work',
      host: 'calendar.google.com',
      hidden: false,
      error: null,
    });
    expect(JSON.stringify(listCalendars(db))).not.toContain('private-');
    await expect(addCalendar(db, { url: SECRET }, fetchImpl)).rejects.toThrow(/already/);
    await expect(
      addCalendar(db, { url: 'https://example.com/x.ics' }, serve(500).fetchImpl),
    ).rejects.toThrow(/HTTP 500/);
  });

  it('returns events in a range of days, all-day ones by day', async () => {
    await addCalendar(db, { url: SECRET }, serve(feed('Customer call')).fetchImpl);
    const week = await calendarEvents(db, '2026-11-30', '2026-12-07', offline);
    expect(week.map((e) => e.title)).toEqual(['Customer call']);
    const turn = await calendarEvents(db, '2026-12-28', '2027-01-04', offline);
    expect(turn).toMatchObject([
      { title: 'New year', firstDay: '2026-12-31', lastDay: '2027-01-01' },
    ]);
  });

  it('refreshes stale feeds, keeping the last good copy when a fetch fails', async () => {
    const calendar = await addCalendar(db, { url: SECRET }, serve(feed('Old')).fetchImpl);
    await refreshCalendars(db, { force: true, fetchImpl: serve(503).fetchImpl });
    expect(listCalendars(db)[0].error).toMatch(/HTTP 503/);
    // A failed feed isn't retried on every request.
    expect((await calendarEvents(db, '2026-12-02', '2026-12-03', offline))[0]?.title).toBe('Old');
    await refreshCalendars(db, { force: true, fetchImpl: serve(feed('New')).fetchImpl });
    expect(listCalendars(db)[0].error).toBeNull();
    expect((await calendarEvents(db, '2026-12-02', '2026-12-03', offline))[0].title).toBe('New');

    await updateCalendar(db, calendar.id, { name: 'Jobb', hidden: true, color: '#eb5757' });
    expect(listCalendars(db)[0]).toMatchObject({ name: 'Jobb', hidden: true, color: '#eb5757' });
    deleteCalendar(db, calendar.id);
    expect(listCalendars(db)).toEqual([]);
  });
});
