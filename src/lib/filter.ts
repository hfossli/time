import type { Change, Entry } from '../../shared/types.ts';

/** Does `e` show under the sidebar project filter? (`''` = "No project", null = no filter) */
export const matchesFilter = (e: Entry, filter: string | null) =>
  filter === null || (e.projectId ?? '') === filter;

/** Entries a change puts out of sight: new ones outside the filter, or ones moved out of it. */
export function hiddenByFilter(
  change: Change,
  before: { entries: Map<string, Entry> },
  filter: string | null,
): Entry[] {
  if (filter === null) return [];
  return (change.upsertEntries ?? []).filter((e) => {
    if (matchesFilter(e, filter)) return false;
    const old = before.entries.get(e.id);
    return !old || matchesFilter(old, filter);
  });
}
