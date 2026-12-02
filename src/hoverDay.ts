/**
 * Which calendar day the pointer is over (a month cell, a week/day header, a day column, the lane),
 * so keyboard shortcuts like N (note) and C (track) can act on that day.
 */

let hovered: HTMLElement | null = null;

export function watchHoveredDay(): () => void {
  const onOver = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>('.view [data-day]');
    hovered = el ?? null;
  };
  const onLeave = () => (hovered = null);
  document.addEventListener('pointerover', onOver);
  document.documentElement.addEventListener('pointerleave', onLeave);
  return () => {
    document.removeEventListener('pointerover', onOver);
    document.documentElement.removeEventListener('pointerleave', onLeave);
  };
}

/** `YYYY-MM-DD` of the day under the pointer, if it's still on screen. */
export function hoveredDay(): string | null {
  return hovered?.isConnected ? (hovered.dataset.day ?? null) : null;
}
