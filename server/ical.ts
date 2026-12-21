/**
 * Reading iCal feeds (RFC 5545) with ical.js: events, repeating events with their exceptions, time
 * zones (the feed's VTIMEZONEs, or IANA names via Intl), all-day events. Events you declined and
 * cancelled ones are left out.
 */

import ICAL from 'ical.js';
import type { CalendarEvent } from '../shared/types.ts';

type IcalEvent = InstanceType<typeof ICAL.Event>;
type IcalTime = InstanceType<typeof ICAL.Time>;
type IcalComponent = InstanceType<typeof ICAL.Component>;

export interface Feed {
  /** The calendar's own name (`X-WR-CALNAME`), if it has one. */
  name: string | null;
  /** Default time zone for times without one (`X-WR-TIMEZONE`). */
  timezone: string | null;
  /** The calendar owner's email, to recognize events they declined. */
  owner: string | null;
  /** Events, with their exceptions related to them. */
  events: IcalEvent[];
}

export class FeedError extends Error {}

const email = (s: string | null | undefined) =>
  s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim()) ? s.trim().toLowerCase() : null;

/** The owner from the calendar name or a Google address (`/calendar/ical/<email>/private-…`). */
function ownerOf(name: string | null, url?: string): string | null {
  const fromName = email(name);
  if (fromName || !url) return fromName;
  const match = /\/ical\/([^/]+)\//.exec(url);
  return match ? email(decodeURIComponent(match[1])) : null;
}

export function parseFeed(text: string, url?: string): Feed {
  let root: IcalComponent;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new FeedError('That address didn’t return a calendar in iCal format');
  }
  if (root.name !== 'vcalendar')
    throw new FeedError('That address didn’t return a calendar in iCal format');
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    const tzid = String(tz.getFirstPropertyValue('tzid') ?? '');
    if (tzid && !ICAL.TimezoneService.has(tzid)) ICAL.TimezoneService.register(tz);
  }
  const name = (root.getFirstPropertyValue('x-wr-calname') as string | null) ?? null;
  const timezone = (root.getFirstPropertyValue('x-wr-timezone') as string | null) ?? null;

  // Exceptions (RECURRENCE-ID) belong to the event with the same UID.
  const masters = new Map<string, IcalEvent>();
  const exceptions: IcalEvent[] = [];
  for (const vevent of root.getAllSubcomponents('vevent')) {
    const event = new ICAL.Event(vevent, { strictExceptions: false });
    if (event.isRecurrenceException()) exceptions.push(event);
    else masters.set(event.uid ?? crypto.randomUUID(), event);
  }
  const orphans: IcalEvent[] = [];
  for (const ex of exceptions) {
    const master = masters.get(ex.uid);
    if (master?.isRecurring()) master.relateException(ex);
    else orphans.push(ex);
  }
  return {
    name: name?.trim() || null,
    timezone,
    owner: ownerOf(name, url),
    events: [...masters.values(), ...orphans],
  };
}

// ——— Time zones ——————————————————————————————————————————————————————

const zoneFormats = new Map<string, Intl.DateTimeFormat | null>();
function zoneFormat(tz: string): Intl.DateTimeFormat | null {
  if (!zoneFormats.has(tz)) {
    try {
      zoneFormats.set(
        tz,
        new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          hourCycle: 'h23',
          year: 'numeric',
          month: 'numeric',
          day: 'numeric',
          hour: 'numeric',
          minute: 'numeric',
          second: 'numeric',
        }),
      );
    } catch {
      zoneFormats.set(tz, null); // not an IANA name
    }
  }
  return zoneFormats.get(tz)!;
}

/** An IANA time zone name this runtime knows, e.g. `Europe/Oslo`. */
export const knownZone = (tz: string) => zoneFormat(tz) !== null;

/** Epoch ms of a wall-clock time in an IANA time zone (null when the zone is unknown). */
export function zonedTime(
  [y, mo, d, h, mi, s]: [number, number, number, number, number, number],
  tz: string,
): number | null {
  const format = zoneFormat(tz);
  if (!format) return null;
  const offsetAt = (epoch: number) => {
    const p = Object.fromEntries(
      format.formatToParts(epoch).map((part) => [part.type, Number(part.value)]),
    );
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - epoch;
  };
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const guess = wall - offsetAt(wall);
  return wall - offsetAt(guess); // a second pass gets the offset right next to DST changes
}

