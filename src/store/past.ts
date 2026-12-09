/**
 * While the Changes panel shows an earlier version of the data, the views read it instead of the live
 * data (`useData`), and nothing can be changed until you're back at now.
 */

import { createStore } from './createStore.ts';
import type { DataState } from './data.ts';
import { t } from '../lib/i18n.ts';
import { toast } from './toasts.ts';

export const past = createStore<{ state: DataState | null; leave: (() => void) | null }>({
  state: null,
  leave: null,
});

/** Shows `state` instead of the live data (null: live again). `leave` returns to now. */
export function showPast(state: DataState | null, leave: (() => void) | null = null): void {
  past.set({ state, leave: state ? leave : null });
}

/** True when an earlier version is shown — and says so, so a blocked edit isn't silent. */
export function blockedByPast(): boolean {
  const { state, leave } = past.get();
  if (!state) return false;
  toast(t('You’re looking at an earlier version — go back to now to make changes'), {
    action: leave ? { label: t('Back to now'), run: leave } : undefined,
  });
  return true;
}
