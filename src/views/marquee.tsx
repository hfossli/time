import { useRef, useState } from 'react';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What a marquee (or a right-click) picked: entry ids and note ids. */
export interface Picked {
  entries: string[];
  notes: string[];
}

const NOTHING: Picked = { entries: [], notes: [] };
const SELECTABLE = '[data-entry-id], [data-note-id]';

function pick(
  el: HTMLElement | null | undefined,
  into: { entries: Set<string>; notes: Set<string> },
) {
  if (el?.dataset.entryId) into.entries.add(el.dataset.entryId);
  else if (el?.dataset.noteId) into.notes.add(el.dataset.noteId);
}

/**
 * Ctrl/⌘ + drag draws a rectangle that selects every entry (`[data-entry-id]`) and note
 * (`[data-note-id]`) it touches inside the container. On release `onSelect` gets what was picked; a
 * Ctrl-click without dragging picks the item under the pointer (on a Mac that's the secondary click).
 * Views call `start/move/end` from their pointer handlers.
 */
export function useMarquee(
  onSelect: (picked: Picked, at: { clientX: number; clientY: number }) => void,
) {
  const [box, setBox] = useState<Box | null>(null);
  const [hits, setHits] = useState<Picked>(NOTHING);
  const drag = useRef<{
    container: HTMLElement;
    box: Box;
    hits: Picked;
    start: Picked;
    moved: boolean;
  } | null>(null);

  const start = (e: React.PointerEvent, container: HTMLElement): boolean => {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return false;
    e.preventDefault();
    e.stopPropagation();
    container.setPointerCapture(e.pointerId);
    const under = { entries: new Set<string>(), notes: new Set<string>() };
    pick((e.target as HTMLElement).closest<HTMLElement>(SELECTABLE), under);
    const b = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
    drag.current = {
      container,
      box: b,
      hits: NOTHING,
      start: { entries: [...under.entries], notes: [...under.notes] },
      moved: false,
    };
    setBox(b);
    setHits(NOTHING);
    return true;
  };

  const move = (e: React.PointerEvent): boolean => {
    const d = drag.current;
    if (!d) return false;
    const b = { ...d.box, x1: e.clientX, y1: e.clientY };
    d.box = b;
    d.moved ||= Math.hypot(b.x1 - b.x0, b.y1 - b.y0) > 4;
    const [left, right] = [Math.min(b.x0, b.x1), Math.max(b.x0, b.x1)];
    const [top, bottom] = [Math.min(b.y0, b.y1), Math.max(b.y0, b.y1)];
    const found = { entries: new Set<string>(), notes: new Set<string>() };
    for (const el of d.container.querySelectorAll<HTMLElement>(SELECTABLE)) {
      const r = el.getBoundingClientRect();
      if (r.left < right && r.right > left && r.top < bottom && r.bottom > top) pick(el, found);
    }
    d.hits = { entries: [...found.entries], notes: [...found.notes] };
    setBox(b);
    setHits(d.hits);
    return true;
  };

  const end = (e: { clientX: number; clientY: number }): boolean => {
    const d = drag.current;
    if (!d) return false;
    drag.current = null;
    setBox(null);
    setHits(NOTHING);
    const picked = d.moved ? d.hits : d.start;
    if (picked.entries.length + picked.notes.length > 0) onSelect(picked, e);
    return true;
  };

  /** Ctrl-click on a Mac fires `contextmenu`; while a marquee runs that must not open anything. */
  const onContextMenuCapture = (e: React.MouseEvent) => {
    if (!drag.current) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const isHit = (id: string) => hits.entries.includes(id) || hits.notes.includes(id);

  return { start, move, end, onContextMenuCapture, isHit, box };
}

export function Marquee({ box }: { box: Box | null }) {
  if (!box) return null;
  return (
    <div
      className="marquee"
      style={{
        left: Math.min(box.x0, box.x1),
        top: Math.min(box.y0, box.y1),
        width: Math.abs(box.x1 - box.x0),
        height: Math.abs(box.y1 - box.y0),
      }}
    />
  );
}
