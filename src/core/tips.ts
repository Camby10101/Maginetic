// Pixel tips and the stroke options of pixel brushes: the pencil's tip shapes (square, round, plus, diamond, a line
// at an angle, hollow), the seeded randomness that strokes use (scatter, sets picked at random, spray, texture) so a
// stroke drawn again comes out the same, pen pressure as a dither level, and the pattern alignment of image brushes.
import type { BrushPixels } from './brushes';
import { FLIP_H, ORIENTS } from './symmetry';

/** Pixels of a tip as [x, y] in its n × n box, row by row. */
export type Offsets = [number, number][];

export type TipShape = 'square' | 'round' | 'plus' | 'diamond' | 'line' | 'hollow';

export const TIP_SHAPES: { value: TipShape; label: string }[] = [
  { value: 'square', label: 'Square' },
  { value: 'round', label: 'Round' },
  { value: 'plus', label: 'Plus' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'line', label: 'Line' },
  { value: 'hollow', label: 'Hollow' },
];

/** The pencil's round tip as it has always been: a square up to 3 px, then a circle a little fuller than true. */
function roundCells(n: number): Offsets {
  const out: Offsets = [];
  if (n <= 2) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out.push([x, y]);
    return out;
  }
  const c = (n - 1) / 2;
  const r2 = (n / 2) * (n / 2) + (n <= 3 ? 0.6 : 0.2);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x - c) ** 2 + (y - c) ** 2 <= r2) out.push([x, y]);
  return out;
}

/**
 * A line n pixels long through the middle of the box at `angle` degrees (0 lies flat, 45 rises to the right, 90 stands
 * upright), one pixel per step along its longer axis. Where it falls exactly between two rows (even sizes) it takes the
 * upper or left one, the row or column the pointer's pixel is in.
 */
function lineCells(n: number, angle: number): Offsets {
  const a = (((angle % 180) + 180) % 180) * (Math.PI / 180);
  const dx = Math.cos(a);
  const dy = -Math.sin(a);
  const c = (n - 1) / 2;
  const out: Offsets = [];
  const snap = (v: number) => Math.min(n - 1, Math.max(0, Math.ceil(v - 0.5 - 1e-9)));
  if (Math.abs(dx) >= Math.abs(dy)) {
    for (let x = 0; x < n; x++) out.push([x, snap(c + ((x - c) * dy) / dx)]);
  } else {
    for (let y = 0; y < n; y++) out.push([snap(c + ((y - c) * dx) / dy), y]);
  }
  return sortCells(out);
}

const sortCells = (o: Offsets) => o.sort((p, q) => p[1] - q[1] || p[0] - q[0]);

/**
 * The pixels a pencil tip of `size` covers in its size × size box, or null when it fills the whole box (the square
 * tip, and any shape too small to differ from it), which is drawn in one go.
 *  - round: the pencil's round tip (as before 0.7.0);
 *  - plus: a cross whose arms reach the box's edges (2 px thick at even sizes, which have a 2 × 2 middle);
 *  - diamond: |dx| + |dy| ≤ ⌊n/2⌋ around the middle;
 *  - line: n px at `angle` degrees;
 *  - hollow: the round tip's 1 px outer ring.
 * Every shape but the line is the same when flipped or turned, so mirror images can use it unchanged.
 */
