/**
 * Turns a stream of wheel events (mouse wheel or trackpad, including momentum) into discrete
 * "previous/next" steps: one step per **burst**.
 *
 * A new burst starts when
 *  - the wheel was quiet for `burstGapMs` (two quick flicks of a mouse wheel),
 *  - the direction reverses (momentum never does), or
 *  - a decaying stream speeds up again — a new swipe while the previous swipe's (invisible) momentum tail
 *    is still running. The deltas since the low point count toward the new burst, so even a light swipe
 *    right after a big one steps.
 * Within a burst, deltas accumulate until they pass `threshold` (trackpads send many tiny deltas); after
 * that step the rest of the burst — more notches, a momentum tail — is ignored.
 */

export interface WheelSample {
  deltaX: number;
  deltaY: number;
  /** 0 = pixels, 1 = lines, 2 = pages (WheelEvent.deltaMode). */
  deltaMode: number;
  /** ms, e.g. `performance.now()` or `event.timeStamp`. */
  time: number;
}

export interface WheelOptions {
  threshold?: number;
  burstGapMs?: number;
}

export function createWheelStepper({ threshold = 15, burstGapMs = 80 }: WheelOptions = {}) {
  let last = -Infinity;
  let sum = 0;
  let spent = false;
  let direction = 0;
  /** Largest delta of the current burst, the lowest since then, and the deltas since that low point. */
  let peak = 0;
  let trough = 0;
  let sinceTrough = 0;

  return (e: WheelSample): -1 | 0 | 1 => {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const delta = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * unit;
    const size = Math.abs(delta);
    const sign = Math.sign(delta);
    const gap = e.time - last;
    last = e.time;

    let carry = 0;
    let fresh = gap >= burstGapMs;
    if (!fresh && sign !== 0 && direction !== 0 && sign !== direction && size >= 2) fresh = true;
    if (!fresh && trough <= peak * 0.5 && size >= Math.max(3, trough * 2)) {
      fresh = true;
      carry = sinceTrough; // the new swipe began at the low point
    }

    if (fresh) {
      spent = false;
      sum = carry;
      peak = trough = size;
      sinceTrough = 0;
      if (sign !== 0) direction = sign;
    } else if (size >= peak) {
      peak = trough = size;
      sinceTrough = 0;
    } else if (size < trough) {
      trough = size;
      sinceTrough = 0;
    } else {
      sinceTrough += delta;
    }

    if (spent) return 0;
    sum += delta;
    if (Math.abs(sum) < threshold) return 0;
    spent = true;
    sum = 0;
    return delta > 0 ? 1 : -1;
  };
}
