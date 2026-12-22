// Restore Pixel Size: finds the pixel grid of pixel art that was enlarged (a screenshot, a reference
// scaled up for posting) and shrinks it back to one image pixel per art pixel. No DOM.
import type { Img } from './pixelscale';

/** A grid to shrink along: `scale` image pixels per art pixel, the first whole cell starting at (x, y). */
export interface Grid {
  scale: number;
  x: number;
  y: number;
}

export interface PixelGrid extends Grid {
  /** Share of colour changes that fall on the grid lines (1 = all of them). */
  score: number;
  /** The size after shrinking. */
  width: number;
  height: number;
}

export interface GridOptions {
  /** The largest pixel size looked for. */
  maxScale?: number;
  /** Share of colour changes allowed off the grid lines (JPEG noise, a cursor in a screenshot). */
  tolerance?: number;
  /** Channel difference under which two neighbours count as the same colour. */
  threshold?: number;
}

/** Two pixels differ when any channel is more than `t` apart; fully transparent pixels all match. */
function differ(d: Uint8ClampedArray | Uint8Array, i: number, j: number, t: number): boolean {
  const a = d[i + 3];
  const b = d[j + 3];
  if (a === 0 && b === 0) return false;
  return Math.abs(d[i] - d[j]) > t || Math.abs(d[i + 1] - d[j + 1]) > t || Math.abs(d[i + 2] - d[j + 2]) > t || Math.abs(a - b) > t;
}

/** The best grid phase for pixel size k along one axis: [offset, share of changes on it, distinct lines used]. */
function phase(changes: Float64Array, total: number, k: number): [number, number, number] {
  const sums = new Float64Array(k);
  const lines = new Uint32Array(k);
  for (let p = 1; p < changes.length; p++) {
    if (!changes[p]) continue;
    sums[p % k] += changes[p];
    lines[p % k]++;
  }
  let best = 0;
  for (let o = 1; o < k; o++) if (sums[o] > sums[best]) best = o;
  return [best, total ? sums[best] / total : 0, lines[best]];
}

/**
 * Finds the pixel grid of enlarged pixel art, or null when the image already has one image pixel per
 * art pixel (or is too plain to tell). The largest pixel size whose grid lines hold (nearly) every colour
 * change along both axes wins; a whole multiple of the true size only wins when it fits just as well, in
 * which case shrinking by it loses nothing either.
 */
export function detectPixelGrid(img: Img, o: GridOptions = {}): PixelGrid | null {
  const { width: w, height: h, data } = img;
  const tol = o.tolerance ?? 0.04;
  const t = o.threshold ?? 12;
  const maxK = Math.min(o.maxScale ?? 64, Math.floor(w / 2), Math.floor(h / 2));
  if (maxK < 2) return null;
  // colour changes between neighbours: cols[x] counts rows where pixel x differs from pixel x - 1
  const cols = new Float64Array(w);
  const rows = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x > 0 && differ(data, i, i - 4, t)) cols[x]++;
      if (y > 0 && differ(data, i, i - w * 4, t)) rows[y]++;
    }
  }
  const totalX = cols.reduce((s, v) => s + v, 0);
  const totalY = rows.reduce((s, v) => s + v, 0);
  if (!totalX && !totalY) return null;
  for (let k = maxK; k >= 2; k--) {
    const [x, sx, lx] = phase(cols, totalX, k);
    const [y, sy, ly] = phase(rows, totalY, k);
    // an axis with no changes at all (stripes) says nothing against k; otherwise it must agree
    const okX = !totalX || (sx >= 1 - tol && lx >= 2);
    const okY = !totalY || (sy >= 1 - tol && ly >= 2);
    if (!okX || !okY) continue;
    const width = Math.floor((w - x) / k);
    const height = Math.floor((h - y) / k);
    if (width < 2 || height < 2) continue;
    return { scale: k, x, y, score: Math.min(totalX ? sx : 1, totalY ? sy : 1), width, height };
  }
  return null;
}

/**
 * detectPixelGrid, and when that finds nothing, a looser look that lets more colour changes fall off the grid lines
 * (heavy JPEG artefacts, a scaled screenshot with a cursor or text over it). `sure` is false for the looser match.
 */
