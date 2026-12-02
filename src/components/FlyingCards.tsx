import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { type Flight, flights, land } from '../store/flights.ts';

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Briefly lights up a sidebar row so the eye follows the cards there. */
function pulse(row: Element | null) {
  if (!row) return;
  row.classList.remove('receive');
  void (row as HTMLElement).offsetWidth; // restart the animation
  row.classList.add('receive');
  setTimeout(() => row.classList.remove('receive'), 900);
}

/** The sidebar row for a project (falls back to "All projects"). */
const rowFor = (projectId: string) =>
  document.querySelector(`[data-project-row="${CSS.escape(projectId)}"]`) ??
  document.querySelector('[data-project-row="all"]');

function FlightView({ flight }: { flight: Flight }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const cards = [...(ref.current?.children ?? [])] as HTMLElement[];
    const rows = flight.cards.map((c) => rowFor(c.projectId));
    if (reducedMotion()) {
      new Set(rows).forEach(pulse);
      land(flight.id);
      return;
    }
    const mid = (cards.length - 1) / 2;
    const animations = cards.map((el, i) => {
      const target = rows[i]?.getBoundingClientRect();
      const dx = target ? target.left + 60 - flight.from.x : -flight.from.x;
      const dy = target ? target.top + target.height / 2 - flight.from.y : 0;
      const fan = (i - mid) * 16;
      const tilt = (i - mid) * 7;
      return el.animate(
        [
          {
            transform: `translate(${fan * 0.3}px, 8px) rotate(${tilt * 0.4}deg) scale(0.85)`,
            opacity: 0,
          },
          {
            transform: `translate(${fan}px, -16px) rotate(${tilt}deg) scale(1.04)`,
            opacity: 1,
            offset: 0.28,
          },
          {
            transform: `translate(${fan}px, -16px) rotate(${tilt}deg) scale(1)`,
            opacity: 1,
            offset: 0.4,
          },
          { transform: `translate(${dx}px, ${dy}px) rotate(-4deg) scale(0.32)`, opacity: 0.15 },
        ],
        { duration: 900, delay: i * 90, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'both' },
      );
    });
    animations.forEach((a, i) =>
      a.finished.then(
        () => pulse(rows[i]),
        () => {},
      ),
    );
    Promise.allSettled(animations.map((a) => a.finished)).then(() => land(flight.id));
    return () => animations.forEach((a) => a.cancel());
  }, [flight]);

  return (
    <div ref={ref} className="flight" style={{ left: flight.from.x, top: flight.from.y }}>
      {flight.cards.map((c, i) => (
        <div
          key={i}
          className="flying-card"
          style={{ '--c': c.color, zIndex: flight.cards.length - i } as React.CSSProperties}
        >
          <span className="grow">{c.label}</span>
          {c.meta && <span className="d">{c.meta}</span>}
        </div>
      ))}
    </div>
  );
}

export function FlyingCards() {
  const items = flights.use((s) => s.items);
  if (items.length === 0) return null;
  return createPortal(
    <>
      {items.map((f) => (
        <FlightView key={f.id} flight={f} />
      ))}
    </>,
    document.body,
  );
}
