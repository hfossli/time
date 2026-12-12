import { hc } from 'hono/client';
import type { AppType } from '../../server/app.ts';
import type {
  Account,
  Calendar,
  CalendarEvent,
  Change,
  History,
  Me,
  Snapshot,
} from '../../shared/types.ts';

/** Typed client for the Hono API (types come from server/app.ts, nothing is shared at runtime). */
const client = hc<AppType>('/');

let signedOutHandler: (() => void) | null = null;
/** Called when the server says the Session is gone (signed out elsewhere, expired, password changed). */
export function onSignedOut(handler: () => void): void {
  signedOutHandler = handler;
}

async function unwrap<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as unknown;
  if (
    response.status === 401 &&
    !new URL(response.url, location.href).pathname.startsWith('/api/auth/')
  )
    signedOutHandler?.();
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
  me: async () => unwrap<Me>(await client.api.auth.me.$get()),
  signUp: async (json: { email: string; password: string }) =>
    unwrap<Account>(await client.api.auth.signup.$post({ json })),
  signIn: async (json: { email: string; password: string }) =>
    unwrap<Account>(await client.api.auth.signin.$post({ json })),
  signOut: async () => unwrap<{ ok: true }>(await client.api.auth.signout.$post()),
  account: async () => unwrap<Account & { sessions: number }>(await client.api.account.$get()),
  changeEmail: async (json: { email: string; password: string }) =>
    unwrap<Account>(await client.api.account.email.$post({ json })),
  changePassword: async (json: { password: string; newPassword: string }) =>
    unwrap<{ ok: true; ended: number }>(await client.api.account.password.$post({ json })),
  signOutOthers: async () =>
    unwrap<{ ok: true; ended: number }>(await client.api.account['signout-others'].$post()),
  deleteAccount: async (json: { password: string }) =>
    unwrap<{ ok: true }>(await client.api.account.delete.$post({ json })),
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
