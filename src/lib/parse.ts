/**
 * Forgiving parsers for what people type or paste from Excel / Google Sheets.
 * Every parser returns `null` when it can't make sense of the input.
 */

import { addDays, HOUR, MINUTE, startOfDay } from './time.ts';

export type DateOrder = 'DMY' | 'MDY' | 'YMD';

/** Day/month order of the locale's numeric date format, e.g. `nb-NO` → DMY, `en-US` → MDY. */
export function localeDateOrder(locale?: string): DateOrder {
  const parts = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(2026, 10, 22));
  const order = parts
    .filter((p) => p.type === 'day' || p.type === 'month' || p.type === 'year')
    .map((p) => p.type[0].toUpperCase())
    .join('');
  return order === 'MDY' || order === 'YMD' ? order : 'DMY';
}

/** Minutes after midnight (0–1440). Accepts `9`, `0930`, `9:30`, `9.30`, `9:30:00`, `9:30 pm`, `9pm`. */
export function parseTime(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  const m = /^(\d{1,2})(?:[:.](\d{2})(?:[:.](\d{2}))?)?\s*(a|p|am|pm|a\.m\.|p\.m\.)?$/.exec(s);
  const compact = /^(\d{1,2})(\d{2})\s*(a|p|am|pm)?$/.exec(s);
  let h: number;
  let min: number;
  let suffix: string | undefined;
  if (m) {
    h = Number(m[1]);
    min = m[2] ? Number(m[2]) : 0;
    suffix = m[4];
  } else if (compact) {
    h = Number(compact[1]);
    min = Number(compact[2]);
    suffix = compact[3];
  } else {
    return null;
  }
  if (suffix) {
    if (h < 1 || h > 12) return null;
    const pm = suffix.startsWith('p');
    h = (h % 12) + (pm ? 12 : 0);
  }
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

/**
 * Milliseconds. Accepts `1:30`, `1:30:00`, `1.5`, `1,5` (decimal comma), `2` (hours),
 * `90m`, `90 min`, `1h`, `1h30`, `1h 30m`, `1t 30m` (Norwegian), `1 tim 30 min` (Swedish), `1.5h`.
 */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
  if (clock) {
    const [h, m, sec] = [Number(clock[1]), Number(clock[2]), Number(clock[3] ?? 0)];
    if (m > 59 || sec > 59) return null;
    return h * HOUR + m * MINUTE + Math.round(sec / 60) * MINUTE;
  }
  const decimal =
    /^(\d+(?:[.,]\d+)?|[.,]\d+)\s*(h|hr|hrs|hour|hours|t|timer|time|tim|timme|timmar)?$/.exec(s);
  if (decimal) return Math.round(Number(decimal[1].replace(',', '.')) * 60) * MINUTE;
  const minutes = /^(\d+)\s*(m|min|mins|minute|minutes|minutt|minutter|minut|minuter)$/.exec(s);
  if (minutes) return Number(minutes[1]) * MINUTE;
  const hm =
    /^(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hours?|t|timer|time|tim|timme|timmar)\s*(\d+)\s*(?:m|min|mins|minutes?|minutt(?:er)?|minut(?:er)?)?$/.exec(
      s,
    );
  if (hm) return Math.round(Number(hm[1].replace(',', '.')) * 60 + Number(hm[2])) * MINUTE;
  return null;
}

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  mai: 4,
  maj: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  okt: 9,
  nov: 10,
  dec: 11,
  des: 11,
};

function monthIndex(word: string): number | null {
  const key = word.toLowerCase().replace(/\.$/, '').slice(0, 3);
  return key in MONTHS ? MONTHS[key] : null;
}

function makeDate(y: number, m: number, d: number): Date | null {
  if (y < 100) y += 2000;
  if (m < 0 || m > 11 || d < 1 || d > 31) return null;
  const date = new Date(y, m, d);
  return date.getMonth() === m ? date : null; // rejects 31.02
}

/** Excel's serial day number (1900 date system), as found in raw exports. */
function fromExcelSerial(serial: number): Date {
  const epoch = new Date(1899, 11, 30);
  return addDays(epoch, Math.floor(serial));
}

