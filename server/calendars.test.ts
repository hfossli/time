import { beforeEach, describe, expect, it } from 'vitest';
import {
  addCalendar,
  calendarEvents,
  deleteCalendar,
  fetchFeed,
  importCalendar,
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
    const week = await calendarEvents(db, '2026-11-30', '2026-12-07', { fetchImpl: offline });
    expect(week.map((e) => e.title)).toEqual(['Customer call']);
    const turn = await calendarEvents(db, '2026-12-28', '2027-01-04', { fetchImpl: offline });
    expect(turn).toMatchObject([
      { title: 'New year', firstDay: '2026-12-31', lastDay: '2027-01-01' },
    ]);
  });

  it('reads the days in the browser’s time zone', async () => {
    // 23:30 UTC on 2 December is already 3 December in Oslo.
    const late = feed('Late call')
      .replace('20261202T140000Z', '20261202T233000Z')
      .replace('20261202T150000Z', '20261202T235000Z');
    await addCalendar(db, { url: SECRET }, serve(late).fetchImpl);
    const titles = async (from: string, to: string, tz: string) =>
      (await calendarEvents(db, from, to, { tz, fetchImpl: offline })).map((e) => e.title);
    expect(await titles('2026-12-02', '2026-12-03', 'UTC')).toEqual(['Late call']);
    expect(await titles('2026-12-02', '2026-12-03', 'Europe/Oslo')).toEqual([]);
    expect(await titles('2026-12-03', '2026-12-04', 'Europe/Oslo')).toEqual(['Late call']);
    expect(await titles('2026-12-03', '2026-12-04', 'Not/A_Zone')).toEqual(['Late call']); // the server's (Oslo)
  });

  it('refreshes stale feeds, keeping the last good copy when a fetch fails', async () => {
    const calendar = await addCalendar(db, { url: SECRET }, serve(feed('Old')).fetchImpl);
    await refreshCalendars(db, { force: true, fetchImpl: serve(503).fetchImpl });
    expect(listCalendars(db)[0].error).toMatch(/HTTP 503/);
    // A failed feed isn't retried on every request.
    expect(
      (await calendarEvents(db, '2026-12-02', '2026-12-03', { fetchImpl: offline }))[0]?.title,
    ).toBe('Old');
    await refreshCalendars(db, { force: true, fetchImpl: serve(feed('New')).fetchImpl });
    expect(listCalendars(db)[0].error).toBeNull();
    expect(
      (await calendarEvents(db, '2026-12-02', '2026-12-03', { fetchImpl: offline }))[0].title,
    ).toBe('New');

    await updateCalendar(db, calendar.id, { name: 'Jobb', hidden: true, color: '#eb5757' });
    expect(listCalendars(db)[0]).toMatchObject({ name: 'Jobb', hidden: true, color: '#eb5757' });
    deleteCalendar(db, calendar.id);
    expect(listCalendars(db)).toEqual([]);
  });
});

describe('importing .ics files', () => {
  it('adds a calendar from a file, named after the calendar in it', async () => {
    const result = importCalendar(db, { ics: feed('Customer call'), fileName: 'work.ics' });
    expect(result).toMatchObject({
      created: true,
      events: 2,
      calendar: { name: 'Work', source: 'file', fileName: 'work.ics', host: '', error: null },
    });
    const week = await calendarEvents(db, '2026-11-30', '2026-12-07', { fetchImpl: offline });
    expect(week.map((e) => e.title)).toEqual(['Customer call']);
  });

  it('updates the same calendar from a newer export, even under another file name', async () => {
    const first = importCalendar(db, { ics: feed('Old'), fileName: 'work.ics' });
    const second = importCalendar(db, { ics: feed('New'), fileName: 'work (1).ics' });
    expect(second).toMatchObject({ created: false, calendar: { id: first.calendar.id } });
    expect(listCalendars(db)).toHaveLength(1);
    expect(listCalendars(db)[0].fileName).toBe('work (1).ics');
    expect(
      (await calendarEvents(db, '2026-12-02', '2026-12-03', { fetchImpl: offline }))[0].title,
    ).toBe('New');
  });

  it('recognizes a calendar without a name by its file name; a calendarId picks one', () => {
    const unnamed = (title: string) => feed(title).replace('X-WR-CALNAME:Work\r\n', '');
    const a = importCalendar(db, { ics: unnamed('A'), fileName: 'export.ics' });
    expect(a.calendar.name).toBe('export');
    expect(importCalendar(db, { ics: unnamed('B'), fileName: 'export.ics' }).created).toBe(false);
    expect(importCalendar(db, { ics: unnamed('C'), fileName: 'other.ics' }).created).toBe(true);
    const replaced = importCalendar(db, {
      ics: feed('D', 'Something else'),
      fileName: 'x.ics',
      calendarId: a.calendar.id,
    });
    expect(replaced).toMatchObject({ created: false, calendar: { id: a.calendar.id } });
    expect(listCalendars(db)).toHaveLength(2);
  });

  it('takes a name and color for a new calendar', () => {
    const { calendar } = importCalendar(db, {
      ics: feed('Call'),
      fileName: 'work.ics',
      name: 'Jobb',
      color: '#eb5757',
    });
    expect(calendar).toMatchObject({ name: 'Jobb', color: '#eb5757' });
  });

  it('refuses files that aren’t calendars, and never fetches imported calendars', async () => {
    expect(() => importCalendar(db, { ics: '<html></html>', fileName: 'page.ics' })).toThrow(
      /page\.ics isn’t a calendar file/,
    );
    importCalendar(db, { ics: feed('Call'), fileName: 'work.ics' });
    await refreshCalendars(db, { force: true, fetchImpl: offline });
    expect(listCalendars(db)[0].error).toBeNull();
  });
});
