import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { ui, type UiState, useUi } from '../store/ui.ts';

/** Length of a page slide; the wheel stepper waits this long before the next step. */
export const PAGE_MS = 240;

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A static copy of the page as it looks right now (attributes that identify things removed). */
function snapshot(content: HTMLElement, layer: HTMLElement) {
  const ghost = content.cloneNode(true) as HTMLElement;
  for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]) {
    for (const name of el.getAttributeNames())
      if (name.startsWith('data-') || name === 'id' || name === 'role' || name.startsWith('aria-'))
        el.removeAttribute(name);
  }
  ghost.setAttribute('aria-hidden', 'true');
  layer.replaceChildren(ghost);
  // cloneNode doesn't copy scroll positions.
  const from = content.querySelectorAll<HTMLElement>('.tg-scroll');
  ghost.querySelectorAll<HTMLElement>('.tg-scroll').forEach((el, i) => {
    el.scrollTop = from[i]?.scrollTop ?? 0;
  });
}

/**
 * Slides between pages (months, weeks, days) when the visible period changes — whatever changed it:
 * wheel, keys, buttons. Just before the change (a store subscription runs before React re-renders) the
 * old page is copied into `layerRef`; after the re-render the copy slides out and the new page slides in.
 * Only transform/opacity are animated.
 */
export function usePageTransition(
  contentRef: RefObject<HTMLElement | null>,
  keyOf: (s: UiState) => string | null,
  axis: 'x' | 'y',
): RefObject<HTMLDivElement | null> {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const key = useUi(keyOf);
  const keyOfRef = useRef(keyOf);
  const lastKey = useRef(key);
  const direction = useRef(0);

  useEffect(() => {
    keyOfRef.current = keyOf;
  });

  useEffect(() => {
    const unsubscribe = ui.subscribe(() => {
      const next = keyOfRef.current(ui.get());
      const previous = lastKey.current;
      if (next === previous) return;
      lastKey.current = next;
      const content = contentRef.current;
      const layer = layerRef.current;
      if (!next || !previous || !content || !layer || reducedMotion()) return;
      snapshot(content, layer);
      direction.current = next > previous ? 1 : -1;
    });
    return () => {
      unsubscribe();
    };
  }, [contentRef]);

  useLayoutEffect(() => {
    const dir = direction.current;
    direction.current = 0;
    if (key === null) return; // this view isn't showing
    const content = contentRef.current;
    const layer = layerRef.current;
    const ghost = layer?.firstElementChild;
    if (!dir || !content || !layer || !ghost) return;
    const at = (percent: number) =>
      axis === 'x' ? `translateX(${percent}%)` : `translateY(${percent}%)`;
    const timing = { duration: PAGE_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
    ghost
      .animate(
        [
          { transform: at(0), opacity: 1 },
          { transform: at(-dir * 28), opacity: 0 },
        ],
        timing,
      )
      .finished.finally(() => {
        // A quicker next step may already have put a newer copy there.
        if (layer.firstElementChild === ghost) layer.replaceChildren();
      })
      .catch(() => {});
    content.animate(
      [
        { transform: at(dir * 28), opacity: 0 },
        { transform: at(0), opacity: 1 },
      ],
      timing,
    );
  }, [key, axis, contentRef]);

  return layerRef;
}
