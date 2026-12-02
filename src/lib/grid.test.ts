import { describe, expect, it } from 'vitest';
import { createSpan, snapMinutes } from './grid.ts';

const at = (h: number, m = 0) => h * 60 + m;

describe('hour grid', () => {
  it('snaps to the nearest 15-minute line', () => {
    expect(snapMinutes(at(8, 59))).toBe(at(9));
    expect(snapMinutes(at(9, 1))).toBe(at(9));
    expect(snapMinutes(at(9, 7))).toBe(at(9));
    expect(snapMinutes(at(9, 8))).toBe(at(9, 15));
  });

  it('starts a drag at the line nearest where it was pressed — above or below it', () => {
    expect(createSpan(at(8, 59), at(10, 2))).toEqual([at(9), at(10)]);
    expect(createSpan(at(9, 1), at(9, 58))).toEqual([at(9), at(10)]);
    // Upwards too.
    expect(createSpan(at(10, 1), at(8, 58))).toEqual([at(9), at(10)]);
    expect(createSpan(at(8, 59), at(9, 16))).toEqual([at(9), at(9, 15)]);
  });

  it('makes an hour from the nearest line on a click — the same line a drag would start at', () => {
    expect(createSpan(at(8, 59), at(8, 59))).toEqual([at(9), at(10)]);
    expect(createSpan(at(9, 5), at(9, 2))).toEqual([at(9), at(10)]);
    expect(createSpan(at(8, 50), at(8, 50))).toEqual([at(8, 45), at(9, 45)]);
    expect(createSpan(at(23, 50), at(23, 50))).toEqual([at(23, 45), at(24)]);
    expect(createSpan(at(24), at(24))).toEqual([at(23, 45), at(24)]);
  });
});
