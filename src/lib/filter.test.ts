import { describe, expect, it } from 'vitest';
import type { Entry } from '../../shared/types.ts';
import { hiddenByFilter, isShown, soleProject } from './filter.ts';

const entry = (id: string, projectId: string | null): Entry => ({
  id,
  description: '',
  note: '',
  projectId,
  day: '2026-12-01',
  start: null,
  end: null,
  duration: 3_600_000,
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
});

describe('hidden projects', () => {
  const before = {
    entries: new Map([
      ['a', entry('a', 'acme')],
      ['h', entry('h', 'huma')],
    ]),
  };
  const hidden = (upsertEntries: Entry[], off: string[]) =>
    hiddenByFilter({ upsertEntries }, before, off).map((e) => e.id);

  it('reports new entries in projects that are switched off', () => {
    expect(
      hidden([entry('n1', 'huma'), entry('n2', 'acme'), entry('n3', null)], ['huma', '']),
    ).toEqual(['n1', 'n3']);
  });

  it('reports entries moved into a hidden project, not ones that were already there', () => {
    expect(hidden([entry('a', 'huma'), entry('h', null)], ['huma', ''])).toEqual(['a']);
  });

  it('knows "No project" by an empty key, and that nothing is hidden by default', () => {
    expect(isShown(entry('m', null), [''])).toBe(false);
    expect(isShown(entry('m', null), [])).toBe(true);
    expect(hidden([entry('n', 'acme')], [])).toEqual([]);
  });

  it('finds the one project left shown', () => {
    const keys = ['acme', 'huma', ''];
    expect(soleProject(['huma', ''], keys)).toBe('acme');
    expect(soleProject(['huma'], keys)).toBeNull();
    expect(soleProject([], keys)).toBeNull();
  });
});
