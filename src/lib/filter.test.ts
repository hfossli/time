import { describe, expect, it } from 'vitest';
import type { Entry } from '../../shared/types.ts';
import { hiddenByFilter } from './filter.ts';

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

describe('hiddenByFilter', () => {
  const before = {
    entries: new Map([
      ['a', entry('a', 'acme')],
      ['h', entry('h', 'huma')],
    ]),
  };
  const hidden = (upsertEntries: Entry[], filter: string | null) =>
    hiddenByFilter({ upsertEntries }, before, filter).map((e) => e.id);

  it('reports new entries outside the filter', () => {
    expect(hidden([entry('n1', 'huma'), entry('n2', 'acme'), entry('n3', null)], 'acme')).toEqual([
      'n1',
      'n3',
    ]);
  });

  it('reports entries moved out of the filter, not ones that were already outside', () => {
    expect(hidden([entry('a', 'huma'), entry('h', null)], 'acme')).toEqual(['a']);
  });

  it('understands the "No project" filter and no filter at all', () => {
    expect(hidden([entry('n', 'acme'), entry('m', null)], '')).toEqual(['n']);
    expect(hidden([entry('n', 'acme')], null)).toEqual([]);
  });
});
