/**
 * Click-and-drag toggles: press a toggle to flip it, keep the button down and move over the other
 * toggles of the same group to set them the same way — hide every calendar, or show three columns,
 * in one stroke. Keyboard (Space/Enter) works as before; the element handles that itself.
 */

let painting: { group: string; value: boolean } | null = null;

const stop = () => {
  painting = null;
};

/** Props for one toggle of `group`: `on` is its state, `set` changes it. */
export function paintToggle(group: string, on: boolean, set: (value: boolean) => void) {
  return {
    'data-paint': group,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button, a, input')) return;
      e.preventDefault(); // no text selection while painting
      // Touch captures the pointer to where it started; let the other toggles see it pass.
      if (e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId);
      painting = { group, value: !on };
      set(!on);
      window.addEventListener('pointerup', stop, { once: true });
      window.addEventListener('pointercancel', stop, { once: true });
    },
    onPointerEnter: () => {
      if (painting?.group === group && on !== painting.value) set(painting.value);
    },
  };
}
