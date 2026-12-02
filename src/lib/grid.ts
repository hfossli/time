/** The week/day views' hour grid: snapping to 15-minute lines, and what a click or drag tracks. */

export const SNAP = 15;
const DAY = 24 * 60;

/** The nearest grid line (minutes of the day). */
export const snapMinutes = (minutes: number, step = SNAP) => Math.round(minutes / step) * step;

/**
 * The minutes `[start, end]` a create gesture tracks, from where it was pressed to where the pointer
 * is (unsnapped minutes). Everything goes to the nearest grid line — pressing just above 09:00 is
 * 09:00, just as pressing just below is — from the moment it's pressed: a drag runs between the two
 * lines, a click (both points nearest the same line) makes an hour from it.
 */
export function createSpan(from: number, to: number, step = SNAP): [number, number] {
  const a = snapMinutes(from, step);
  const b = snapMinutes(to, step);
  if (a === b) {
    const start = Math.min(a, DAY - step);
    return [start, Math.min(start + 60, DAY)];
  }
  return [Math.min(a, b), Math.max(a, b)];
}
