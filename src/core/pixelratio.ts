// Pixel aspect ratio (Image › Pixel Aspect Ratio), as Aseprite's Sprite Properties has it: each document pixel
// shows `w` wide by `h` high on screen, for art made for screens whose pixels weren't square. The image keeps its
// pixels; only the view (and exports that ask for it) stretch them. No DOM.
import type { SliceKey } from './slices';

/** How wide and how high each document pixel shows, in whole numbers (2:1 is twice as wide as tall). */
export interface PixelRatio {
  w: number;
  h: number;
}

/** Square pixels (1:1): how every document starts. */
export const SQUARE_PIXELS: PixelRatio = Object.freeze({ w: 1, h: 1 });

/** The ratios Image › Pixel Aspect Ratio offers, in menu order. */
export const PIXEL_RATIOS: readonly { id: string; label: string; ratio: PixelRatio }[] = [
  { id: 'square', label: 'Square Pixels (1:1)', ratio: SQUARE_PIXELS },
  { id: 'wide', label: 'Double-wide Pixels (2:1)', ratio: Object.freeze({ w: 2, h: 1 }) },
  { id: 'high', label: 'Double-high Pixels (1:2)', ratio: Object.freeze({ w: 1, h: 2 }) },
];

/** True when pixels show square (1:1, or any w:w). */
export function isSquare(r: PixelRatio | null | undefined): boolean {
  return !r || r.w === r.h;
}

/** True when two ratios show pixels the same shape (2:2 and 1:1 do). */
export function sameRatio(a: PixelRatio, b: PixelRatio): boolean {
  return a.w * b.h === a.h * b.w;
}

/** "2:1" for a double-wide ratio. */
export function ratioLabel(r: PixelRatio): string {
  return `${r.w}:${r.h}`;
}

/**
 * A ratio read from a file (a .mgn's `pixelRatio`, or Aseprite's pixel width and height bytes): whole numbers from 1
 * to 255 each, brought to lowest terms. Anything else (missing, zero, not a number) is square.
 */
export function readPixelRatio(w: unknown, h: unknown): PixelRatio {
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 255;
  if (!ok(w) || !ok(h) || w === h) return SQUARE_PIXELS;
  const g = gcd(w, h);
  return { w: w / g, h: h / g };
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** The size an image of `width` × `height` document pixels shows at with ratio `r` (at 100%). */
export function stretchedSize(width: number, height: number, r: PixelRatio): { width: number; height: number } {
  return { width: width * r.w, height: height * r.h };
}

/**
 * The zoom that fits a `width` × `height` document with ratio `r` inside `room` (screen pixels across and down, after
 * padding). At 1 or more it is a whole number, so every pixel shows the same size.
 */
export function fitZoom(width: number, height: number, r: PixelRatio, roomW: number, roomH: number): number {
  const s = stretchedSize(width, height, r);
  const z = Math.min(roomW / s.width, roomH / s.height);
  return z >= 1 ? Math.max(1, Math.floor(z)) : z;
}

/**
 * Slices with their boxes, 9-slice middles and pivots stretched by the ratio, for a sprite sheet whose pixels are.
 * Square pixels give the same list back.
 */
export function stretchSlices<S extends { keys: SliceKey[] }>(slices: S[], r: PixelRatio): S[] {
  if (isSquare(r)) return slices;
  const box = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x * r.w, y: b.y * r.h, w: b.w * r.w, h: b.h * r.h });
  return slices.map((s) => ({
    ...s,
    keys: s.keys.map((k) => ({
      ...k,
      ...box(k),
      ...(k.center ? { center: box(k.center) } : {}),
      ...(k.pivot ? { pivot: { x: k.pivot.x * r.w, y: k.pivot.y * r.h } } : {}),
    })),
  }));
}

/**
 * Stretches RGBA pixels by the ratio, nearest neighbour: each pixel becomes `r.w` × `r.h` (for exports that apply the
 * ratio). `src` is `width` × `height` pixels; the result is the stretched size.
 */
export function stretchPixels(src: Uint8ClampedArray, width: number, height: number, r: PixelRatio): Uint8ClampedArray {
  const W = width * r.w;
  const H = height * r.h;
  const out = new Uint8ClampedArray(W * H * 4);
  const s32 = new Uint32Array(src.buffer, src.byteOffset, width * height);
  const o32 = new Uint32Array(out.buffer);
  for (let y = 0; y < H; y++) {
    const row = Math.floor(y / r.h) * width;
    for (let x = 0; x < W; x++) o32[y * W + x] = s32[row + Math.floor(x / r.w)];
  }
  return out;
}
