/**
 * Quick entry: understands what people type in the track dialog, e.g.
 *   "8" · "8h" · "8 hours" · "6.5" · "1h 30m" · "Huma 8" · "9-17 workshop" · "#acme 2h review $"
 *   "Note: dentist at 15" (switches to a private note)
 * and the same in Japanese, in either Language:
 *   "Huma 8時間 レビュー" · "1時間30分" · "9時-17時" · "9:00〜17:00" · "9時から17時" · "請求" · "メモ：歯医者"
 * Full-width digits and punctuation count as their ASCII twins. Japanese written without spaces is
 * split where digits meet kana/kanji ("打ち合わせ1時間" → "打ち合わせ" + "1時間").
 * Recognized parts become tokens (with spans, for highlighting); the rest is the description.
 */

import { halfWidth, parseDuration, parseTime } from './parse.ts';
import { HOUR } from './time.ts';

export type TokenKind = 'project' | 'duration' | 'range' | 'billable';

export interface Token {
  kind: TokenKind;
  /** Character span in the input. */
  start: number;
  end: number;
}

export interface QuickProject {
  id: string;
  name: string;
}

export interface QuickResult {
  /** Text after a leading `Note:` — the dialog switches to private-note mode. */
  note: string | null;
  projectId: string | null;
  /** Milliseconds. */
  duration: number | null;
  /** Minutes after midnight; `end <= start` means it ends the next day. */
  range: { start: number; end: number } | null;
  billable: boolean;
  description: string;
  tokens: Token[];
}

export const NOTE_PREFIX =
  /^[\s\u3000]*(?:(?:private\s+)?(?:note|notat)|メモ)[\s\u3000]*[:：][\s\u3000]?/i;

/** Kanji, kana and the long vowel mark: Japanese letters, which may sit right next to numbers. */
const CJK = String.raw`\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー々`;

/** A time in a range: `9`, `9:30`, `9.30`, `9時`, `9時30分`, `9時半`, `午後3時` (not `3時間`). */
const TIME = String.raw`((?:午前|午後)?\d{1,2}(?:[:.]\d{2}|時(?!間)(?:\d{1,2}分|半)?)?)`;

// Not inside a Latin word or a number: Japanese letters may come right before or after.
const RANGE = new RegExp(
  String.raw`(?<![\p{N}.,:/-]|[^\P{L}${CJK}])${TIME}(?:\s*(am|pm|a|p))?\s*(?:[-–—~]|\bto\b|\btil\b|から)\s*${TIME}(?:\s*(am|pm|a|p))?(?:まで)?(?![\p{N}.,:/-]|[^\P{L}${CJK}]|[時分間半])`,
  'giu',
);

/**
 * Where a word of Japanese written without spaces splits: between kana/kanji and a number, and after
 * a number with a Japanese unit (`1時間`, `9時`, `30分`, `17時まで`) when more text follows.
 */
const SPLIT = new RegExp(
  String.raw`(?<=[${CJK}])(?=\d)|(?<=\d(?:時間半?|時半?|分間?)(?:まで)?)(?=[${CJK}])(?![間半分]|まで|から)`,
  'u',
);

const BILLABLE = new Set(['$', 'billable', 'fakturerbar', 'fakturerbart', '請求', '請求対象']);
const BARE_NUMBER = /^\d+(?:[.,]\d+)?$|^[.,]\d+$/;

interface Word {
  /** Lowercased, trailing punctuation removed. */
  norm: string;
  start: number;
  end: number;
}

