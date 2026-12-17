/**
 * Editing several entries at once in the track dialog: the fields they share, which ones differ
 * (shown as "Mixed"), and what saving does to each entry — only fields the user set are applied.
 */

import type { Entry } from '../../shared/types.ts';

export interface GroupFields {
  projectId: string | null;
  description: string;
  billable: boolean;
  locked: boolean;
}

export type GroupField = 'projectId' | 'description' | 'billable' | 'locked';

export type Mixed = Record<GroupField, boolean>;

const FIELDS: GroupField[] = ['projectId', 'description', 'billable', 'locked'];

/**
 * What the entries share. A field that differs is "mixed": its value here is the dialog's starting
 * point (no project, no description, off) and it only applies once the user sets it.
 */
export function groupFields(entries: Entry[]): { fields: GroupFields; mixed: Mixed } {
  const [first] = entries;
  const mixed = Object.fromEntries(
    FIELDS.map((f) => [f, entries.some((e) => e[f] !== first[f])]),
  ) as Mixed;
  return {
    fields: {
      projectId: mixed.projectId ? null : first.projectId,
      description: mixed.description ? '' : first.description,
      billable: mixed.billable ? false : first.billable,
      locked: mixed.locked ? false : first.locked,
    },
    mixed,
  };
}

/** The entry with the fields that apply: those the entries shared, and those the user set. */
export function applyGroupFields(
  entry: Entry,
  fields: GroupFields,
  mixed: Mixed,
  set: Partial<Record<GroupField, boolean>>,
): Entry {
  const next = { ...entry };
  for (const f of FIELDS) if (!mixed[f] || set[f]) Object.assign(next, { [f]: fields[f] });
  return next;
}
