// Colour cycling: the colours of a ramp turning round, one frame after another, as in old games' waterfalls, lava
// and blinking lights. Each frame moves every colour of the ramp a few places along it, wrapping round at the ends.
import { packRGB, type RGB } from './color';

export type CycleDirection = 'forward' | 'backward' | 'pingpong';

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * How many places along the ramp (of n colours) frame k has turned, counting the frame it starts from as 0.
 * Forward goes towards the light end, backward towards the dark end, and ping-pong forward and then back again.
 */
export function cycleOffset(k: number, n: number, steps: number, dir: CycleDirection): number {
  if (n < 2) return 0;
  const m = k * steps;
  if (dir === 'pingpong') {
    const period = 2 * (n - 1);
    const r = ((m % period) + period) % period;
    return r <= n - 1 ? r : period - r;
  }
  const off = dir === 'backward' ? -m : m;
  return ((off % n) + n) % n;
}

/** How many frames go by before the colours are back where they started: the frames of one seamless loop. */
export function cycleLength(n: number, steps: number, dir: CycleDirection): number {
  if (n < 2) return 1;
  const period = dir === 'pingpong' ? 2 * (n - 1) : n;
  const s = ((steps % period) + period) % period;
  return s ? period / gcd(period, s) : 1;
}

/**
 * Turns the colours of RGBA pixels that are in the ramp `offset` places along it (ramp[i] → ramp[(i + offset) mod n]),
 * in place. `inside` limits it to some pixels (by pixel number). Returns how many pixels changed.
 */
export function cyclePixels(data: Uint8ClampedArray, ramp: RGB[], offset: number, inside?: (i: number) => boolean): number {
  const n = ramp.length;
  if (n < 2 || !(((offset % n) + n) % n)) return 0;
  const at = new Map<number, number>();
  ramp.forEach((c, i) => {
    const k = packRGB(c);
    if (!at.has(k)) at.set(k, i);
  });
  let changed = 0;
  for (let p = 0, o = 0; o < data.length; p++, o += 4) {
    if (!data[o + 3] || (inside && !inside(p))) continue;
    const i = at.get((data[o] << 16) | (data[o + 1] << 8) | data[o + 2]);
    if (i === undefined) continue;
    const c = ramp[(((i + offset) % n) + n) % n];
    if (c.r === data[o] && c.g === data[o + 1] && c.b === data[o + 2]) continue;
    data[o] = c.r;
    data[o + 1] = c.g;
    data[o + 2] = c.b;
    changed++;
  }
  return changed;
}

/** How many of the pixels (all, or those `inside` accepts) have a colour of each ramp, by ramp number. */
export function rampPixelCounts(data: Uint8ClampedArray, ramps: RGB[][], inside?: (i: number) => boolean): number[] {
  const of = new Map<number, number>();
  ramps.forEach((r, k) =>
    r.forEach((c) => {
      const key = packRGB(c);
      if (!of.has(key)) of.set(key, k);
    }),
  );
  const counts = ramps.map(() => 0);
  for (let p = 0, o = 0; o < data.length; p++, o += 4) {
    if (!data[o + 3] || (inside && !inside(p))) continue;
    const k = of.get((data[o] << 16) | (data[o + 1] << 8) | data[o + 2]);
    if (k !== undefined) counts[k]++;
  }
  return counts;
}
