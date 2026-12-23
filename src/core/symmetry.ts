// Symmetry painting: where the mirror images of a point, a rectangle or a stamp land when strokes are mirrored
// across axes through the canvas center (left / right, top / bottom, the two diagonals, or several at once).
import type { Rect } from './geom';

/**
 * A 2 × 2 matrix [a, b, c, d] taking (u, v) to (a·u + b·v, c·u + d·v), y pointing down: one of the eight ways to
 * turn and flip a square. Brush orientations and symmetry images are both indexes into ORIENTS.
 */
export type Orient = readonly [number, number, number, number];

export const ORIENTS: readonly Orient[] = [
  [1, 0, 0, 1], // 0: as drawn
  [0, -1, 1, 0], // 1: turned 90° clockwise
  [-1, 0, 0, -1], // 2: turned 180°
  [0, 1, -1, 0], // 3: turned 90° counter clockwise
  [-1, 0, 0, 1], // 4: flipped horizontally (mirrored across a vertical axis)
  [1, 0, 0, -1], // 5: flipped vertically (mirrored across a horizontal axis)
  [0, 1, 1, 0], // 6: mirrored across the \ diagonal
  [0, -1, -1, 0], // 7: mirrored across the / diagonal
];

export const FLIP_H = 4;
export const FLIP_V = 5;
export const TURN_CW = 1;

/** The orientation that applies `first`, then `then`. */
export function composeOrient(then: number, first: number): number {
  const [a, b, c, d] = ORIENTS[then];
  const [e, f, g, h] = ORIENTS[first];
  const m = [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h];
  const i = ORIENTS.findIndex((o) => o[0] === m[0] && o[1] === m[1] && o[2] === m[2] && o[3] === m[3]);
  return i < 0 ? 0 : i;
}

/** Whether an orientation swaps width and height (quarter turns and the diagonal mirrors). */
export const swapsAxes = (o: number) => ORIENTS[o][0] === 0;

/** The images each symmetry mode paints, as orientations about the canvas center (the stroke itself first). */
const MODES: Record<string, number[]> = {
  off: [0],
  vertical: [0, 4],
  horizontal: [0, 5],
  both: [0, 4, 5, 2],
  diagonal: [0, 6],
  antidiagonal: [0, 7],
  diagonals: [0, 6, 7, 2],
  eight: [0, 4, 5, 2, 6, 7, 1, 3],
};

export function symmetryOrients(mode: string): number[] {
  return MODES[mode] ?? MODES.off;
}

/** Which guide lines a symmetry mode shows. */
export function symmetryAxes(mode: string): { vertical: boolean; horizontal: boolean; diagonal: boolean; antidiagonal: boolean } {
  const o = symmetryOrients(mode);
  // a mode with a quarter turn mirrors across all four axes
  const all = o.includes(1);
  return { vertical: all || o.includes(4), horizontal: all || o.includes(5), diagonal: all || o.includes(6), antidiagonal: all || o.includes(7) };
}

/** A point turned or flipped about the canvas center. */
export function mirrorPoint(x: number, y: number, o: number, W: number, H: number): [number, number] {
  const [a, b, c, d] = ORIENTS[o];
  const cx = W / 2;
  const cy = H / 2;
  const u = x - cx;
  const v = y - cy;
  return [cx + a * u + b * v, cy + c * u + d * v];
}

/** The mirror images of a point for a symmetry mode, each with the orientation that made it. */
export function mirrorImages(x: number, y: number, mode: string, W: number, H: number): { x: number; y: number; o: number }[] {
  return symmetryOrients(mode).map((o) => {
    const [mx, my] = mirrorPoint(x, y, o, W, H);
    return { x: mx, y: my, o };
  });
}

/** A rectangle turned or flipped about the canvas center. */
export function mirrorRect(r: Rect, o: number, W: number, H: number): Rect {
  const [x0, y0] = mirrorPoint(r.x, r.y, o, W, H);
  const [x1, y1] = mirrorPoint(r.x + r.w, r.y + r.h, o, W, H);
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}

/**
 * Everything whose images under a symmetry mode can land on a W × H canvas, in whole pixels: the canvas itself,
 * grown when the canvas isn't square and an image turns it (the diagonals, eight-way), since then what hangs over
 * its edge comes back onto it turned. (Each mode's images include their own inverses, so the canvas's own images
 * are where they come from.)
 */
export function mirrorArea(mode: string, W: number, H: number): Rect {
  let x0 = 0;
  let y0 = 0;
  let x1 = W;
  let y1 = H;
  for (const o of symmetryOrients(mode)) {
    const r = mirrorRect({ x: 0, y: 0, w: W, h: H }, o, W, H);
    x0 = Math.min(x0, Math.floor(r.x));
    y0 = Math.min(y0, Math.floor(r.y));
    x1 = Math.max(x1, Math.ceil(r.x + r.w));
    y1 = Math.max(y1, Math.ceil(r.y + r.h));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The canvas transform (for setTransform) that turns or flips a drawing about the canvas center. */
export function mirrorTransform(o: number, W: number, H: number): [number, number, number, number, number, number] {
  const [a, b, c, d] = ORIENTS[o];
  const cx = W / 2;
  const cy = H / 2;
  return [a, c, b, d, cx - a * cx - b * cy, cy - c * cx - d * cy];
}

/** The pixel (x, y) lands on under an orientation, mirrored as a whole pixel (the pencil's way). */
export function mirrorPixel(x: number, y: number, o: number, W: number, H: number): [number, number] {
  const [mx, my] = mirrorPoint(x + 0.5, y + 0.5, o, W, H);
  return [Math.floor(mx), Math.floor(my)];
}
