import { hc } from 'hono/client';
import type { AppType } from '../../server/app.ts';
import type { Calendar, CalendarEvent, Change, History, Snapshot } from '../../shared/types.ts';

/** Typed client for the Hono API (types come from server/app.ts, nothing is shared at runtime). */
const client = hc<AppType>('/');

async function unwrap<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String(body.error)
        : response.statusText;
    throw new Error(message);
  }
  return body as T;
}

export const api = {
  snapshot: async () => unwrap<Snapshot>(await client.api.snapshot.$get()),
  /** `label` says what the user did; it's kept in the change log. */
  change: async (change: Change & { label?: string }) =>
    unwrap<Snapshot>(await client.api.change.$post({ json: change })),
  history: async () => unwrap<History>(await client.api.history.$get()),
  calendars: async () => unwrap<Calendar[]>(await client.api.calendars.$get()),
  addCalendar: async (json: { url: string; name?: string; color?: string }) =>
    unwrap<Calendar>(await client.api.calendars.$post({ json })),
  updateCalendar: async (
    id: string,
    json: { url?: string; name?: string; color?: string; hidden?: boolean },
  ) => unwrap<Calendar>(await client.api.calendars[':id'].$patch({ param: { id }, json })),
  deleteCalendar: async (id: string) =>
    unwrap<{ ok: true }>(await client.api.calendars[':id'].$delete({ param: { id } })),
  /** Imports an .ics file's text; a newer export of an imported calendar replaces it. */
  importCalendar: async (json: {
    ics: string;
    fileName: string;
    calendarId?: string;
    name?: string;
    color?: string;
  }) =>
    unwrap<{ calendar: Calendar; created: boolean; events: number }>(
      await client.api.calendars.import.$post({ json }),
    ),
  refreshCalendars: async () => unwrap<Calendar[]>(await client.api.calendars.refresh.$post()),
  /** Events in the days `[from, to)`. */
  calendarEvents: async (from: string, to: string) =>
    unwrap<CalendarEvent[]>(await client.api['calendar-events'].$get({ query: { from, to } })),
};
