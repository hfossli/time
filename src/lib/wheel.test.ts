import { describe, expect, it } from 'vitest';
import { createWheelStepper, type WheelSample } from './wheel.ts';

const wheel = (deltaY: number, time: number, deltaX = 0, deltaMode = 0): WheelSample => ({
  deltaX,
  deltaY,
  deltaMode,
  time,
});

/** Feeds samples and returns the steps that came out. */
const run = (samples: WheelSample[]) => {
  const step = createWheelStepper();
  return samples.map(step).filter((s) => s !== 0);
};

/** A trackpad swipe: speeds up, then a long decaying momentum tail, one event per frame. */
function swipe(start: number, sign = 1): WheelSample[] {
  const out: WheelSample[] = [];
  let t = start;
  for (const d of [2, 6, 14, 30, 45]) out.push(wheel(sign * d, (t += 16)));
  for (let d = 45; d > 0.5; d *= 0.92) out.push(wheel(sign * d, (t += 16)));
  return out;
}

describe('createWheelStepper', () => {
  it('one quick flick of 10 notches is one step', () => {
    expect(run(Array.from({ length: 10 }, (_, i) => wheel(100, i * 25)))).toEqual([1]);
  });

  it('two rapid flicks are two steps', () => {
    const first = [0, 20, 40].map((t) => wheel(100, t));
    const second = [150, 170, 190].map((t) => wheel(100, t));
    expect(run([...first, ...second])).toEqual([1, 1]);
  });

  it('a trackpad swipe with a long momentum tail is one step', () => {
    expect(run(swipe(0))).toEqual([1]);
  });

  it('a second swipe during the first one’s momentum is a second step', () => {
    const first = swipe(0);
    const cut = first.slice(0, 30); // the momentum is still going…
    const second = swipe(cut[cut.length - 1].time).slice(1); // …when the fingers swipe again
    expect(run([...cut, ...second])).toEqual([1, 1]);
  });

  it('a mouse wheel speeding up within one flick is still one step', () => {
    expect(run([20, 40, 80, 120, 160].map((d, i) => wheel(d, i * 20)))).toEqual([1]);
  });

  it('a light single scroll right after a burst still steps', () => {
    const big = swipe(0);
    const tail = big[big.length - 1].time;
    // The big swipe's momentum is still trickling (invisible) when a light swipe comes.
    const trickle = Array.from({ length: 20 }, (_, i) => wheel(0.6, tail + 16 * (i + 1)));
    const t = trickle[trickle.length - 1].time;
    const light = [1, 2, 4, 5, 3, 2, 1].map((d, i) => wheel(d, t + 16 * (i + 1)));
    expect(run([...big, ...trickle, ...light])).toEqual([1, 1]);
  });

  it('scrolling back right after a burst steps back', () => {
    const big = swipe(0).slice(0, 20); // momentum still strong
    const t = big[big.length - 1].time;
    const back = [-3, -8, -12].map((d, i) => wheel(d, t + 16 * (i + 1)));
    expect(run([...big, ...back])).toEqual([1, -1]);
  });

  it('accumulates small deltas, uses the dominant axis and line units', () => {
    expect(run([wheel(5, 0), wheel(5, 20), wheel(6, 40)])).toEqual([1]);
    expect(run([wheel(2, 0, -60)])).toEqual([-1]);
    expect(run([wheel(3, 0, 0, 1)])).toEqual([1]);
  });

  it('forgets small deltas from an earlier burst, and goes both ways', () => {
    expect(run([wheel(10, 0), wheel(10, 1000)])).toEqual([]);
    expect(run([wheel(100, 0), wheel(-100, 500)])).toEqual([1, -1]);
  });
});
