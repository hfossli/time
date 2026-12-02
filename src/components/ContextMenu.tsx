import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { closeMenu, menu } from '../store/menu.ts';

/** Right-click menu at the pointer. Closes on outside click, Escape, scroll, resize or blur. */
export function ContextMenu() {
  const open = menu.use((s) => s.open);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return setPos(null);
    const { offsetWidth: w, offsetHeight: h } = el;
    setPos({
      left: Math.max(8, Math.min(open.x, window.innerWidth - w - 8)),
      top: open.y + h > window.innerHeight - 8 ? Math.max(8, open.y - h) : open.y,
    });
    el.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({
      preventScroll: true,
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('blur', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('blur', closeMenu);
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      className="popover context-menu"
      role="menu"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const items = [
          ...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []),
        ];
        const i = items.indexOf(document.activeElement as HTMLElement);
        if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus();
        else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length]?.focus();
        else return;
        e.preventDefault();
      }}
    >
      {open.items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          className={`menu-item ${item.danger ? 'danger' : ''}`}
          disabled={item.disabled}
          onClick={() => {
            closeMenu();
            item.run();
          }}
        >
          {item.icon && <item.icon size={14} />}
          <span className="grow">{item.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