export function tipOffsets(shape: string, size: number, angle = 0): Offsets | null {
  const n = Math.max(1, Math.round(size));
  if (n === 1) return null;
  const c = (n - 1) / 2;
  let cells: Offsets;
  switch (shape) {
    case 'round':
      cells = roundCells(n);
      break;
    case 'plus':
      cells = [];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (Math.abs(x - c) < 1 || Math.abs(y - c) < 1) cells.push([x, y]);
      break;
    case 'diamond': {
      const r = Math.floor(n / 2);
      cells = [];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (Math.abs(x - c) + Math.abs(y - c) <= r + 1e-9) cells.push([x, y]);
      break;
    }
    case 'line':
      cells = lineCells(n, angle);
      break;
    case 'hollow': {
      const disc = roundCells(n);
      const inside = new Set(disc.map(([x, y]) => y * n + x));
      const has = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && inside.has(y * n + x);
      // a pixel of the round tip with a side that faces out
      cells = disc.filter(([x, y]) => !has(x - 1, y) || !has(x + 1, y) || !has(x, y - 1) || !has(x, y + 1));
      break;
    }
    default:
      return null;
  }
  return cells.length === n * n ? null : cells;
}

/** A tip's pixels turned or flipped with its box (see ORIENTS), for the mirror images of a symmetry stroke. */
export function orientOffsets(cells: Offsets, n: number, o: number): Offsets {
  if (!o) return cells;
  const [a, b, c, d] = ORIENTS[o];
  return sortCells(
    cells.map(([x, y]) => {
      // pixel centres relative to the middle, doubled to keep them whole numbers
      const u = 2 * x + 1 - n;
      const v = 2 * y + 1 - n;
      return [(a * u + b * v + n - 1) / 2, (c * u + d * v + n - 1) / 2] as [number, number];
    }),
  );
}

/**
 * The outline of a tip for the cursor: the edges between its pixels and the pixels around them, as [x0, y0, x1, y1]
 * in box units, joined into straight runs.
 */
export function tipOutline(cells: Offsets | null, n: number): [number, number, number, number][] {
  if (!cells) return [
    [0, 0, n, 0],
    [n, 0, n, n],
    [0, n, n, n],
    [0, 0, 0, n],
  ];
  const on = new Set(cells.map(([x, y]) => y * n + x));
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && on.has(y * n + x);
  const out: [number, number, number, number][] = [];
  // horizontal edges: above row y, between rows y - 1 and y
  for (let y = 0; y <= n; y++) {
    let start = -1;
    let side = 0;
    for (let x = 0; x <= n; x++) {
      const s = x < n ? (has(x, y) ? 1 : 0) - (has(x, y - 1) ? 1 : 0) : 0;
      if (s !== side) {
        if (side) out.push([start, y, x, y]);
        start = x;
        side = s;
      }
    }
  }
  for (let x = 0; x <= n; x++) {
    let start = -1;
    let side = 0;
    for (let y = 0; y <= n; y++) {
      const s = y < n ? (has(x, y) ? 1 : 0) - (has(x - 1, y) ? 1 : 0) : 0;
      if (s !== side) {
        if (side) out.push([x, start, x, y]);
        start = y;
        side = s;
      }
    }
  }
  return out;
}

// ---------- randomness that repeats ----------

/** A seeded random number generator (mulberry32): the same seed gives the same numbers, 0 ≤ r < 1. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A new seed for a stroke. */
export const newSeed = () => Math.floor(Math.random() * 0x7fffffff);

