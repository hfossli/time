/**
 * The Cat: a little pixel-art mascot that walks along the bottom of the window.
 * Sprites are drawn as text (one character per pixel), and its walk is a pure step function so it can
 * be tested without a clock.
 */

/** One character per pixel; `.` is transparent. Faces right. */
export type Sprite = readonly string[];

export const CAT_COLORS: Readonly<Record<string, string>> = {
  o: '#2a1c14', // outline
  f: '#e8954a', // fur
  d: '#c46a2c', // stripes
  w: '#f7e4c6', // chest, muzzle, paws
  p: '#f29aa8', // nose, inner ears
  e: '#1b1410', // eyes
};

const HEAD_AND_BODY = [
  '...........o...o..',
  '.o........opo.opo.',
  'ofo.......offfffo.',
  'of........ofefefo.',
  'of........offpffo.',
  'ofooooooooffwwwfo.',
  '.offdffdffofwwfo..',
  '..offdffdffffwwo..',
  '..offfffffffffo...',
];

/** Two walking frames and a sitting one; all the same size. */
export const CAT_SPRITES = {
  walk: [
    [...HEAD_AND_BODY, '..ofooooooooofo...', '..ow.o.....ow.o...', '..oo.......oo.....'],
    [...HEAD_AND_BODY, '..ooofooooofooo...', '....ow.o.....owo..', '....oo.......oo...'],
  ],
  sit: [
    '...........o...o..',
    '..........opo.opo.',
    '..........offfffo.',
    '..........ofefefo.',
    '..........offpffo.',
    '......ooooffwwwfo.',
    '.....offdfoowwwo..',
    '....offdfffowwwo..',
    '....offdffffwwwo..',
    '....offfffffowwo..',
    '.oooofffffffowwo..',
    'offfoooooooooooo..',
  ],
} as const satisfies { walk: readonly Sprite[]; sit: Sprite };

export const CAT_WIDTH = CAT_SPRITES.sit[0].length;
export const CAT_HEIGHT = CAT_SPRITES.sit.length;

export interface PixelRun {
  x: number;
  y: number;
  /** How many pixels wide (neighbours of the same color are drawn as one rectangle). */
  w: number;
  color: string;
}

/** A sprite as horizontal runs of one color, for drawing with few SVG rects. */
export function spriteRuns(sprite: Sprite, colors = CAT_COLORS): PixelRun[] {
  const runs: PixelRun[] = [];
  sprite.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      const color = colors[ch];
      if (color) runs.push({ x, y, w: end - x, color });
      x = end;
    }
  });
  return runs;
}

export type CatPose = 'walk' | 'sit';

export interface CatState {
  /** Left edge, in CSS pixels from the left of the floor. */
  x: number;
  /** 1 walks right, -1 walks left. */
  dir: 1 | -1;
  pose: CatPose;
  /** Seconds left in this pose. */
  left: number;
  /** Seconds walked so far (picks the walking frame). */
  walked: number;
}

/** CSS pixels per second. */
export const CAT_SPEED = 28;
/** Seconds per walking frame. */
export const CAT_STEP = 0.2;

/** Where the Cat starts: somewhere on the floor, walking. `random` is in [0, 1). */
export function initialCat(floor: number, width: number, random: () => number): CatState {
  return {
    x: Math.max(0, (floor - width) * random()),
    dir: random() < 0.5 ? -1 : 1,
    pose: 'walk',
    left: 4 + random() * 8,
    walked: 0,
  };
}

/**
 * The Cat `dt` seconds later on a floor `floor` pixels wide (the Cat is `width` wide). It walks, turns
 * around at the edges, and every so often sits down for a while — then walks off, maybe the other way.
 */
export function stepCat(
  cat: CatState,
  dt: number,
  floor: number,
  width: number,
  random: () => number,
): CatState {
  const max = Math.max(0, floor - width);
  let next: CatState = { ...cat, left: cat.left - dt };
  if (next.pose === 'walk') {
    let x = cat.x + cat.dir * CAT_SPEED * dt;
    let dir = cat.dir;
    if (x >= max) [x, dir] = [max, -1];
    else if (x <= 0) [x, dir] = [0, 1];
    next = { ...next, x, dir, walked: cat.walked + dt };
  } else {
    next.x = Math.min(Math.max(next.x, 0), max); // the window may have shrunk
  }
  if (next.left > 0) return next;
  return next.pose === 'walk'
    ? { ...next, pose: 'sit', left: 2 + random() * 4 }
    : {
        ...next,
        pose: 'walk',
        left: 5 + random() * 10,
        dir: random() < 0.3 ? (-next.dir as 1 | -1) : next.dir,
      };
}

/** The sprite to draw for the Cat now. */
export function catSprite(cat: CatState): Sprite {
  if (cat.pose === 'sit') return CAT_SPRITES.sit;
  return CAT_SPRITES.walk[Math.floor(cat.walked / CAT_STEP) % CAT_SPRITES.walk.length];
}
