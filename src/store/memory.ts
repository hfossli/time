/** What the track dialog remembers between entries: the last project, description and billable flag. */

const KEY = 'time.lastUsed.v1';

export interface LastUsed {
  projectId: string | null;
  description: string;
  billable: boolean;
}

const EMPTY: LastUsed = { projectId: null, description: '', billable: false };

export function lastUsed(): LastUsed {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<LastUsed>) };
  } catch {
    return EMPTY;
  }
}

export function remember(value: LastUsed): void {
  localStorage.setItem(KEY, JSON.stringify(value));
}

/** Forgets it all (signing out: the next person on this browser shouldn't see it). */
export function forgetLastUsed(): void {
  localStorage.removeItem(KEY);
}
