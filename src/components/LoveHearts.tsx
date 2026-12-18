import type { CSSProperties } from 'react';
import { loveHearts } from '../lib/theme.ts';

const HEARTS = loveHearts(18);

/** The Pink theme's Love Hearts: drifting up behind everything, never in the way of a click. */
export function LoveHearts() {
  return (
    <div className="love-hearts" aria-hidden="true">
      {HEARTS.map((h, i) => (
        <span
          key={i}
          className="love-heart"
          style={
            {
              left: `${h.left}%`,
              '--heart-rest': `${h.rest}vh`,
              '--heart-size': `${h.size}px`,
              '--heart-drift': `${h.drift}px`,
              '--heart-opacity': h.opacity,
              animationDuration: `${h.duration}s`,
              animationDelay: `${h.delay}s`,
            } as CSSProperties
          }
        >
          <svg viewBox="0 0 24 24" width="100%" height="100%">
            <path d="M12 21.35 10.55 20C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z" />
          </svg>
        </span>
      ))}
    </div>
  );
}
