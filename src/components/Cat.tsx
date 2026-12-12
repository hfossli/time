import { useEffect, useRef } from 'react';
import {
  CAT_HEIGHT,
  CAT_SPRITES,
  CAT_WIDTH,
  catSprite,
  initialCat,
  type Sprite,
  spriteRuns,
  stepCat,
} from '../lib/cat.ts';

/** CSS pixels per sprite pixel. */
const SCALE = 2;
const WIDTH = CAT_WIDTH * SCALE;
const SPRITES: Sprite[] = [...CAT_SPRITES.walk, CAT_SPRITES.sit];

/**
 * The Cat, the app's mascot: walks along the bottom of the window (see `src/lib/cat.ts`). It never
 * takes a click, and sits still when the system asks for reduced motion.
 */
export function Cat() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const frames = [...el.querySelectorAll<SVGGElement>('g')];
    let cat = initialCat(window.innerWidth, WIDTH, Math.random);
    const draw = () => {
      el.style.transform = `translateX(${Math.round(cat.x)}px) scaleX(${cat.dir})`;
      const sprite = catSprite(cat);
      frames.forEach((g, i) => (g.style.display = SPRITES[i] === sprite ? '' : 'none'));
      el.dataset.pose = cat.pose;
    };
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    if (still.matches) {
      cat = { ...cat, pose: 'sit' };
      draw();
      return;
    }
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      // A hidden tab pauses frames; don't jump across the window when it comes back.
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      cat = stepCat(cat, dt, window.innerWidth, WIDTH, Math.random);
      draw();
      raf = requestAnimationFrame(tick);
    };
    draw();
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="cat" ref={ref} data-testid="cat" aria-hidden="true">
      <svg
        width={WIDTH}
        height={CAT_HEIGHT * SCALE}
        viewBox={`0 0 ${CAT_WIDTH} ${CAT_HEIGHT}`}
        shapeRendering="crispEdges"
      >
        {SPRITES.map((sprite, i) => (
          <g key={i} style={i === 0 ? undefined : { display: 'none' }}>
            {spriteRuns(sprite).map((r) => (
              <rect key={`${r.x},${r.y}`} x={r.x} y={r.y} width={r.w} height={1} fill={r.color} />
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