/**
 * Epoch ms of an iCal time: UTC and zones defined in the feed convert directly; a TZID the feed
 * doesn't define is read as an IANA name; floating times use the calendar's zone, else `localZone`
 * (the browser's), else the server's.
 */
function epochOf(t: IcalTime, fallbackZone: string | null, localZone?: string): number {
  const zone = t.zone?.tzid;
  if (zone && zone !== 'floating') return t.toUnixTime() * 1000;
  const wall: [number, number, number, number, number, number] = [
    t.year,
    t.month,
    t.day,
    t.hour,
    t.minute,
    t.second,
  ];
  // ical.js keeps a TZID it has no definition for in `timezone` (untyped).
  const named = (t as IcalTime & { timezone?: string }).timezone;
  for (const tz of [named, fallbackZone, localZone])
    if (tz) {
      const epoch = zonedTime(wall, tz);
      if (epoch !== null) return epoch;
    }
  return new Date(t.year, t.month - 1, t.day, t.hour, t.minute, t.second).getTime();
}

// ——— Occurrences ————————————————————————————————————————————————————

const upper = (v: unknown) => (typeof v === 'string' ? v.toUpperCase() : '');

/** Cancelled, or declined by the calendar's owner. */
function skipped(c: IcalComponent, owner: string | null): boolean {
  if (upper(c.getFirstPropertyValue('status')) === 'CANCELLED') return true;
  if (!owner) return false;
  return c.getAllProperties('attendee').some((p) => {
    const who = String(p.getFirstValue() ?? '')
      .replace(/^mailto:/i, '')
      .toLowerCase();
    return who === owner && upper(p.getParameter('partstat')) === 'DECLINED';
  });
}

const dayOf = (t: IcalTime) => t.toString().slice(0, 10);

/**
 * Every occurrence overlapping `[from, to)` — epoch ms for timed events, and the local days of that
 * range (`fromDay` … `toDay`, exclusive) for all-day ones. `zone` is where the days are (floating
 * times are read there).
 */
export function occurrences(
  feed: Feed,
  calendarId: string,
  range: { from: number; to: number; fromDay: string; toDay: string; zone?: string },
): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const add = (item: IcalEvent, start: IcalTime, end: IcalTime) => {
    if (skipped(item.component, feed.owner)) return;
    const base = {
      calendarId,
      title: (item.summary ?? '').trim(),
      location: (item.location ?? '').trim(),
      free: upper(item.component.getFirstPropertyValue('transp')) === 'TRANSPARENT',
    };
    if (start.isDate) {
      const firstDay = dayOf(start);
      const last = end.clone();
      last.adjust(-1, 0, 0, 0);
      const lastDay = dayOf(last) < firstDay ? firstDay : dayOf(last);
      if (firstDay >= range.toDay || lastDay < range.fromDay) return;
      out.push({
        ...base,
        id: `${calendarId}:${item.uid}:${firstDay}`,
        allDay: true,
        start: null,
        end: null,
        firstDay,
        lastDay,
      });
      return;
    }
    const s = epochOf(start, feed.timezone, range.zone);
    const e = Math.max(s, epochOf(end, feed.timezone, range.zone));
    if (s >= range.to || (e <= range.from && !(e === s && s >= range.from))) return;
    out.push({
      ...base,
      id: `${calendarId}:${item.uid}:${s}`,
      allDay: false,
      start: s,
      end: e,
      firstDay: null,
      lastDay: null,
    });
  };

  for (const event of feed.events) {
    if (!event.startDate) continue;
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate ?? event.startDate);
      continue;
    }
    const it = event.iterator();
    for (let i = 0, next = it.next(); next && i < 50_000; i++, next = it.next()) {
      const begins = next.isDate ? dayOf(next) : epochOf(next, feed.timezone, range.zone);
      if (next.isDate ? begins >= range.toDay : (begins as number) >= range.to) break;
      const details = event.getOccurrenceDetails(next);
      add(details.item, details.startDate, details.endDate);
    }
  }
  return out.sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || a.id.localeCompare(b.id));
}
