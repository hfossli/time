/**
 * Quick entry: understands what people type in the track dialog, e.g.
 *   "8" · "8h" · "8 hours" · "6.5" · "1h 30m" · "Huma 8" · "9-17 workshop" · "#acme 2h review $"
 *   "Note: dentist at 15" (switches to a private note)
 * Norwegian and Swedish words work too ("1t 30m", "9 till 17", "Anteckning: …").
 * Recognized parts become tokens (with spans, for highlighting); the rest is the description.
 */

import { parseDuration, parseTime } from './parse.ts';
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

export const NOTE_PREFIX = /^\s*(?:private\s+)?(?:note|notat|anteckning)\s*:\s?/i;

const RANGE =
  /(?<![\p{L}\p{N}.,:/-])(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm|a|p)?\s*(?:[-–—]|\bto\b|\btill?\b)\s*(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm|a|p)?(?![\p{L}\p{N}.,:/-])/giu;

const BILLABLE = new Set([
  '$',
  'billable',
  'fakturerbar',
  'fakturerbart',
  'debiterbar',
  'debiterbart',
]);
const BARE_NUMBER = /^\d+(?:[.,]\d+)?$|^[.,]\d+$/;

interface Word {
  /** Lowercased, trailing punctuation removed. */
  norm: string;
  start: number;
  end: number;
}

export function parseQuick(text: string, projects: QuickProject[]): QuickResult {
  const result: QuickResult = {
    note: null,
    projectId: null,
    duration: null,
    range: null,
    billable: false,
    description: '',
    tokens: [],
  };
  const notePrefix = NOTE_PREFIX.exec(text);
  if (notePrefix) {
    result.note = text.slice(notePrefix[0].length);
    return result;
  }

  const words: Word[] = [...text.matchAll(/\S+/g)].map((m) => {
    const raw = m[0];
    const trimmed = raw.replace(/[,;!?]+$|(?<=\D)\.$/u, '');
    return { norm: trimmed.toLowerCase(), start: m.index, end: m.index + trimmed.length };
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

  result.description = words
    .filter((_, i) => !taken.has(i))
    .map((w) => text.slice(w.start, w.end))
    .join(' ')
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
