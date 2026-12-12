import { describe, expect, it } from 'vitest';
import {
  CAT_COLORS,
  CAT_HEIGHT,
  CAT_SPEED,
  CAT_SPRITES,
  CAT_WIDTH,
  catSprite,
  type CatState,
  initialCat,
  spriteRuns,
  stepCat,
} from './cat.ts';

const walking = (x: number, dir: 1 | -1 = 1): CatState => ({
  x,
  dir,
  pose: 'walk',
  left: 10,
  walked: 0,
});
const half = () => 0.5;

describe('sprites', () => {
  it('are all the same size and use only known colors', () => {
    for (const sprite of [...CAT_SPRITES.walk, CAT_SPRITES.sit]) {
      expect(sprite).toHaveLength(CAT_HEIGHT);
      for (const row of sprite) {
        expect(row).toHaveLength(CAT_WIDTH);
        for (const ch of row) expect(ch === '.' || ch in CAT_COLORS).toBe(true);
      }
    }
  });

  it('draws runs of one color as one rectangle and skips transparent pixels', () => {
    expect(spriteRuns(['.oof', 'ff..'], { o: 'black', f: 'orange' })).toEqual([
      { x: 1, y: 0, w: 2, color: 'black' },
      { x: 3, y: 0, w: 1, color: 'orange' },
      { x: 0, y: 1, w: 2, color: 'orange' },
    ]);
  });
});

describe('stepCat', () => {
  it('walks at its speed in the direction it faces', () => {
    expect(stepCat(walking(100), 1, 1000, 36, half).x).toBe(100 + CAT_SPEED);
    expect(stepCat(walking(100, -1), 1, 1000, 36, half).x).toBe(100 - CAT_SPEED);
  });

  it('turns around at the edges of the floor', () => {
    const right = stepCat(walking(960), 1, 1000, 36, half);
    expect(right).toMatchObject({ x: 964, dir: -1 });
    const left = stepCat(walking(5, -1), 1, 1000, 36, half);
    expect(left).toMatchObject({ x: 0, dir: 1 });
  });

  it('sits down for a while, then walks on', () => {
    const sat = stepCat({ ...walking(100), left: 0.5 }, 1, 1000, 36, half);
    expect(sat.pose).toBe('sit');
    expect(sat.left).toBeGreaterThan(0);
    const still = stepCat(sat, 1, 1000, 36, half);
    expect(still.x).toBe(sat.x);
    const walked = stepCat({ ...sat, left: 0.1 }, 1, 1000, 36, half);
    expect(walked.pose).toBe('walk');
  });

  it('stays on a floor that shrinks while it sits', () => {
    const sat: CatState = { ...walking(900), pose: 'sit', left: 3 };
    expect(stepCat(sat, 0.1, 500, 36, half).x).toBe(464);
  });

  it('starts on the floor', () => {
    const cat = initialCat(500, 36, () => 0.99);
    expect(cat.x).toBeGreaterThanOrEqual(0);
    expect(cat.x).toBeLessThanOrEqual(464);
  });
});

describe('catSprite', () => {
  it('alternates walking frames and sits still', () => {
    const [a, b] = CAT_SPRITES.walk;
    expect(catSprite({ ...walking(0), walked: 0.05 })).toBe(a);
    expect(catSprite({ ...walking(0), walked: 0.25 })).toBe(b);
    expect(catSprite({ ...walking(0), walked: 0.45 })).toBe(a);
    expect(catSprite({ ...walking(0), pose: 'sit' })).toBe(CAT_SPRITES.sit);
  });
});
