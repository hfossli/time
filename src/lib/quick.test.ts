import { describe, expect, it } from 'vitest';
import { parseQuick, stripTokens, tokensOnly } from './quick.ts';
import { HOUR, MINUTE } from './time.ts';

const projects = [
  { id: 'huma', name: 'Huma' },
  { id: 'acme', name: 'Acme redesign' },
  { id: 'nw', name: 'Northwind API' },
  { id: 'int', name: 'Internal' },
];
const q = (text: string) => parseQuick(text, projects);

describe('parseQuick durations', () => {
  it.each([
    ['8', 8 * HOUR],
    ['8h', 8 * HOUR],
    ['8 hours', 8 * HOUR],
    ['8 timer', 8 * HOUR],
    ['6.5', 6.5 * HOUR],
    ['6,5', 6.5 * HOUR],
    ['7.5h', 7.5 * HOUR],
    ['1h 30m', 90 * MINUTE],
    ['1h30', 90 * MINUTE],
    ['45 min', 45 * MINUTE],
    ['1:15', 75 * MINUTE],
  ])('%s', (text, ms) => {
    const r = q(text);
    expect(r.duration).toBe(ms);
    expect(r.description).toBe('');
    expect(r.tokens).toEqual([{ kind: 'duration', start: 0, end: text.length }]);
  });

  it('prefers a duration with a unit over a bare number in the description', () => {
    const r = q('Sprint 23 planning 2h');
    expect(r.duration).toBe(2 * HOUR);
    expect(r.description).toBe('Sprint 23 planning');
  });

  it('ignores bare numbers that are not plausible hours', () => {
    const r = q('Fix issue 42');
    expect(r.duration).toBeNull();
    expect(r.description).toBe('Fix issue 42');
  });

  it('does not read numbers inside words or dates', () => {
    expect(q('v2 release').duration).toBeNull();
    expect(q('2026-12-01').duration).toBeNull();
  });
});

describe('parseQuick projects', () => {
  it('finds a project name anywhere and keeps the rest as description', () => {
    const r = q('Huma 8');
    expect(r).toMatchObject({ projectId: 'huma', duration: 8 * HOUR, description: '' });
    expect(r.tokens.map((t) => t.kind)).toEqual(['project', 'duration']);
  });

  it('matches multi-word names case-insensitively', () => {
    const r = q('2h northwind api docs');
    expect(r).toMatchObject({ projectId: 'nw', duration: 2 * HOUR, description: 'docs' });
  });

  it('accepts #prefix and a leading first word as shorthand', () => {
    expect(q('#acm 3').projectId).toBe('acme');
    expect(q('@north 1h').projectId).toBe('nw');
    expect(q('acme 3 hours of design').projectId).toBe('acme');
    expect(q('design for acme').projectId).toBeNull();
  });
});

describe('parseQuick ranges, billable, notes', () => {
  it.each([
    ['9-17', 540, 1020],
    ['9:30 – 16', 570, 960],
    ['9-5', 540, 1020],
    ['9am-5pm', 540, 1020],
    ['1-5pm', 780, 1020],
    ['22-02', 1320, 120],
  ])('range %s', (text, start, end) => {
    expect(q(`${text} workshop`)).toMatchObject({ range: { start, end }, description: 'workshop' });
  });

  it('flags billable with $ or the word', () => {
    expect(q('Huma 8 $')).toMatchObject({ billable: true, description: '' });
    expect(q('billable review 2h')).toMatchObject({ billable: true, description: 'review' });
  });

  it('switches to a note with "Note:"', () => {
    expect(q('Note: dentist at 15').note).toBe('dentist at 15');
    expect(q('notat:Syk').note).toBe('Syk');
    expect(q('Notes about 8').note).toBeNull();
  });

  it('strips or keeps tokens', () => {
    const text = 'Huma 8 design review';
    const r = q(text);
    expect(r.description).toBe('design review');
    expect(stripTokens(text, r.tokens, ['project'])).toBe('8 design review');
    expect(tokensOnly(text, r.tokens)).toBe('Huma 8');
  });
});

describe('parseQuick in Japanese', () => {
  it.each([
    ['8時間', 8 * HOUR],
    ['6.5時間', 6.5 * HOUR],
    ['30分', 30 * MINUTE],
    ['1時間30分', 90 * MINUTE],
    ['1時間半', 90 * MINUTE],
    ['８時間', 8 * HOUR],
  ])('duration %s', (text, ms) => {
    const r = q(text);
    expect(r.duration).toBe(ms);
    expect(r.tokens).toEqual([{ kind: 'duration', start: 0, end: text.length }]);
  });

  it('reads space-separated input, keeping the description as typed', () => {
    const r = q('Huma 8時間 レビュー');
    expect(r).toMatchObject({ projectId: 'huma', duration: 8 * HOUR, description: 'レビュー' });
    expect(q('Huma ８ 設計')).toMatchObject({ duration: 8 * HOUR, description: '設計' });
  });

  it.each([
    ['9時-17時', 540, 1020],
    ['9:00〜17:00', 540, 1020],
    ['9:00～17:00', 540, 1020],
    ['9~17', 540, 1020],
    ['9時から17時', 540, 1020],
    ['9時から17時まで', 540, 1020],
    ['9時半-12時', 570, 720],
    ['9時30分-12時', 570, 720],
    ['午後1時-午後3時', 780, 900],
    ['９：００－１７：００', 540, 1020],
  ])('range %s', (text, start, end) => {
    const r = q(`${text} 研修`);
    expect(r).toMatchObject({ range: { start, end }, description: '研修' });
    expect(r.tokens).toEqual([{ kind: 'range', start: 0, end: text.length }]);
  });

  it('does not read "2-3時間" as a time range', () => {
    expect(q('2-3時間 作業').range).toBeNull();
  });

  it('splits words written without spaces where numbers meet Japanese', () => {
    expect(q('打ち合わせ1時間')).toMatchObject({ duration: HOUR, description: '打ち合わせ' });
    expect(q('打ち合わせ9時-10時レビュー')).toMatchObject({
      range: { start: 540, end: 600 },
      description: '打ち合わせ レビュー',
    });
    expect(q('9時から17時まで研修')).toMatchObject({
      range: { start: 540, end: 1020 },
      description: '研修',
    });
    expect(q('同時開発').description).toBe('同時開発');
  });

  it('flags billable with 請求 / 請求対象', () => {
    expect(q('Huma 8時間 請求')).toMatchObject({ billable: true, description: '' });
    expect(q('請求対象 レビュー 2時間')).toMatchObject({ billable: true, description: 'レビュー' });
  });

  it('switches to a note with "メモ:" or "メモ："', () => {
    expect(q('メモ：歯医者 15時').note).toBe('歯医者 15時');
    expect(q('メモ: 歯医者').note).toBe('歯医者');
    expect(q('メモ 8時間').note).toBeNull();
  });
});
