/**
 * The server's calendar errors (server/calendars.ts, server/ical.ts) in the app's Language. The server
 * doesn't know the Language and answers in English; the client recognizes its messages here — fixed
 * ones and ones with a host, an HTTP status or a file name in them — and shows them translated. An
 * unknown message is shown as it is.
 */

import { t as uiText, type Vars } from './i18n.ts';

/** `t` from i18n.ts, or (in tests) a translation into a given dictionary. */
export type Translate = (text: string, vars?: Vars) => string;

/** Known server messages: the pattern matching the English, and its text in the Language. */
const MESSAGES: [RegExp, (m: RegExpExecArray, t: Translate) => string][] = [
  [/^Paste the calendar’s iCal address$/, (_, t) => t('Paste the calendar’s iCal address')],
  [
    /^That isn’t a web address — paste the calendar’s iCal address$/,
    (_, t) => t('That isn’t a web address — paste the calendar’s iCal address'),
  ],
  [
    /^Calendar addresses start with https:\/\/ or webcal:\/\/$/,
    (_, t) => t('Calendar addresses start with https:// or webcal://'),
  ],
  [
    /^That link opens the calendar in Google Calendar and needs your Google login\./,
    (_, t) =>
      t(
        'That link opens the calendar in Google Calendar and needs your Google login. Use its “Secret address in iCal format” instead (Settings → your calendar → Integrate calendar).',
      ),
  ],
  [
    /^That address didn’t return a calendar in iCal format$/,
    (_, t) => t('That address didn’t return a calendar in iCal format'),
  ],
  [/^That calendar is too large to read$/, (_, t) => t('That calendar is too large to read')],
  [/^Couldn’t read that calendar$/, (_, t) => t('Couldn’t read that calendar')],
  [/^No such calendar$/, (_, t) => t('No such calendar')],
  [/^No such imported calendar$/, (_, t) => t('No such imported calendar')],
  [
    /^You already subscribe to that calendar$/,
    (_, t) => t('You already subscribe to that calendar'),
  ],
  [/^Couldn’t reach (.+)$/, (m, t) => t('Couldn’t reach {host}', { host: m[1] })],
  [
    /^(.+) doesn’t know this address any more \(HTTP (\d+)\) — it may have been reset$/,
    (m, t) =>
      t('{host} doesn’t know this address any more (HTTP {status}) — it may have been reset', {
        host: m[1],
        status: m[2],
      }),
  ],
  [
    /^(.+) answered HTTP (\d+)$/,
    (m, t) => t('{host} answered HTTP {status}', { host: m[1], status: m[2] }),
  ],
  [
    /^(.+) didn’t return a calendar in iCal format — check that it’s the iCal \(\.ics\) address$/,
    (m, t) =>
      t(
        '{host} didn’t return a calendar in iCal format — check that it’s the iCal (.ics) address',
        { host: m[1] },
      ),
  ],
  [
    /^(.+) isn’t a calendar file \(\.ics\)$/,
    (m, t) => t('{file} isn’t a calendar file (.ics)', { file: m[1] }),
  ],
];

/** A server error message in the app's Language (unknown messages as they are). */
export function translateServerError(message: string, t: Translate = uiText): string {
  for (const [pattern, text] of MESSAGES) {
    const m = pattern.exec(message);
    if (m) return text(m, t);
  }
  return message;
}

/** The message of a failed request (an `Error` from src/store/api.ts), in the app's Language. */
export const errorText = (error: unknown): string =>
  translateServerError(error instanceof Error ? error.message : String(error));