export function findPixelGrid(img: Img, o: GridOptions = {}): { grid: PixelGrid; sure: boolean } | null {
  const grid = detectPixelGrid(img, o);
  if (grid) return { grid, sure: true };
  const loose = detectPixelGrid(img, { ...o, tolerance: Math.max(o.tolerance ?? 0, 0.15), threshold: Math.max(o.threshold ?? 0, 24) });
  return loose ? { grid: loose, sure: false } : null;
}

/** The grid with its start brought into 0 .. scale - 1 and whole numbers throughout. */
export function normalGrid(g: Grid): Grid {
  const scale = Math.max(1, Math.round(g.scale));
  const wrap = (v: number) => ((Math.round(v) % scale) + scale) % scale;
  return { scale, x: wrap(g.x), y: wrap(g.y) };
}

/** The size of a w × h image shrunk along a grid: whole cells only (0 when not even one fits). */
export function gridSize(w: number, h: number, g: Grid): { width: number; height: number } {
  return { width: Math.max(0, Math.floor((w - g.x) / g.scale)), height: Math.max(0, Math.floor((h - g.y) / g.scale)) };
}

/** Whether shrinking a w × h image along the grid cuts off part pixels at any edge. */
export function cutsEdges(w: number, h: number, g: Grid): boolean {
  return g.x > 0 || g.y > 0 || (w - g.x) % g.scale !== 0 || (h - g.y) % g.scale !== 0;
}

/** How far in from a block's edges its colour is read: JPEG ringing and blur sit along the edges. */
const inset = (k: number) => Math.floor(k / 5);

/** Scratch space for blockColor's samples. */
let samples = new Uint8Array(1024);

/**
 * The colour of one block: the per-channel median of the pixels inside x0 .. x1 - 1, y0 .. y1 - 1, written to out at
 * o. Pixels outside the image count as transparent. Noise from JPEG or scaling moves a few pixels of a block, never the
 * middle value; a block that is half transparent or more stays transparent, and only the other pixels give the colour.
 */
function blockColor(img: Img, x0: number, y0: number, x1: number, y1: number, out: Uint8ClampedArray, o: number) {
  // large blocks are read on a sparser lattice: a dozen samples a side is plenty for a median
  const step = Math.max(1, Math.floor(Math.max(x1 - x0, y1 - y0) / 12));
  const n = Math.ceil((x1 - x0) / step) * Math.ceil((y1 - y0) / step);
  if (n <= 0) return void out.fill(0, o, o + 4);
  if (samples.length < n) samples = new Uint8Array(n);
  const { width: w, height: h, data } = img;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  let m = 0;
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) samples[m++] = inside(x, y) ? data[(y * w + x) * 4 + 3] : 0;
  const alpha = median(samples, n);
  if (alpha === 0) return void out.fill(0, o, o + 4);
  out[o + 3] = alpha;
  for (let c = 0; c < 3; c++) {
    m = 0;
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) {
        if (!inside(x, y)) continue;
        const i = (y * w + x) * 4;
        if (data[i + 3]) samples[m++] = data[i + c];
      }
    }
    out[o + c] = median(samples, m);
  }
}

/** The median of the first n values (the lower middle one when n is even). Reorders them. */
function median(a: Uint8Array, n: number): number {
  if (n <= 0) return 0;
  const v = a.subarray(0, n).sort();
  return v[(n - 1) >> 1];
}

/** Each block's colour, for a width × height grid of blocks k wide whose first one starts at (bx, by) on `img`. */
function shrinkBlocks(img: Img, width: number, height: number, k: number, bx: number, by: number): Img {
  const data = new Uint8ClampedArray(width * height * 4);
  const e = inset(k);
  for (let ty = 0; ty < height; ty++) {
    const y = by + ty * k;
    for (let tx = 0; tx < width; tx++) {
      const x = bx + tx * k;
      blockColor(img, x + e, y + e, x + k - e, y + k - e, data, (ty * width + tx) * 4);
    }
  }
  return { width, height, data };
}

/**
 * Shrinks pixels lying at (x, y) on a document along the document's grid, as Restore Pixel Size does to each layer: one
 * pixel for every cell they reach, the colour that cell gets on the document (what lies outside them is transparent
 * there). Returns the new pixels and their place on the shrunk document, where cell (0, 0) is the grid's first whole
 * cell, or null for no pixels at all.
 */
