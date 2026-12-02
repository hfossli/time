import { useSyncExternalStore } from 'react';

/** Minimal external store: immutable state + selector hook. */
export function createStore<S>(initial: S) {
  let state = initial;
  const listeners = new Set<() => void>();
  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  };
  return {
    get: () => state,
    set(update: Partial<S> | ((s: S) => Partial<S>)) {
      const patch = typeof update === 'function' ? update(state) : update;
      state = { ...state, ...patch };
      for (const fn of listeners) fn();
    },
    subscribe,
    /** Selectors must return stable references (state fields or primitives). */
    use<T>(selector: (s: S) => T): T {
      return useSyncExternalStore(subscribe, () => selector(state));
    },
  };
}
