// Smooth Jaggies (Pixel › Smooth Jaggies…): anti-aliasing by hand's rules, done for you. Where an edge between two
// colours steps, the pixel in the elbow of each step takes a colour between the two, and longer steps get a lighter
// in-between pixel or two along them as well, so the edge reads as a curve. Clean 45° diagonals and one-pixel bumps
// are left alone, as an artist would. The colours between come from the art and its ramps unless new ones are allowed.
import { packRGB, unpackRGB, type RGB } from './color';
import type { Img } from './pixelscale';
import { fromOklab, toOklab, type RampLookup } from './ramp';

export interface JaggiesOptions {
  ramps: RampLookup;
  /** Only where the foreground and background colours meet. */
  onlyFgBg: boolean;
  fg: RGB;
  bg: RGB;
  /** The silhouette's outer edge too, smoothed against the background colour (it is skipped otherwise). */
  outer: boolean;
  /** Mix the colours between exactly; without it only colours of the art and its ramps are used, or none. */
  allowNew: boolean;
}

export interface JaggiesResult {
  img: Img;
  /** Pixels that changed. */
  changed: number;
  /** Steps left as they were because no colour lies between their two colours. */
  skipped: number;
}

/** Pixels at least this opaque count as art. */
const OPAQUE = 128;
/** The longest run of an edge that is measured. */
const MAX_RUN = 16;
/** How far towards the other colour: the pixel in the elbow of a long step, and the lighter ones along steps. */
const MID = 0.5;
const LIGHT = 0.25;

/**
 * Smooths the steps of edges between colours. Each changed pixel keeps its alpha; transparent pixels are never
 * painted. The same picture and options always give the same result.
 */
export function smoothJaggies(img: Img, o: JaggiesOptions): JaggiesResult {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const out = new Uint8ClampedArray(data);
  // colours, -1 for see-through (or the background colour when the outer edge is smoothed too)
  const bgKey = packRGB(o.bg);
  const col = new Int32Array(n);
  for (let i = 0; i < n; i++) col[i] = data[i * 4 + 3] >= OPAQUE ? (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2] : -1;
  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -2;
    const c = col[y * w + x];
    return c < 0 && o.outer ? bgKey : c;
  };
  const fgKey = packRGB(o.fg);
  const mixes = new Mixer(o.ramps, col, o.allowNew);

  // what each pixel becomes: elbows first, then the lighter pixels along long steps where no elbow is
  const want = new Map<number, { a: number; t: number }>();
  const along: [number, { a: number; t: number }][] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const b = col[i];
      if (b < 0) continue;
      for (const [sx, sy] of CORNERS) {
        // the other colour on a horizontal and a vertical side, the pixel itself carrying on along the other two
        const a = at(x + sx, y);
        if (a < 0 || a === b || at(x, y + sy) !== a || at(x + sx, y + sy) === b) continue;
        if (at(x - sx, y) !== b || at(x, y - sy) !== b) continue;
        // the outer edge (against nothing) only when asked; between colours the smoothing goes on the lighter side
        const outerEdge = col[(y + sy) * w + x] < 0 || col[y * w + x + sx] < 0;
        if (outerEdge && !o.outer) continue;
        if (!outerEdge && mixes.lighter(a, b)) continue;
        if (o.onlyFgBg && !((a === fgKey && b === bgKey) || (a === bgKey && b === fgKey))) continue;
        // a one-pixel notch of the other colour is a detail, not a step
        if (notch(at, x + sx, y, a, b) || notch(at, x, y + sy, a, b)) continue;
        // how far the edge runs straight on each side of the step, upright and across: pixels of the other colour
        // with this colour beside them (bx, by away)
        const run = (x0: number, y0: number, dx: number, dy: number, bx: number, by: number) => {
          let k = 0;
          while (k < MAX_RUN && at(x0 + dx * k, y0 + dy * k) === a && at(x0 + dx * k + bx, y0 + dy * k + by) === b) k++;
          return k;
        };
        const upright = Math.max(run(x + sx, y, 0, -sy, -sx, 0), run(x, y + sy, 0, sy, -sx, 0));
        const across = Math.max(run(x, y + sy, -sx, 0, 0, -sy), run(x + sx, y, sx, 0, 0, -sy));
        const m = Math.max(upright, across);
        // a clean 45° diagonal stays as it is
        if (m < 2) continue;
        want.set(i, { a, t: m >= 3 ? MID : LIGHT });
        if (m < 3) continue;
        // along the longer run, beside it: one lighter pixel, two on long runs
        const [dx, dy] = upright >= across ? [0, -sy] : [-sx, 0];
        for (let k = 1; k <= (m >= 8 ? 2 : 1); k++) {
          const ex = x + dx * k;
          const ey = y + dy * k;
          if (at(ex, ey) !== b || at(ex + (dx ? 0 : sx), ey + (dy ? 0 : sy)) !== a) break;
          along.push([ey * w + ex, { a, t: LIGHT }]);
        }
      }
    }
  for (const [i, v] of along) if (!want.has(i)) want.set(i, v);

  let changed = 0;
  let skipped = 0;
  for (const [i, { a, t }] of [...want].sort((p, q) => p[0] - q[0])) {
    const c = mixes.between(a, col[i], t);
    if (c === null) {
      skipped++;
      continue;
    }
    out[i * 4] = (c >> 16) & 255;
    out[i * 4 + 1] = (c >> 8) & 255;
    out[i * 4 + 2] = c & 255;
    changed++;
  }
  return { img: { width: w, height: h, data: out }, changed, skipped };
}

