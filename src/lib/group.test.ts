import { describe, expect, it } from 'vitest';
import type { Entry } from '../../shared/types.ts';
import { applyGroupFields, groupFields } from './group.ts';

const entry = (id: string, fields: Partial<Entry> = {}): Entry => ({
  id,
  description: 'Review',
  note: '',
  projectId: 'p',
  day: '2026-12-01',
  start: null,
  end: null,
  duration: 3_600_000,
  billable: true,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});

describe('groupFields', () => {
  it('keeps what the entries share and marks the rest mixed', () => {
    const { fields, mixed } = groupFields([
      entry('a'),
      entry('b', { description: 'Other', locked: true }),
    ]);
    expect(fields).toEqual({ projectId: 'p', description: '', billable: true, locked: false });
    expect(mixed).toEqual({ projectId: false, description: true, billable: false, locked: true });
  });
});

describe('applyGroupFields', () => {
  const group = [entry('a'), entry('b', { description: 'Other', projectId: 'q' })];
  const { mixed } = groupFields(group);

  it('leaves mixed fields as each entry has them unless the user set them', () => {
    const fields = { projectId: null, description: '', billable: false, locked: false };
    expect(applyGroupFields(group[1], fields, mixed, {})).toMatchObject({
      projectId: 'q',
      description: 'Other',
      billable: false, // shared, so the dialog's value applies
    });
    expect(applyGroupFields(group[1], fields, mixed, { projectId: true })).toMatchObject({
      projectId: null,
      description: 'Other',
    });
  });

  it('applies a description set by the user to every entry', () => {
    const fields = { projectId: null, description: 'Done', billable: true, locked: false };
    for (const e of group)
      expect(applyGroupFields(e, fields, mixed, { description: true }).description).toBe('Done');
  });
});