export function shrinkPlaced(img: Img, x: number, y: number, g: Grid): { img: Img; x: number; y: number } | null {
  const k = g.scale;
  if (img.width < 1 || img.height < 1) return null;
  // cells n, from g.x + n * k to g.x + n * k + k - 1, that the pixels x .. x + width - 1 reach
  const n0 = Math.floor((x - g.x) / k);
  const n1 = Math.floor((x + img.width - 1 - g.x) / k);
  const m0 = Math.floor((y - g.y) / k);
  const m1 = Math.floor((y + img.height - 1 - g.y) / k);
  const out = shrinkBlocks(img, n1 - n0 + 1, m1 - m0 + 1, k, g.x + n0 * k - x, g.y + m0 * k - y);
  // `|| 0` turns -0 into 0
  return { img: out, x: n0 || 0, y: m0 || 0 };
}

/** Shrinks an image along a grid, one pixel per cell (its median colour). Cells cut off at the edges are left out. */
export function shrinkToGrid(img: Img, g: Grid): Img {
  const k = g.scale;
  const width = Math.max(1, Math.floor((img.width - g.x) / k));
  const height = Math.max(1, Math.floor((img.height - g.y) / k));
  return shrinkBlocks(img, width, height, k, g.x, g.y);
}

// ---------- merging near colours ----------

const keyOf = (d: Uint8ClampedArray | Uint8Array, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;

/** Adds how often each colour (RGBA, as one number) is used in an image; transparent pixels are left out. */
export function countImageColors(img: Img, counts: Map<number, number> = new Map()): Map<number, number> {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const c = keyOf(d, i);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return counts;
}

/**
 * Which colour each colour becomes when colours no more than `tol` apart in every channel are merged: the most used
 * colours stay, and each other colour joins the first, most used, one near it. Only colours that change are in the map.
 */
export function nearColorMap(counts: Map<number, number>, tol: number): Map<number, number> {
  const map = new Map<number, number>();
  if (tol <= 0) return map;
  const size = tol + 1;
  // kept colours by a coarse cube of the colour space: a near colour is in the same cube or the next one along
  const cubes = new Map<number, number[]>();
  const order = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  for (const [c] of order) {
    const r = c >>> 24;
    const g = (c >>> 16) & 255;
    const b = (c >>> 8) & 255;
    const a = c & 255;
    const cr = Math.floor(r / size);
    const cg = Math.floor(g / size);
    const cb = Math.floor(b / size);
    let to = -1;
    find: for (let dr = -1; dr <= 1; dr++) {
      for (let dg = -1; dg <= 1; dg++) {
        for (let db = -1; db <= 1; db++) {
          const list = cubes.get(((cr + dr + 1) * 258 + (cg + dg + 1)) * 258 + (cb + db + 1));
          if (!list) continue;
          for (const k of list) {
            if (Math.abs((k >>> 24) - r) <= tol && Math.abs(((k >>> 16) & 255) - g) <= tol && Math.abs(((k >>> 8) & 255) - b) <= tol && Math.abs((k & 255) - a) <= tol) {
              to = k;
              break find;
            }
          }
        }
      }
    }
    if (to >= 0) map.set(c, to);
    else {
      const id = ((cr + 1) * 258 + (cg + 1)) * 258 + (cb + 1);
      const list = cubes.get(id);
      if (list) list.push(c);
      else cubes.set(id, [c]);
    }
  }
  return map;
}

/** Recolours an image in place by a map from nearColorMap. */
export function remapColors(img: Img, map: Map<number, number>) {
  if (!map.size) return;
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const to = map.get(keyOf(d, i));
    if (to === undefined) continue;
    d[i] = to >>> 24;
    d[i + 1] = (to >>> 16) & 255;
    d[i + 2] = (to >>> 8) & 255;
    d[i + 3] = to & 255;
  }
}

/** Colours used in an image, counting up to `limit`. */
export function colorCount(img: Img, limit = 1 << 20): number {
  const seen = new Set<number>();
  const d = img.data;
  for (let i = 0; i < d.length && seen.size < limit; i += 4) if (d[i + 3]) seen.add(keyOf(d, i));
  return seen.size;
}
