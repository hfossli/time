/** The week/day views' hour grid: snapping to 15-minute lines, and what a click or drag tracks. */

export const SNAP = 15;
const DAY = 24 * 60;

/** The nearest grid line (minutes of the day). */
export const snapMinutes = (minutes: number, step = SNAP) => Math.round(minutes / step) * step;

/**
 * The minutes `[start, end]` a create gesture tracks, from where it was pressed to where the pointer
 * is (unsnapped minutes). A drag runs between the grid lines nearest those two points — pressing just
 * above 09:00 starts at 09:00, just as pressing just below does. A click (both points nearest the same
 * line) makes an hour from the top of the slot clicked in.
 */
export function createSpan(from: number, to: number, step = SNAP): [number, number] {
  const a = snapMinutes(from, step);
  const b = snapMinutes(to, step);
  if (a === b) {
    const start = Math.min(Math.floor(from / step) * step, DAY - step);
    return [start, Math.min(start + 60, DAY)];
  }
  return [Math.min(a, b), Math.max(a, b)];
}
