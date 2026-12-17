/**
 * The Cat: a little pixel-art mascot that walks along the bottom of the window, and jumps up onto a
 * floating dialog when one opens.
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

/** Two walking frames, a leap and a sitting one; all the same size. */
export const CAT_SPRITES = {
  walk: [
    [...HEAD_AND_BODY, '..ofooooooooofo...', '..ow.o.....ow.o...', '..oo.......oo.....'],
    [...HEAD_AND_BODY, '..ooofooooofooo...', '....ow.o.....owo..', '....oo.......oo...'],
  ],
  /** Mid-air: hind legs pushing off behind, front paws reaching ahead. */
  jump: [...HEAD_AND_BODY, '..ofooooooooofo...', '.owo.........owo..', 'oo.............oo.'],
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
} as const satisfies { walk: readonly Sprite[]; jump: Sprite; sit: Sprite };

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

export type CatPose = 'walk' | 'sit' | 'jump';

/**
 * Something the Cat can stand on: the floor (the bottom of the window) or the top edge of a floating
 * dialog. `left` and `right` are CSS pixels from the left of the window; `y` is how high the surface is
 * above the bottom of the window.
 */
export interface Ledge {
  id: string;
  left: number;
  right: number;
  y: number;
}

/** The bottom of a window `width` pixels wide. */
export const floorLedge = (width: number): Ledge => ({ id: 'floor', left: 0, right: width, y: 0 });

/** A leap from one surface to another (an arc through the air). */
export interface Jump {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** Seconds in the air so far. */
  t: number;
  /** Seconds the whole leap takes. */
  duration: number;
}

export interface CatState {
  /** Left edge, in CSS pixels from the left of the window. */
  x: number;
  /** Feet, in CSS pixels above the bottom of the window. */
  y: number;
  /** The `Ledge` it stands on, or is jumping to. */
  on: string;
  /** 1 walks right, -1 walks left. */
  dir: 1 | -1;
  pose: CatPose;
  /** Seconds left in this pose (walking or sitting). */
  left: number;
  /** Seconds walked so far (picks the walking frame). */
  walked: number;
  /** Set while `pose` is `jump`. */
  jump?: Jump;
}

/** CSS pixels per second. */
export const CAT_SPEED = 28;
/** Seconds per walking frame. */
export const CAT_STEP = 0.2;
/** How far above the higher surface a leap goes, in CSS pixels. */
export const CAT_LEAP = 24;

/** Where the Cat starts: somewhere on the floor, walking. `random` is in [0, 1). */
export function initialCat(floor: number, width: number, random: () => number): CatState {
  return {
    x: Math.max(0, (floor - width) * random()),
    y: 0,
    on: 'floor',
    dir: random() < 0.5 ? -1 : 1,
    pose: 'walk',
    left: 4 + random() * 8,
    walked: 0,
  };
}

const clamp = (x: number, min: number, max: number) => Math.min(Math.max(x, min), max);

/** Where on `ledge` the Cat (`width` wide) can stand: its left edge from `min` to `max`. */
const room = (ledge: Ledge, width: number) => ({
  min: ledge.left,
  max: Math.max(ledge.left, ledge.right - width),
});

/** A leap from where the Cat is now to the nearest spot on `ledge`. */
function leap(cat: CatState, ledge: Ledge, width: number): CatState {
  const { min, max } = room(ledge, width);
  const toX = clamp(cat.x, min, max);
  const distance = Math.abs(ledge.y - cat.y) + Math.abs(toX - cat.x);
  const dir = toX === cat.x ? cat.dir : toX > cat.x ? 1 : -1;
  return {
    ...cat,
    on: ledge.id,
    dir,
    pose: 'jump',
    jump: {
      fromX: cat.x,
      fromY: cat.y,
      toX,
      toY: ledge.y,
      t: 0,
      duration: 0.3 + Math.sqrt(distance) * 0.012,
    },
  };
}

/**
 * Height of a leap at `p` (0 at take-off, 1 on landing): a parabola from `from` to `to` whose top is
 * `CAT_LEAP` above the higher of the two.
 */
export function leapHeight(from: number, to: number, p: number): number {
  const d = to - from;
  const m = Math.max(from, to) + CAT_LEAP - from;
  const c = 2 * m - d + 2 * Math.sqrt(m * (m - d));
  return from + d * p + c * p * (1 - p);
}

/**
 * The Cat `dt` seconds later, when it should be on `ledge` (the Cat is `width` wide). It walks along the
 * ledge, turns around at its ends, and every so often sits down for a while — then walks off, maybe the
 * other way. When the ledge changes (a dialog opens or closes) it jumps onto the new one.
 */
export function stepCat(
  cat: CatState,
  dt: number,
  ledge: Ledge,
  width: number,
  random: () => number,
): CatState {
  if (cat.on !== ledge.id) return stepCat(leap(cat, ledge, width), dt, ledge, width, random);
  const { min, max } = room(ledge, width);

  if (cat.pose === 'jump' && cat.jump) {
    // The ledge may move while the Cat is in the air (a dialog sliding in); aim for where it is now.
    const jump = {
      ...cat.jump,
      toX: clamp(cat.jump.toX, min, max),
      toY: ledge.y,
      t: cat.jump.t + dt,
    };
    if (jump.t >= jump.duration) {
      const { jump: _, ...landed } = cat;
      return { ...landed, x: jump.toX, y: jump.toY, pose: 'walk', left: 3 + random() * 6 };
    }
    const p = jump.t / jump.duration;
    return {
      ...cat,
      jump,
      x: jump.fromX + (jump.toX - jump.fromX) * p,
      y: leapHeight(jump.fromY, jump.toY, p),
    };
  }

  let next: CatState = { ...cat, y: ledge.y, left: cat.left - dt };
  if (next.pose === 'walk') {
    let x = cat.x + cat.dir * CAT_SPEED * dt;
    let dir = cat.dir;
    if (x >= max) [x, dir] = [max, -1];
    else if (x <= min) [x, dir] = [min, 1];
    next = { ...next, x, dir, walked: cat.walked + dt };
  } else {
    next.x = clamp(next.x, min, max); // the window or dialog may have shrunk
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
  if (cat.pose === 'jump') return CAT_SPRITES.jump;
  return CAT_SPRITES.walk[Math.floor(cat.walked / CAT_STEP) % CAT_SPRITES.walk.length];
}
