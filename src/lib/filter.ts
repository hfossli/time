import type { Change, Entry } from '../../shared/types.ts';

/** How the sidebar knows a project: its id, or `''` for time without a project. */
export const projectKey = (e: { projectId: string | null }) => e.projectId ?? '';

/** Does `e` show — is its project switched on in the sidebar? */
export const isShown = (e: Entry, hidden: readonly string[]) =>
  hidden.length === 0 || !hidden.includes(projectKey(e));

/** The one project still shown when every other is switched off (new time goes there), else null. */
export function soleProject(hidden: readonly string[], keys: readonly string[]): string | null {
  if (hidden.length === 0) return null;
  const shown = keys.filter((k) => !hidden.includes(k));
  return shown.length === 1 ? shown[0] : null;
}

/** Entries a change puts out of sight: new ones in hidden projects, or ones moved into one. */
export function hiddenByFilter(
  change: Change,
  before: { entries: Map<string, Entry> },
  hidden: readonly string[],
): Entry[] {
  if (hidden.length === 0) return [];
  return (change.upsertEntries ?? []).filter((e) => {
    if (isShown(e, hidden)) return false;
    const old = before.entries.get(e.id);
    return !old || isShown(old, hidden);
  });
}
