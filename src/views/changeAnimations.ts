/**
 * The Changes panel's animations: entries and notes that appear pop into their day or time slot,
 * changed ones pulse, and ones that disappear shrink away. Elements are found by `data-entry-id` /
 * `data-note-id` inside the view, so every view gets them.
 */

import type { Moved } from '../lib/history.ts';

export interface MovedItems {
  entries: Moved;
  notes: Moved;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function find(kind: 'entry' | 'note', ids: string[]): HTMLElement[] {
  return ids.flatMap((id) => [
    ...document.querySelectorAll<HTMLElement>(`.view [data-${kind}-id="${CSS.escape(id)}"]`),
  ]);
}

const POP: Keyframe[] = [
  { transform: 'scale(0.2)', opacity: 0, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
  { transform: 'scale(1.16)', opacity: 1, offset: 0.45, easing: 'ease-in-out' },
  { transform: 'scale(0.94)', offset: 0.7, easing: 'ease-in-out' },
  { transform: 'scale(1.03)', offset: 0.86, easing: 'ease-out' },
  { transform: 'scale(1)', opacity: 1 },
];

/** Table rows slide in instead of growing (a whole row scaling looks odd). */
const ROW_IN: Keyframe[] = [
  { transform: 'translateX(-14px)', opacity: 0, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1.2)' },
  { transform: 'none', opacity: 1 },
];

const PULSE: Keyframe[] = [
  { transform: 'scale(1)', outline: '2px solid var(--accent)', outlineOffset: '0px' },
  { transform: 'scale(1.07)', offset: 0.35 },
  { transform: 'scale(1)', outline: '2px solid transparent', outlineOffset: '5px' },
];

const POP_OUT: Keyframe[] = [
  { transform: 'scale(1)', opacity: 1, easing: 'ease-out' },
  { transform: 'scale(1.1)', opacity: 1, offset: 0.25, easing: 'cubic-bezier(0.5, 0, 0.8, 0.3)' },
  { transform: 'scale(0.15)', opacity: 0 },
];

/** A short delay between items, so a pasted week pops in one after another (but not for long). */
const staggerOf = (n: number) => Math.min(45, 420 / Math.max(1, n));

/** Pops in what appeared and pulses what changed. Call once the new data has rendered. */
export function popIn(moved: MovedItems): void {
  if (reducedMotion()) return;
  const appeared = [...find('entry', moved.entries.added), ...find('note', moved.notes.added)];
  const stagger = staggerOf(appeared.length);
  appeared.forEach((el, i) => {
    const row = el.classList.contains('tv-row');
    el.animate(row ? ROW_IN : POP, {
      duration: row ? 300 : 480,
      delay: i * stagger,
      fill: 'backwards',
    });
  });
  for (const el of [...find('entry', moved.entries.changed), ...find('note', moved.notes.changed)])
    el.animate(PULSE, { duration: 560, easing: 'ease-out' });
}

/**
 * Shrinks away copies of what's about to disappear, where it was. Call before the new data renders
 * (React removes the real elements). Table rows just go.
 */
export function popOut(moved: MovedItems): void {
  if (reducedMotion()) return;
  const leaving = [...find('entry', moved.entries.removed), ...find('note', moved.notes.removed)];
  for (const el of leaving) {
    if (el.classList.contains('tv-row')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const style = getComputedStyle(el);
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('data-entry-id');
    ghost.removeAttribute('data-note-id');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      margin: '0',
      zIndex: '60',
      pointerEvents: 'none',
      font: style.font,
      color: style.color,
    });
    document.body.append(ghost);
    void ghost
      .animate(POP_OUT, { duration: 340 })
      .finished.catch(() => {})
      .finally(() => ghost.remove());
  }
}
