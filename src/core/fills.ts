// Pixel-art fills: gradients made of a ramp's colours, dithered between neighbouring colours, and a custom brush
// repeated across the canvas (the Paint Bucket's brush pattern).
import { packRGB, type RGB } from './color';
import { BAYER8, colorDistance, Matcher } from './palette';
import { blendRamp, toOklab, type RampLookup } from './ramp';

export type RampGradient = 'ramp' | 'ramp-bg';

/** The ramp a colour is in, or failing that the ramp of the nearest colour that is in one; null with no ramps. */
function nearestRamp(c: RGB, ramps: RampLookup): { ramp: number; index: number } | null {
  const hit = ramps.find(c);
  if (hit) return hit;
  let best: { ramp: number; index: number } | null = null;
  let bd = Infinity;
  for (let ramp = 0; ramp < ramps.ramps.length; ramp++)
    for (let index = 0; index < ramps.ramps[ramp].length; index++) {
      const p = ramps.ramps[ramp][index];
      const d = colorDistance(c.r, c.g, c.b, p.r, p.g, p.b);
      if (d < bd && ramps.find(p)?.ramp === ramp) {
        bd = d;
        best = { ramp, index };
      }
    }
  return best;
}

/** A smooth blend from a to b, each step snapped to the nearest swatch (repeats dropped) so it stays on the palette. */
export function snappedBlend(a: RGB, b: RGB, swatches: RGB[]): RGB[] {
  const la = toOklab(a);
  const lb = toOklab(b);
  // about one colour per visible step, 2–9 of them
  const steps = Math.max(2, Math.min(9, Math.round(Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]) / 0.08) + 1));
  const blend = blendRamp(a, b, steps);
  if (!swatches.length) return blend;
  const m = new Matcher(swatches);
  const out: RGB[] = [];
  for (const c of blend) {
    const s = swatches[m.nearest(c.r, c.g, c.b)];
    if (!out.length || packRGB(out[out.length - 1]) !== packRGB(s)) out.push(s);
  }
  return out;
}

/**
 * The colours of a ramp gradient, in order. 'ramp': the whole ramp of the foreground colour, darkest first (a colour
 * in no ramp uses the ramp of the nearest colour in one). 'ramp-bg': from the foreground to the background colour
 * along the ramp they share; when they share none, a blend between them snapped to the swatches.
 */
export function gradientColors(mode: RampGradient, fg: RGB, bg: RGB, ramps: RampLookup, swatches: RGB[]): RGB[] {
  if (mode === 'ramp') {
    const hit = nearestRamp(fg, ramps);
    return hit ? ramps.ramps[hit.ramp].map((c) => ({ ...c })) : snappedBlend(fg, bg, swatches);
  }
  const a = ramps.find(fg);
  const b = ramps.find(bg);
  if (a && b && a.ramp === b.ramp) {
    const r = ramps.ramps[a.ramp];
    const out: RGB[] = [];
    const dir = b.index >= a.index ? 1 : -1;
    for (let i = a.index; ; i += dir) {
      out.push({ ...r[i] });
      if (i === b.index) break;
    }
    return out;
  }
  return snappedBlend(fg, bg, swatches);
}

const BAYER2 = [0, 2, 3, 1];
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The threshold (between 0 and 1) of an n×n ordered dither (n = 2, 4 or 8) at pixel (x, y), lined up with the canvas. */
export function bayerAt(n: number, x: number, y: number): number {
  if (n <= 2) return (BAYER2[((y & 1) << 1) | (x & 1)] + 0.5) / 4;
  if (n <= 4) return (BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
  return (BAYER8[((y & 7) << 3) | (x & 7)] + 0.5) / 64;
}

/**
 * Which of n gradient colours pixel (x, y) takes at t (0–1 along the gradient): between neighbouring colours k and
 * k + 1, an n×n ordered dither decides, over `width` (0–1) of the way between them; 0 gives hard bands.
 */
export function rampIndex(t: number, n: number, width: number, dither: number, x: number, y: number): number {
  if (n <= 1) return 0;
  const p = Math.min(1, Math.max(0, t)) * (n - 1);
  const k = Math.min(n - 2, Math.floor(p));
  const f = p - k;
  const g = Math.min(1, Math.max(0, (f - 0.5) / Math.max(1e-6, width) + 0.5));
  return g > bayerAt(dither, x, y) ? k + 1 : k;
}

/** RGBA pixels, row by row. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Rect r of the canvas covered with `tile` repeated from the canvas's top-left corner, so fills line up. */
export function tilePixels(tile: Pixels, r: { x: number; y: number; w: number; h: number }): Uint8ClampedArray {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  const tw = tile.width;
  const th = tile.height;
  if (!tw || !th) return out;
  for (let y = 0; y < r.h; y++) {
    const ty = (((r.y + y) % th) + th) % th;
    for (let x = 0; x < r.w; x++) {
      const tx = (((r.x + x) % tw) + tw) % tw;
      const s = (ty * tw + tx) * 4;
      out.set(tile.data.subarray(s, s + 4), (y * r.w + x) * 4);
    }
  }
  return out;
}
