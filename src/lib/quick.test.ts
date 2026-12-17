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
    ['9 till 17', 540, 1020],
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
    expect(q('debiterbar möte 2 tim')).toMatchObject({
      billable: true,
      duration: 2 * HOUR,
      description: 'möte',
    });
  });

  it('switches to a note with "Note:"', () => {
    expect(q('Note: dentist at 15').note).toBe('dentist at 15');
    expect(q('notat:Syk').note).toBe('Syk');
    expect(q('Anteckning: tandläkare').note).toBe('tandläkare');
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