/**
 * Local-midnight date. Accepts ISO `2026-12-01`, `01.12.2026`, `1/12/2026` (order from `order`
 * unless one part is > 12), `1.12` (current year), `1 Dec 2026`, `Dec 1, 2026`, `1. des. 2026`, `1 maj 2026`,
 * Excel serial numbers and `today` / `yesterday` / `tomorrow` (also in Norwegian and Swedish).
 */
export function parseDate(
  input: string,
  order: DateOrder = 'DMY',
  today = new Date(),
): Date | null {
  const s = input
    .trim()
    .toLowerCase()
    .replace(
      /^(mon|tue|wed|thu|fri|sat|sun|man|tir|ons|tor|fre|lør|søn|mån|tis|lör|sön)[a-zæøåäö]*\.?,?\s+/,
      '',
    );
  if (!s) return null;
  if (s === 'today' || s === 'i dag' || s === 'idag') return startOfDay(today);
  if (s === 'yesterday' || s === 'i går' || s === 'igår') return addDays(startOfDay(today), -1);
  if (s === 'tomorrow' || /^i ?morg[eo]n$/.test(s)) return addDays(startOfDay(today), 1);

  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t\s].*)?$/.exec(s);
  if (m) return makeDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]));

  m = /^(\d{1,2})([./-])(\d{1,2})(?:\2(\d{2}|\d{4}))?\.?(?:\s.*)?$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    const y = m[4] ? Number(m[4]) : today.getFullYear();
    // A dot separator is a strong DMY signal (de, no, fi, …); otherwise defer to the locale.
    let dayFirst = m[2] === '.' || order !== 'MDY';
    if (a > 12 && b <= 12) dayFirst = true;
    if (b > 12 && a <= 12) dayFirst = false;
    return dayFirst ? makeDate(y, b - 1, a) : makeDate(y, a - 1, b);
  }

  m = /^(\d{1,2})\.?\s*([a-zæøåäö]+)\.?,?\s*(\d{2,4})?$/.exec(s);
  if (m && monthIndex(m[2]) !== null)
    return makeDate(m[3] ? Number(m[3]) : today.getFullYear(), monthIndex(m[2])!, Number(m[1]));

  m = /^([a-zæøåäö]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{2,4})?$/.exec(s);
  if (m && monthIndex(m[1]) !== null)
    return makeDate(m[3] ? Number(m[3]) : today.getFullYear(), monthIndex(m[1])!, Number(m[2]));

  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 20_000 && serial < 80_000) return fromExcelSerial(serial);
  }
  return null;
}

/** Splits `2026-12-01 09:30` / `01.12.2026 9:30` / ISO `2026-12-01T09:30` into date + minutes. */
export function parseDateTime(
  input: string,
  order: DateOrder = 'DMY',
  today = new Date(),
): { date: Date; minutes: number } | null {
  const s = input.trim();
  const m =
    /^(.+?)(?:[t\s]+)(\d{1,2}[:.]\d{2}(?::\d{2})?(?:\.\d+)?\s*(?:am|pm)?)(?:z|[+-]\d{2}:?\d{2})?$/i.exec(
      s,
    );
  if (!m) return null;
  const date = parseDate(m[1].replace(/,$/, ''), order, today);
  const minutes = parseTime(
    m[2].replace(/(:\d{2}:\d{2})\.\d+$/, '$1').replace(/:(\d{2}):\d{2}/, ':$1'),
  );
  return date && minutes !== null ? { date, minutes } : null;
}

const TRUE = new Set([
  'true',
  'yes',
  'y',
  '1',
  'x',
  '✓',
  '✔',
  'sann',
  'sant',
  'ja',
  'j',
  'billable',
  'on',
]);
const FALSE = new Set(['false', 'no', 'n', '0', '', 'usann', 'falskt', 'nei', 'nej', '-', 'off']);

export function parseBool(input: string): boolean | null {
  const s = input.trim().toLowerCase();
  if (TRUE.has(s)) return true;
  if (FALSE.has(s)) return false;
  return null;
}
