/**
 * Zooming out (day → week or month, week → month) leaves a trail: the days — and, from the day view,
 * the hours — you were just looking at light up briefly in the wider view and fade, so you see where
 * you came from.
 */

import { createStore } from './createStore.ts';

export interface Trail {
  /** `YYYY-MM-DD` days that were in view. */
  days: string[];
  /** Minutes of the day that were in view (day view), or null for whole days. */
  hours: { from: number; to: number } | null;
  /** New for every zoom, so the animation starts over. */
  n: number;
}

export const trail = createStore<{ current: Trail | null }>({ current: null });
export const useTrail = () => trail.use((s) => s.current);

export const TRAIL_MS = 1200;
let timer: ReturnType<typeof setTimeout> | undefined;

export function leaveTrail(days: string[], hours: Trail['hours']): void {
  clearTimeout(timer);
  trail.set({ current: { days, hours, n: (trail.get().current?.n ?? 0) + 1 } });
  timer = setTimeout(() => trail.set({ current: null }), TRAIL_MS);
}
