import { describe, expect, it } from 'vitest';
import {
  CAT_COLORS,
  CAT_HEIGHT,
  CAT_SPEED,
  CAT_SPRITES,
  CAT_WIDTH,
  catSprite,
  floorLedge,
  type Ledge,
  leapHeight,
  type CatState,
  initialCat,
  spriteRuns,
  stepCat,
} from './cat.ts';

const walking = (x: number, dir: 1 | -1 = 1): CatState => ({
  x,
  y: 0,
  on: 'floor',
  dir,
  pose: 'walk',
  left: 10,
  walked: 0,
});
const half = () => 0.5;

describe('sprites', () => {
  it('are all the same size and use only known colors', () => {
    for (const sprite of [...CAT_SPRITES.walk, CAT_SPRITES.jump, CAT_SPRITES.sit]) {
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
    expect(stepCat(walking(100), 1, floorLedge(1000), 36, half).x).toBe(100 + CAT_SPEED);
    expect(stepCat(walking(100, -1), 1, floorLedge(1000), 36, half).x).toBe(100 - CAT_SPEED);
  });

  it('turns around at the edges of the floor', () => {
    const right = stepCat(walking(960), 1, floorLedge(1000), 36, half);
    expect(right).toMatchObject({ x: 964, dir: -1 });
    const left = stepCat(walking(5, -1), 1, floorLedge(1000), 36, half);
    expect(left).toMatchObject({ x: 0, dir: 1 });
  });

  it('sits down for a while, then walks on', () => {
    const sat = stepCat({ ...walking(100), left: 0.5 }, 1, floorLedge(1000), 36, half);
    expect(sat.pose).toBe('sit');
    expect(sat.left).toBeGreaterThan(0);
    const still = stepCat(sat, 1, floorLedge(1000), 36, half);
    expect(still.x).toBe(sat.x);
    const walked = stepCat({ ...sat, left: 0.1 }, 1, floorLedge(1000), 36, half);
    expect(walked.pose).toBe('walk');
  });

  it('stays on a floor that shrinks while it sits', () => {
    const sat: CatState = { ...walking(900), pose: 'sit', left: 3 };
    expect(stepCat(sat, 0.1, floorLedge(500), 36, half).x).toBe(464);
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
    expect(catSprite({ ...walking(0), pose: 'jump' })).toBe(CAT_SPRITES.jump);
  });
});

describe('jumping onto a dialog', () => {
  const dialog: Ledge = { id: 'dialog', left: 300, right: 700, y: 600 };
  /** Steps the Cat 1/60 s at a time for `seconds`, keeping every state. */
  const run = (cat: CatState, ledge: Ledge, seconds: number) => {
    const states = [cat];
    for (let t = 0; t < seconds; t += 1 / 60)
      states.push(stepCat(states.at(-1)!, 1 / 60, ledge, 36, half));
    return states;
  };

  it('leaps up in an arc and lands on top of the dialog', () => {
    const states = run(walking(500), dialog, 2);
    expect(states[1]).toMatchObject({ pose: 'jump', on: 'dialog' });
    const top = Math.max(...states.map((s) => s.y));
    expect(top).toBeCloseTo(600 + 24, 0); // a little above, then down onto it
    expect(states.at(-1)).toMatchObject({ y: 600, on: 'dialog', pose: 'walk' });
    expect(states.at(-1)!.jump).toBeUndefined();
  });

  it('lands on the dialog even when it starts beside it, facing where it goes', () => {
    const states = run(walking(50), dialog, 0.1);
    expect(states[1].dir).toBe(1);
    const landed = run(walking(50), dialog, 2).at(-1)!;
    expect(landed.x).toBeGreaterThanOrEqual(300);
    expect(landed.y).toBe(600);
  });

  it('walks along the dialog and turns at its ends', () => {
    const on: CatState = { ...walking(660), y: 600, on: 'dialog' };
    expect(stepCat(on, 1, dialog, 36, half)).toMatchObject({ x: 664, dir: -1, y: 600 });
    const left: CatState = { ...walking(305, -1), y: 600, on: 'dialog' };
    expect(stepCat(left, 1, dialog, 36, half)).toMatchObject({ x: 300, dir: 1 });
  });

  it('moves with the dialog while standing on it', () => {
    const on: CatState = { ...walking(400), y: 600, on: 'dialog' };
    expect(stepCat(on, 0.01, { ...dialog, y: 594 }, 36, half).y).toBe(594);
  });

  it('jumps back down to the floor when the dialog closes', () => {
    const on: CatState = { ...walking(400), y: 600, on: 'dialog', pose: 'sit' };
    const states = run(on, floorLedge(1000), 2);
    expect(states[1]).toMatchObject({ pose: 'jump', on: 'floor' });
    expect(Math.max(...states.map((s) => s.y))).toBeCloseTo(624, 0);
    expect(states.at(-1)).toMatchObject({ y: 0, on: 'floor', pose: 'walk' });
  });

  it('turns around mid-air when the dialog closes before it lands', () => {
    const midair = run(walking(400), dialog, 0.2).at(-1)!;
    expect(midair.pose).toBe('jump');
    const back = run(midair, floorLedge(1000), 2).at(-1)!;
    expect(back).toMatchObject({ y: 0, on: 'floor', pose: 'walk' });
  });
});

describe('leapHeight', () => {
  it('starts and ends on the two surfaces', () => {
    expect(leapHeight(0, 600, 0)).toBe(0);
    expect(leapHeight(0, 600, 1)).toBeCloseTo(600);
    expect(leapHeight(600, 0, 1)).toBeCloseTo(0);
  });

  it('hops a little on the same level', () => {
    expect(leapHeight(100, 100, 0.5)).toBeCloseTo(124);
  });
});