export function parseQuick(input: string, projects: QuickProject[]): QuickResult {
  const result: QuickResult = {
    note: null,
    projectId: null,
    duration: null,
    range: null,
    billable: false,
    description: '',
    tokens: [],
  };
  const notePrefix = NOTE_PREFIX.exec(input);
  if (notePrefix) {
    result.note = input.slice(notePrefix[0].length);
    return result;
  }
  // Read in half width (same positions); the description keeps what was typed.
  const text = halfWidth(input);

  const words: Word[] = [...text.matchAll(/\S+/g)].flatMap((m) => {
    const pieces: Word[] = [];
    let at = m.index;
    for (const piece of m[0].split(SPLIT)) {
      const trimmed = piece.replace(/[,;!?、。]+$|(?<=\D)\.$/u, '');
      pieces.push({ norm: trimmed.toLowerCase(), start: at, end: at + trimmed.length });
      at += piece.length;
    }
    return pieces.filter((w) => w.norm);
  });
  const taken = new Set<number>(); // word indexes
  const take = (kind: TokenKind, from: number, to: number) => {
    for (let i = from; i <= to; i++) taken.add(i);
    result.tokens.push({ kind, start: words[from].start, end: words[to].end });
  };
  const free = (from: number, to: number) => {
    for (let i = from; i <= to; i++) if (i >= words.length || taken.has(i)) return false;
    return true;
  };

  // Time range, e.g. "9-17", "9:30 – 16", "9am-5pm", "9 to 17".
  for (const m of text.matchAll(RANGE)) {
    const range = readRange(m[1], m[2], m[3], m[4]);
    if (!range) continue;
    const from = words.findIndex((w) => w.end > m.index);
    let to = from;
    while (to + 1 < words.length && words[to + 1].start < m.index + m[0].length) to++;
    if (from < 0 || !free(from, to)) continue;
    result.range = range;
    take('range', from, to);
    result.tokens[result.tokens.length - 1] = {
      kind: 'range',
      start: m.index,
      end: m.index + m[0].length,
    };
    break;
  }

  // Duration: prefer one with a unit ("8h", "45 min", "1:30"); fall back to a bare number of hours.
  let bare: { from: number; to: number; ms: number } | null = null;
  for (let i = 0; i < words.length && result.duration === null; i++) {
    if (!/^[\d.,]/.test(words[i].norm) || taken.has(i)) continue;
    for (let n = Math.min(4, words.length - i); n >= 1; n--) {
      if (!free(i, i + n - 1)) continue;
      const phrase = words
        .slice(i, i + n)
        .map((w) => w.norm)
        .join(' ');
      const ms = parseDuration(phrase);
      if (ms === null || ms <= 0) continue;
      if (BARE_NUMBER.test(phrase)) {
        if (n === 1 && !bare && ms <= 24 * HOUR) bare = { from: i, to: i, ms };
        continue;
      }
      result.duration = ms;
      take('duration', i, i + n - 1);
      break;
    }
  }
  if (result.duration === null && bare) {
    result.duration = bare.ms;
    take('duration', bare.from, bare.to);
  }

  words.forEach((w, i) => {
    if (!taken.has(i) && BILLABLE.has(w.norm)) {
      result.billable = true;
      take('billable', i, i);
    }
  });

  matchProject(words, projects, free, (id, from, to) => {
    result.projectId = id;
    take('project', from, to);
  });

  // Words that were written together (Japanese without spaces) stay together.
  let previous = -1;
  result.description = words
    .filter((_, i) => !taken.has(i))
    .map((w) => {
      const glued = w.start === previous;
      previous = w.end;
      return (glued ? '' : ' ') + input.slice(w.start, w.end);
    })
    .join('')
    .replace(/^[\s\-–—:,;·]+|[\s\-–—:,;·]+$/g, '');
  result.tokens.sort((a, b) => a.start - b.start);
  return result;
}

function readRange(a: string, aSuffix?: string, b?: string, bSuffix?: string) {
  let start = parseTime(a + (aSuffix ?? ''));
  let end = parseTime((b ?? '') + (bSuffix ?? ''));
  if (start === null || end === null) return null;
  const pm = bSuffix?.toLowerCase().startsWith('p');
  // "1-5pm" → 13–17
  if (!aSuffix && pm && start < 12 * 60 && start + 12 * 60 <= end) start += 12 * 60;
  // "9-5" → 9–17
  if (!bSuffix && end <= start && end < 12 * 60 && end + 12 * 60 > start) end += 12 * 60;
  if (start === end) return null;
  return { start, end };
}

function matchProject(
  words: Word[],
  projects: QuickProject[],
  free: (from: number, to: number) => boolean,
  found: (id: string, from: number, to: number) => void,
) {
  const named = projects.map((p) => ({ id: p.id, parts: p.name.toLowerCase().split(/\s+/) }));

  // Explicit: "#acme" / "@acme" matches the start of a project name.
  for (let i = 0; i < words.length; i++) {
    const w = words[i].norm;
    if (!/^[#@]\S/.test(w) || !free(i, i)) continue;
    const q = w.slice(1);
    const hit = named
      .filter((p) => p.parts.join(' ').startsWith(q) || p.parts.join('').startsWith(q))
      .sort((x, y) => x.parts.join(' ').length - y.parts.join(' ').length)[0];
    if (hit) return found(hit.id, i, i);
  }

  // The full project name, anywhere (longest names first).
  const byLength = [...named].sort(
    (x, y) =>
      y.parts.length - x.parts.length || y.parts.join(' ').length - x.parts.join(' ').length,
  );
  for (const p of byLength) {
    for (let i = 0; i + p.parts.length <= words.length; i++) {
      if (!free(i, i + p.parts.length - 1)) continue;
      if (p.parts.every((part, k) => words[i + k].norm === part))
        return found(p.id, i, i + p.parts.length - 1);
    }
  }

  // Shorthand: the input starts with the first word of exactly one project ("acme 8" → "Acme redesign").
  if (words.length > 0 && free(0, 0) && words[0].norm.length >= 2) {
    const hits = named.filter((p) => p.parts[0] === words[0].norm);
    if (hits.length === 1) found(hits[0].id, 0, 0);
  }
}

/** Removes the tokens of the given kinds from the text (used when a pill is edited by hand). */
export function stripTokens(text: string, tokens: Token[], kinds: TokenKind[]): string {
  let out = text;
  const doomed = tokens.filter((token) => kinds.includes(token.kind));
  for (const t of doomed.sort((a, b) => b.start - a.start))
    out = out.slice(0, t.start) + out.slice(t.end);
  return out.replace(/\s{2,}/g, ' ').trimStart();
}

/** Keeps only the recognized tokens (drops the free text that became the description). */
export function tokensOnly(text: string, tokens: Token[]): string {
  return tokens.map((t) => text.slice(t.start, t.end)).join(' ');
}
