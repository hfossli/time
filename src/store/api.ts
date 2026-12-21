import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { hc } from 'hono/client';
import type { AppType } from '../../server/app.ts';
import type {
  Account,
  AccountExport,
  Calendar,
  CalendarEvent,
  Change,
  History,
  Me,
  Snapshot,
} from '../../shared/types.ts';

/** Typed client for the Hono API (types come from server/app.ts, nothing is shared at runtime). */
const client = hc<AppType>('/');

/** Called when the server says the session is gone (signed out elsewhere, or it ended). */
let unauthorized: () => void = () => {};
export function onUnauthorized(listener: () => void): void {
  unauthorized = listener;
}

async function unwrap<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    if (
      response.status === 401 &&
      !new URL(response.url, location.href).pathname.startsWith('/api/auth/')
    )
      unauthorized();
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String(body.error)
        : response.statusText;
    throw new Error(message);
  }
  return body as T;
}

/** The browser's time zone, so the server reads calendar days the way they're shown. */
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const auth = client.api.auth;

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
    unwrap<CalendarEvent[]>(
      await client.api['calendar-events'].$get({ query: { from, to, tz: timeZone() } }),
    ),
  /** Everything in the account, to move it elsewhere. */
  exportAccount: async () => unwrap<AccountExport>(await client.api.export.$get()),
  importAccount: async (data: unknown) =>
    unwrap<{ projects: number; entries: number; notes: number; calendars: number }>(
      await client.api.import.$post({ json: data as never }),
    ),

  // ——— Accounts (server/auth.ts) ————————————————————————————————————————
  me: async () => unwrap<Me>(await auth.me.$get()),
  signup: async (json: { email: string; password: string }) =>
    unwrap<{ account: Account }>(await auth.signup.$post({ json })),
  login: async (json: { email: string; password: string }) =>
    unwrap<{ account: Account }>(await auth.login.$post({ json })),
  logout: async () => unwrap<{ ok: true }>(await auth.logout.$post()),
  deleteAccount: async (email: string) =>
    unwrap<{ ok: true }>(await auth.delete.$post({ json: { email } })),
  setPassword: async (json: { current?: string; password: string }) =>
    unwrap<{ account: Account }>(await auth.password.$post({ json })),
  passkeyLoginOptions: async () =>
    unwrap<{ options: PublicKeyCredentialRequestOptionsJSON }>(
      await auth.passkey['login-options'].$post(),
    ),
  passkeyLogin: async (response: AuthenticationResponseJSON) =>
    unwrap<{ account: Account }>(
      await auth.passkey.login.$post({ json: { response: response as never } }),
    ),
  passkeySignupOptions: async (email: string) =>
    unwrap<{ options: PublicKeyCredentialCreationOptionsJSON }>(
      await auth.passkey['signup-options'].$post({ json: { email } }),
    ),
  passkeySignup: async (response: RegistrationResponseJSON) =>
    unwrap<{ account: Account }>(
      await auth.passkey.signup.$post({ json: { response: response as never } }),
    ),
  passkeyAddOptions: async () =>
    unwrap<{ options: PublicKeyCredentialCreationOptionsJSON }>(
      await auth.passkey['add-options'].$post(),
    ),
  passkeyAdd: async (response: RegistrationResponseJSON) =>
    unwrap<{ account: Account }>(
      await auth.passkey.add.$post({ json: { response: response as never } }),
    ),
  renamePasskey: async (id: string, name: string) =>
    unwrap<{ account: Account }>(
      await auth.passkeys[':id'].$patch({ param: { id }, json: { name } }),
    ),
  deletePasskey: async (id: string) =>
    unwrap<{ account: Account }>(await auth.passkeys[':id'].$delete({ param: { id } })),
};
