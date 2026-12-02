import { type ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  onClose: () => void;
  children: ReactNode;
  narrow?: boolean;
  /** Room for the period picker. */
  wide?: boolean;
  /** Open on a side, leaving the rest of the screen in view. */
  place?: 'center' | 'left' | 'right';
  /** Dim the page only lightly (the page behind shows a preview of the dialog's work). */
  light?: boolean;
  label: string;
}

export function Modal({ onClose, children, narrow, wide, place, light, label }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className={`overlay ${place && place !== 'center' ? `place-${place}` : ''} ${light ? 'light' : ''}`}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`dialog ${narrow ? 'narrow' : ''} ${wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
