import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  anchor: HTMLElement;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  className?: string;
}

/** Floating panel below (or above, when out of room) its anchor. Closes on outside click / Escape. */
export function Popover({ anchor, onClose, children, width, className = '' }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const el = ref.current!;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const below = a.bottom + 4 + h < window.innerHeight - 8;
    setPos({
      left: Math.max(8, Math.min(a.left, window.innerWidth - w - 8)),
      top: below ? a.bottom + 4 : Math.max(8, a.top - h - 4),
    });
  }, [anchor]);

  useLayoutEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchor.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      className={`popover ${className}`}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width }}
      role="dialog"
    >
      {children}
    </div>,
    document.body,
  );
}
