import { describe, expect, it } from 'vitest';
import { FeedError, occurrences, parseFeed, zonedTime } from './ical.ts';

const OSLO = `BEGIN:VTIMEZONE
TZID:Europe/Oslo
X-LIC-LOCATION:Europe/Oslo
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;

const event = (lines: string) => `BEGIN:VEVENT\n${lines.trim()}\nEND:VEVENT`;

/** A Google-style feed: CRLF line endings, folded long lines. */
const FEED = `BEGIN:VCALENDAR
PRODID:-//Google Inc//Google Calendar 70.9054//EN
VERSION:2.0
X-WR-CALNAME:me@example.com
X-WR-TIMEZONE:Europe/Oslo
${OSLO}
${event(`
UID:call
DTSTART:20261202T140000Z
DTEND:20261202T150000Z
SUMMARY:Customer call with a very long title that Google folds over more than one li
 ne
LOCATION:Meet\\, room 2
`)}
${event(`
UID:standup
DTSTART;TZID=Europe/Oslo:20261123T090000
DTEND;TZID=Europe/Oslo:20261123T091500
RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261231T230000Z
EXDATE;TZID=Europe/Oslo:20261201T090000
SUMMARY:Standup
`)}
${event(`
UID:standup
RECURRENCE-ID;TZID=Europe/Oslo:20261203T090000
DTSTART;TZID=Europe/Oslo:20261203T100000
DTEND;TZID=Europe/Oslo:20261203T101500
SUMMARY:Standup (moved)
`)}
${event(`
UID:ny
DTSTART;TZID=America/New_York:20261202T090000
DTEND;TZID=America/New_York:20261202T093000
SUMMARY:New York sync
`)}
${event(`
UID:offsite
DTSTART;VALUE=DATE:20261207
DTEND;VALUE=DATE:20261209
SUMMARY:Offsite
`)}
${event(`
UID:cancelled
DTSTART:20261202T120000Z
DTEND:20261202T130000Z
STATUS:CANCELLED
SUMMARY:Cancelled lunch
`)}
${event(`
UID:declined
DTSTART:20261202T080000Z
DTEND:20261202T090000Z
SUMMARY:Declined
ATTENDEE;CN=Me;PARTSTAT=DECLINED:mailto:me@example.com
ATTENDEE;CN=Other;PARTSTAT=ACCEPTED:mailto:other@example.com
`)}
${event(`
UID:reminder
DTSTART:20261202T100000Z
DTEND:20261202T101500Z
TRANSP:TRANSPARENT
SUMMARY:Reminder
`)}
${event(`
UID:floating
DTSTART:20261202T170000
DTEND:20261202T180000
SUMMARY:Floating
`)}
END:VCALENDAR`.replace(/\n/g, '\r\n');

const at = (iso: string) => new Date(iso).getTime();
/** Monday 30 Nov – Monday 7 Dec 2026, Oslo. */
const WEEK = {
  from: at('2026-11-30T00:00:00+01:00'),
  to: at('2026-12-07T00:00:00+01:00'),
  fromDay: '2026-11-30',
  toDay: '2026-12-07',
};

describe('iCal feeds', () => {
  const feed = parseFeed(FEED);
  const week = occurrences(feed, 'c1', WEEK);
  const byTitle = (title: string) => week.filter((e) => e.title === title);

  it('reads the calendar name and owner', () => {
    expect(feed).toMatchObject({ name: 'me@example.com', owner: 'me@example.com' });
    expect(parseFeed(FEED.replace('me@example.com', 'Work'), undefined).owner).toBeNull();
    expect(
      parseFeed(
        FEED.replace('X-WR-CALNAME:me@example.com', 'X-WR-CALNAME:Work'),
        'https://calendar.google.com/calendar/ical/me%40example.com/private-abc/basic.ics',
      ).owner,
    ).toBe('me@example.com');
  });

  it('reads timed events in UTC, unfolds lines and unescapes text', () => {
    expect(week.find((e) => e.id.includes(':call:'))).toMatchObject({
      calendarId: 'c1',
      title: 'Customer call with a very long title that Google folds over more than one line',
      location: 'Meet, room 2',
      allDay: false,
      start: at('2026-12-02T15:00:00+01:00'),
      end: at('2026-12-02T16:00:00+01:00'),
      free: false,
    });
  });

  it('expands repeating events, skipping excluded days and moving exceptions', () => {
    const standups = [...byTitle('Standup'), ...byTitle('Standup (moved)')]
      .map((e) => new Date(e.start!).toISOString())
      .sort();
    expect(standups).toEqual([
      '2026-11-30T08:00:00.000Z',
      // 1 Dec excluded
      '2026-12-02T08:00:00.000Z',
      '2026-12-03T09:00:00.000Z', // moved to 10:00
      '2026-12-04T08:00:00.000Z',
    ]);
  });

  it('reads time zones the feed doesn’t define as IANA names, and floating times in its zone', () => {
    expect(byTitle('New York sync')[0].start).toBe(at('2026-12-02T09:00:00-05:00'));
    expect(byTitle('Floating')[0].start).toBe(at('2026-12-02T17:00:00+01:00'));
  });

  it('keeps all-day events as days, with the end day included', () => {
    const next = occurrences(feed, 'c1', {
      ...WEEK,
      from: WEEK.to,
      to: at('2026-12-14T00:00:00+01:00'),
      fromDay: '2026-12-07',
      toDay: '2026-12-14',
    });
    expect(next.find((e) => e.title === 'Offsite')).toMatchObject({
      allDay: true,
      start: null,
      firstDay: '2026-12-07',
      lastDay: '2026-12-08',
    });
    expect(byTitle('Offsite')).toEqual([]);
  });

  it('leaves out cancelled events and events the owner declined; marks free time', () => {
    expect(byTitle('Cancelled lunch')).toEqual([]);
    expect(byTitle('Declined')).toEqual([]);
    expect(byTitle('Reminder')[0].free).toBe(true);
  });

  it('follows daylight saving time in repeating events', () => {
    const dst = parseFeed(
      `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${OSLO}\r\n${event(`
UID:weekly
DTSTART;TZID=Europe/Oslo:20260323T090000
DTEND;TZID=Europe/Oslo:20260323T100000
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Weekly
`)}\r\nEND:VCALENDAR`,
    );
    const march = occurrences(dst, 'c', {
      from: at('2026-03-01T00:00:00+01:00'),
      to: at('2026-04-30T00:00:00+02:00'),
      fromDay: '2026-03-01',
      toDay: '2026-04-30',
    });
    expect(march.map((e) => new Date(e.start!).toISOString())).toEqual([
      '2026-03-23T08:00:00.000Z',
      '2026-03-30T07:00:00.000Z', // summer time from 29 March
      '2026-04-06T07:00:00.000Z',
    ]);
  });

  it('converts wall-clock times in IANA zones, and refuses what isn’t a calendar', () => {
    expect(zonedTime([2026, 7, 1, 12, 0, 0], 'Europe/Oslo')).toBe(at('2026-07-01T12:00:00+02:00'));
    expect(zonedTime([2026, 1, 1, 12, 0, 0], 'Not/AZone')).toBeNull();
    expect(() => parseFeed('<html>Sign in</html>')).toThrow(FeedError);
    expect(() => parseFeed('BEGIN:VCARD\r\nEND:VCARD')).toThrow(/iCal/);
  });
});
