// A pixelated cat that walks along the bottom of the window in Pink Mode.
// Each character is one pixel: o outline, p pink fur, w light belly/ears, e eye, n nose.
const FRAME_A = [
  '..oo....oo........',
  '.opo....opo.......',
  '.oppoooooppo......',
  '.opppppppppo......',
  '.oppeppeppo.....oo',
  '.opppnnpppo....opo',
  '..oppwwppoooooopo.',
  '..opppppppppppppo.',
  '..oppwwwwwwpppppo.',
  '..opppppppppppoo..',
  '..oppoppo.oppoo...',
  '..ooo.ooo.ooo.oo..',
];
const FRAME_B = [
  '..oo....oo........',
  '.opo....opo.......',
  '.oppoooooppo....oo',
  '.opppppppppo...opo',
  '.oppeppeppo...opo.',
  '.opppnnpppo..opo..',
  '..oppwwppooooopo..',
  '..opppppppppppo...',
  '..oppwwwwwwpppo...',
  '..opppppppppppo...',
  '...oppo.oppo.oo...',
  '...ooo..ooo.......',
];
const COLORS: Record<string, string> = {
  o: 'var(--cat-outline)',
  p: 'var(--cat-fur)',
  w: 'var(--cat-belly)',
  e: 'var(--cat-outline)',
  n: 'var(--cat-nose)',
};

function Frame({ rows, className }: { rows: string[]; className: string }) {
  return (
    <g className={className}>
      {rows.flatMap((row, y) =>
        [...row].map((c, x) =>
          COLORS[c] ? (
            <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={COLORS[c]} />
          ) : null,
        ),
      )}
    </g>
  );
}

export function PinkCat() {
  return (
    <div className="pink-cat" aria-hidden="true" data-testid="pink-cat">
      <div className="pink-cat-walker">
        <svg viewBox="0 0 18 12" width={72} height={48} shapeRendering="crispEdges">
          <Frame rows={FRAME_A} className="cat-frame-a" />
          <Frame rows={FRAME_B} className="cat-frame-b" />
        </svg>
        <span className="pink-cat-rawr">rawr~</span>
      </div>
    </div>
  );
}
