import { describe, expect, it } from 'vitest';
import { layoutGroups } from './layout.ts';

const at = (h: number) => h * 60;
const block = (id: string, from: number, to: number) => ({ id, start: at(from), end: at(to) });

describe('layoutGroups', () => {
  it('puts a meeting beside the entry it overlaps, entries on the left', () => {
    const boxes = layoutGroups([[block('e', 9, 10)], [], [block('m', 9.5, 11)]]);
    expect(boxes.get('e')).toEqual({ left: 0, width: 0.5 });
    expect(boxes.get('m')).toEqual({ left: 0.5, width: 0.5 });
  });

  it('keeps the whole width where nothing else is going on', () => {
    const boxes = layoutGroups([[block('e', 9, 10), block('f', 13, 14)], [], [block('m', 13, 14)]]);
    expect(boxes.get('e')).toEqual({ left: 0, width: 1 });
    expect(boxes.get('f')).toEqual({ left: 0, width: 0.5 });
    expect(boxes.get('m')).toEqual({ left: 0.5, width: 0.5 });
  });

  it('shares a group’s side between its own overlapping blocks', () => {
    const boxes = layoutGroups([[block('a', 9, 11), block('b', 10, 12)], [], [block('m', 9, 10)]]);
    expect(boxes.get('a')).toEqual({ left: 0, width: 1 / 3 });
    expect(boxes.get('b')).toEqual({ left: 1 / 3, width: 1 / 3 });
    expect(boxes.get('m')).toEqual({ left: 2 / 3, width: 1 / 3 });
  });

  it('gives a block the group’s whole side when its own stretch needs fewer lanes', () => {
    const boxes = layoutGroups([
      [block('a', 9, 10), block('b', 9, 10), block('c', 11, 12)],
      [block('n', 9, 12)],
      [],
    ]);
    // Entries have two lanes in this stretch; c is alone in its part and spans both.
    expect(boxes.get('c')).toEqual({ left: 0, width: 2 / 3 });
    expect(boxes.get('n')).toEqual({ left: 2 / 3, width: 1 / 3 });
  });
});