/** The four corners: the horizontal and vertical direction of the sides where the other colour is. */
const CORNERS: readonly [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** Whether the pixel at (x, y), of colour a, sticks out alone into colour b (b on three of its sides). */
function notch(at: (x: number, y: number) => number, x: number, y: number, a: number, b: number): boolean {
  if (at(x, y) !== a) return false;
  let k = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (at(x + dx, y + dy) === b) k++;
  return k >= 3;
}

/** Colours between two others: a ramp's own colours between them, or a mix snapped to a colour already there. */
class Mixer {
  private labs = new Map<number, [number, number, number]>();
  private memo = new Map<string, number | null>();
  private candidates: number[];

  constructor(private ramps: RampLookup, col: Int32Array, private allowNew: boolean) {
    const set = new Set<number>();
    for (const c of col) if (c >= 0) set.add(c);
    for (const r of ramps.ramps) for (const c of r) set.add(packRGB(c));
    this.candidates = [...set].sort((p, q) => p - q);
  }

  lab(c: number): [number, number, number] {
    let v = this.labs.get(c);
    if (!v) this.labs.set(c, (v = toOklab(unpackRGB(c))));
    return v;
  }

  /** Whether a is the lighter of the two (by the packed colour when they are as light). */
  lighter(a: number, b: number): boolean {
    const la = this.lab(a)[0];
    const lb = this.lab(b)[0];
    return la > lb || (la === lb && a > b);
  }

  /** The colour `t` of the way from b to a, or null when there is none between them. */
  between(a: number, b: number, t: number): number | null {
    const key = `${a},${b},${t}`;
    if (this.memo.has(key)) return this.memo.get(key)!;
    const v = this.find(a, b, t);
    this.memo.set(key, v);
    return v;
  }

  private find(a: number, b: number, t: number): number | null {
    const ha = this.ramps.findPacked(a);
    const hb = this.ramps.findPacked(b);
    if (ha && hb && ha.ramp === hb.ramp) {
      // on one ramp: the colours between are the ramp's own, and next-door colours have none between them
      const d = ha.index - hb.index;
      if (Math.abs(d) < 2) return null;
      const steps = Math.min(Math.abs(d) - 1, Math.max(1, Math.round(Math.abs(d) * t)));
      return packRGB(this.ramps.ramps[hb.ramp][hb.index + Math.sign(d) * steps]);
    }
    const la = this.lab(a);
    const lb = this.lab(b);
    const mix = blend(la, lb, t);
    if (this.allowNew) {
      const c = packRGB(fromOklab(mix));
      return c === a || c === b ? null : c;
    }
    // the nearest colour of the art or its ramps, if it lies between the two (nearer the mix than either of them);
    // the lighter colour's own ramp is preferred, keeping the edge in the shape's family of colours
    let best = -1;
    let bd = Infinity;
    for (const c of this.candidates) {
      if (c === a || c === b) continue;
      const own = hb && this.ramps.findPacked(c)?.ramp === hb.ramp;
      const d = dist(this.lab(c), mix) * (own ? 0.75 : 1);
      if (d < bd) [best, bd] = [c, d];
    }
    if (best < 0) return null;
    const cl = this.lab(best);
    const d = dist(cl, mix);
    return d < dist(cl, la) && d < dist(cl, lb) && d <= 0.5 * dist(la, lb) ? best : null;
  }
}

const dist = (p: [number, number, number], q: [number, number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/**
 * The colour `t` of the way from b to a in OKLab, as strong (chroma) as the two are on average there: a straight mix
 * of two far-apart hues greys out, which an in-between pixel on an edge shouldn't.
 */
function blend(la: [number, number, number], lb: [number, number, number], t: number): [number, number, number] {
  const L = lb[0] + (la[0] - lb[0]) * t;
  const A = lb[1] + (la[1] - lb[1]) * t;
  const B = lb[2] + (la[2] - lb[2]) * t;
  const c = Math.hypot(A, B);
  const want = Math.hypot(lb[1], lb[2]) * (1 - t) + Math.hypot(la[1], la[2]) * t;
  const k = c > 1e-6 ? want / c : 0;
  return [L, A * k, B * k];
}
