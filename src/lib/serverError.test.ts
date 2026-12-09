import { describe, expect, it } from 'vitest';
import { ja } from '../i18n/ja.ts';
import { translate, type Vars } from './i18n.ts';
import { translateServerError } from './serverError.ts';

const japanese = (text: string, vars?: Vars) => translate(ja, text, vars);

/** What server/calendars.ts and server/ical.ts answer with (copied: the server stays English). */
const SERVER_MESSAGES = [
  'Paste the calendar’s iCal address',
  'That isn’t a web address — paste the calendar’s iCal address',
  'Calendar addresses start with https:// or webcal://',
  'That link opens the calendar in Google Calendar and needs your Google login. ' +
    'Use its “Secret address in iCal format” instead (Settings → your calendar → Integrate calendar).',
  'That address didn’t return a calendar in iCal format',
  'That calendar is too large to read',
  'Couldn’t read that calendar',
  'No such calendar',
  'No such imported calendar',
  'You already subscribe to that calendar',
  'Couldn’t reach calendar.example.com',
  'calendar.example.com doesn’t know this address any more (HTTP 404) — it may have been reset',
  'calendar.example.com answered HTTP 500',
  'calendar.example.com didn’t return a calendar in iCal format — check that it’s the iCal (.ics) address',
  'Work export.ics isn’t a calendar file (.ics)',
];

describe('translateServerError', () => {
  it('leaves the English as it is', () => {
    for (const message of SERVER_MESSAGES) expect(translateServerError(message)).toBe(message);
  });

  it('has Japanese for every server message', () => {
    const untranslated = SERVER_MESSAGES.filter((message) => {
      const text = translateServerError(message, japanese);
      return text === message || /\{\w+\}/.test(text);
    });
    expect(untranslated).toEqual([]);
  });

  it('keeps the host, status and file name', () => {
    expect(translateServerError('Couldn’t reach calendar.example.com', japanese)).toBe(
      'calendar.example.com に接続できませんでした',
    );
    expect(translateServerError('outlook.office365.com answered HTTP 503', japanese)).toBe(
      'outlook.office365.com が HTTP 503 を返しました',
    );
    expect(
      translateServerError(
        'calendar.google.com doesn’t know this address any more (HTTP 410) — it may have been reset',
        japanese,
      ),
    ).toContain('calendar.google.com はこのアドレスをもう認識していません（HTTP 410）');
    expect(translateServerError('notes.txt isn’t a calendar file (.ics)', japanese)).toBe(
      'notes.txt はカレンダーファイル (.ics) ではありません',
    );
  });

  it('shows an unknown message as it is', () => {
    expect(translateServerError('name: calendar name is required', japanese)).toBe(
      'name: calendar name is required',
    );
    expect(translateServerError('', japanese)).toBe('');
  });
});
