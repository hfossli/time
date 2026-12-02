/** A local iCal feed for the app's server to subscribe to (no network, no real calendar). */

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FeedEvent {
  uid: string;
  title: string;
  /** `YYYYMMDDTHHMMSS` in Europe/Oslo, or `YYYYMMDD` for all-day. */
  start: string;
  end: string;
  rrule?: string;
  declined?: boolean;
}

const OSLO = `BEGIN:VTIMEZONE
TZID:Europe/Oslo
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;

export function ics(name: string, events: FeedEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Time e2e//EN',
    `X-WR-CALNAME:${name}`,
    'X-WR-TIMEZONE:Europe/Oslo',
    OSLO,
  ];
  for (const e of events) {
    const allDay = e.start.length === 8;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      allDay ? `DTSTART;VALUE=DATE:${e.start}` : `DTSTART;TZID=Europe/Oslo:${e.start}`,
      allDay ? `DTEND;VALUE=DATE:${e.end}` : `DTEND;TZID=Europe/Oslo:${e.end}`,
      `SUMMARY:${e.title}`,
    );
    if (e.rrule) lines.push(`RRULE:${e.rrule}`);
    if (e.declined) lines.push(`ATTENDEE;PARTSTAT=DECLINED:mailto:${name}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/** Serves `body()` at /<path>.ics (404 elsewhere). */
export async function serveFeed(body: () => string) {
  const server = createServer((req, res) => {
    if (!req.url?.endsWith('/feed.ics')) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' }).end(body());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/private-0123456789abcdef/feed.ics`,
    missing: `http://127.0.0.1:${port}/gone.ics`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** Meetings in the week of NOW (Mon 30 Nov – Sun 6 Dec 2026). */
export const WEEK_MEETINGS: FeedEvent[] = [
  {
    uid: 'standup',
    title: 'Standup',
    start: '20261123T090000',
    end: '20261123T091500',
    rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  },
  { uid: 'call', title: 'Customer call', start: '20261202T100000', end: '20261202T110000' },
  { uid: 'review', title: 'Design review', start: '20261201T130000', end: '20261201T140000' },
  { uid: 'acme', title: 'Acme sync', start: '20261130T140000', end: '20261130T143000' },
  { uid: 'planning', title: 'Planning', start: '20261203T100000', end: '20261203T110000' },
  { uid: 'offsite', title: 'Team offsite', start: '20261204', end: '20261205' },
  {
    uid: 'declined',
    title: 'Declined meeting',
    start: '20261202T120000',
    end: '20261202T130000',
    declined: true,
  },
];