/** A number 0 ≤ r < 1 for pixel (x, y) that is always the same for the same seed. */
export function pixelRandom(seed: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * The light and dark texture: which shade of the paint colour pixel (x, y) takes, one step darker (-1), as it is (0) or
 * one step lighter (+1). Half the pixels keep the colour and the rest split evenly, the same for the same seed.
 */
export function textureStep(seed: number, x: number, y: number): -1 | 0 | 1 {
  const r = pixelRandom(seed, x, y);
  return r < 0.25 ? -1 : r < 0.75 ? 0 : 1;
}

// ---------- pen pressure ----------

/** The dither levels pen pressure steps through, lightest touch first. */
export const PRESSURE_LEVELS = [0, 0.125, 0.25, 0.5, 0.75, 1];

/** The dither level for a pen pressure (0–1): six even steps, so full pressure paints solid. */
export function pressureLevel(p: number): number {
  const i = Math.round(Math.min(1, Math.max(0, p)) * 5);
  return PRESSURE_LEVELS[i];
}

export type PressureDither = 'off' | 'dither' | 'bg' | 'shade';

// ---------- custom brushes along a stroke ----------

export type PickMode = 'one' | 'random' | 'order' | 'pingpong';
export type TurnMode = 'off' | 'flip' | 'any';
export type AlignMode = 'pointer' | 'canvas' | 'start';

/**
 * Chooses which brush of a set each stamp uses: always the one picked ('one'), any other at random ('random', never
 * the same twice running), round in order ('order') or back and forth ('pingpong'), starting from `first`.
 */
export class Picker {
  private i = -1;
  private dir = 1;

  constructor(private n: number, private mode: PickMode, private first: number, private rnd: () => number) {}

  next(): number {
    const n = this.n;
    if (n <= 1) return 0;
    const prev = this.i;
    switch (this.mode) {
      case 'random':
        this.i = prev < 0 ? Math.floor(this.rnd() * n) : (prev + 1 + Math.floor(this.rnd() * (n - 1))) % n;
        break;
      case 'order':
        this.i = prev < 0 ? this.first : (prev + 1) % n;
        break;
      case 'pingpong':
        if (prev < 0) this.i = this.first;
        else {
          if (prev + this.dir < 0 || prev + this.dir >= n) this.dir = -this.dir;
          this.i = prev + this.dir;
        }
        break;
      default:
        this.i = this.first;
    }
    return this.i;
  }
}

export interface ScatterOptions {
  /** How far (px) a stamp may land from the pointer. */
  amount: number;
  turn: TurnMode;
  /** The share of stamps put down (0–1). */
  density: number;
}

/**
 * Where one scattered stamp goes: an offset within a disc of radius `amount` and an orientation (none, a random flip
 * left to right, or any of the eight turns and flips), or null when density leaves it out. It always draws the same
 * count of numbers, so a stroke's later stamps don't depend on which earlier ones were left out.
 */
export function scatterOne(rnd: () => number, s: ScatterOptions): { dx: number; dy: number; o: number } | null {
  const keep = rnd() < s.density;
  const a = rnd() * Math.PI * 2;
  const d = s.amount * Math.sqrt(rnd());
  const t = rnd();
  if (!keep) return null;
  const o = s.turn === 'flip' ? (t < 0.5 ? 0 : FLIP_H) : s.turn === 'any' ? Math.min(7, Math.floor(t * 8)) : 0;
  // (|| 0: no minus zeros)
  return { dx: Math.round(Math.cos(a) * d) || 0, dy: Math.round(Math.sin(a) * d) || 0, o };
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

/**
 * Pattern alignment: the pixels of a w × h stamp put down at (x, y) when the brush is a pattern lined up with
 * (ox, oy) rather than with the pointer. Pixel (px, py) shows brush pixel ((px − ox) mod w, (py − oy) mod h).
 */
export function patternPixels(base: BrushPixels, x: number, y: number, ox: number, oy: number): BrushPixels {
  const { width: w, height: h } = base;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let yy = 0; yy < h; yy++) {
    const sy = mod(y + yy - oy, h);
    for (let xx = 0; xx < w; xx++) {
      const s = (sy * w + mod(x + xx - ox, w)) * 4;
      out.set(base.data.subarray(s, s + 4), (yy * w + xx) * 4);
    }
  }
  return { width: w, height: h, data: out };
}

// ---------- spray ----------

/** `count` pixels spread evenly over a disc `size` px across around (x, y). */
export function sprayPoints(rnd: () => number, x: number, y: number, size: number, count: number): [number, number][] {
  const out: [number, number][] = [];
  const r = Math.max(0.5, size / 2);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const d = r * Math.sqrt(rnd());
    out.push([Math.floor(x + Math.cos(a) * d), Math.floor(y + Math.sin(a) * d)]);
  }
  return out;
}
