// Pixel-art scaling and rotation: Scale2x and Scale3x (EPX), whole-number nearest-neighbour upscaling, RotSprite,
// which rotates sprites without breaking their lines, and Free Transform's clean resampling of pixel art. Pure functions on
// RGBA pixel data, so no canvas is needed.
import { invert, type Mat } from './geom';

/** A straight-alpha RGBA image (ImageData has the same shape). */
export interface Img {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

// Pixels are handled as whole 32-bit words that are only ever copied and compared, never split into channels, so the
// platform's byte order doesn't matter.

const blank = (width: number, height: number): Img => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

const fromWords = (width: number, height: number, px: Uint32Array): Img => ({
  width,
  height,
  data: new Uint8ClampedArray(px.buffer, px.byteOffset, px.length * 4),
});

/** The pixels as words: a view of the image when its bytes are 4-aligned, else a copy. */
function words(img: Img): Uint32Array {
  const d = img.data;
  const n = img.width * img.height;
  return d.byteOffset % 4 ? new Uint32Array(d.slice(0, n * 4).buffer) : new Uint32Array(d.buffer, d.byteOffset, n);
}

/** Words to compare pixels by: every fully transparent pixel becomes 0 whatever its RGB (no other pixel's word is 0). */
function keys(img: Img, px: Uint32Array): Uint32Array {
  const d = img.data;
  const k = new Uint32Array(px.length);
  for (let i = 0; i < px.length; i++) k[i] = d[i * 4 + 3] ? px[i] : 0;
  return k;
}

/**
 * One Scale2x output pixel: quarter (qx, qy) of pixel (x, y) of a w × h image, comparing `key`s and copying `px`.
 * With B, D, F, H the pixels above, left, right and below (clamped at the edges), quarter (0, 0) is
 * D==B && B!=F && D!=H ? D : E, and the other quarters are its mirror images.
 */
function quarter(px: Uint32Array, key: Uint32Array, w: number, h: number, x: number, y: number, qx: number, qy: number): number {
  const i = y * w + x;
  const b = key[y > 0 ? i - w : i];
  const hh = key[y < h - 1 ? i + w : i];
  const d = x > 0 ? i - 1 : i;
  const f = x < w - 1 ? i + 1 : i;
  // Given D==B, the tests B!=F and D!=H are the same as D!=F and B!=H, which all four quarters share.
  if (b === hh || key[d] === key[f]) return px[i];
  const side = qx ? f : d;
  return key[side] === (qy ? hh : b) ? px[side] : px[i];
}

/** Scale2x of a w × h image, comparing `key`s and copying `px`. */
function scale2xWords(px: Uint32Array, key: Uint32Array, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h * 4);
  const ow = w * 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * 2 * ow + x * 2;
      out[o] = quarter(px, key, w, h, x, y, 0, 0);
      out[o + 1] = quarter(px, key, w, h, x, y, 1, 0);
      out[o + ow] = quarter(px, key, w, h, x, y, 0, 1);
      out[o + ow + 1] = quarter(px, key, w, h, x, y, 1, 1);
    }
  }
  return out;
}

/** Scale3x of a w × h image (the AdvMAME3x rules), comparing `key`s and copying `px`. */
function scale3xWords(px: Uint32Array, key: Uint32Array, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h * 9);
  const ow = w * 3;
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : y) * w;
    const row = y * w;
    const down = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? x - 1 : x;
      const r = x < w - 1 ? x + 1 : x;
      const e = px[row + x];
      let e0 = e, e1 = e, e2 = e, e3 = e, e5 = e, e6 = e, e7 = e, e8 = e;
      const B = key[up + x], D = key[row + l], F = key[row + r], H = key[down + x];
      if (B !== H && D !== F) {
        const A = key[up + l], C = key[up + r], E = key[row + x], G = key[down + l], I = key[down + r];
        const db = D === B, bf = B === F, dh = D === H, hf = H === F;
        if (db) e0 = px[row + l];
        if ((db && E !== C) || (bf && E !== A)) e1 = px[up + x];
        if (bf) e2 = px[row + r];
        if ((db && E !== G) || (dh && E !== A)) e3 = px[row + l];
        if ((bf && E !== I) || (hf && E !== C)) e5 = px[row + r];
        if (dh) e6 = px[row + l];
        if ((dh && E !== I) || (hf && E !== G)) e7 = px[down + x];
        if (hf) e8 = px[row + r];
      }
      const o = y * 3 * ow + x * 3;
      out[o] = e0;
      out[o + 1] = e1;
      out[o + 2] = e2;
      out[o + ow] = e3;
      out[o + ow + 1] = e;
      out[o + ow + 2] = e5;
      out[o + 2 * ow] = e6;
      out[o + 2 * ow + 1] = e7;
      out[o + 2 * ow + 2] = e8;
    }
  }
  return out;
}

/**
 * Scale2x (EPX / AdvMAME2x): doubles the size, rounding diagonal edges. Pixels compare by exact RGBA (all fully transparent
 * pixels count as equal, whatever their RGB).
 */
export function scale2x(src: Img): Img {
  const px = words(src);
  return fromWords(src.width * 2, src.height * 2, scale2xWords(px, keys(src, px), src.width, src.height));
}

/** Scale3x (AdvMAME3x): triples the size, rounding diagonal edges. Pixels compare as in scale2x. */
export function scale3x(src: Img): Img {
  const px = words(src);
  return fromWords(src.width * 3, src.height * 3, scale3xWords(px, keys(src, px), src.width, src.height));
}

/** Nearest-neighbour upscale by a whole factor (rounded, at least 1). */
export function scaleNearest(src: Img, k: number): Img {
  const f = Number.isFinite(k) ? Math.max(1, Math.round(k)) : 1;
  const { width: w, height: h } = src;
  const px = words(src);
  const ow = w * f;
  const out = new Uint32Array(ow * h * f);
  for (let y = 0; y < h; y++) {
    const o = y * f * ow;
    for (let x = 0; x < w; x++) out.fill(px[y * w + x], o + x * f, o + x * f + f);
    for (let i = 1; i < f; i++) out.copyWithin(o + i * ow, o, o + ow);
  }
  return fromWords(ow, h * f, out);
}

interface Turn {
  cos: number;
  sin: number;
  /** A whole number of quarter turns (cos and sin are then exact). */
  quarter: boolean;
}

/** cos and sin of a clockwise angle in degrees, exact for whole quarter turns (which then move whole pixels). */
function turn(angle: number): Turn {
  const a = Number.isFinite(angle) ? angle : 0;
  const q = Math.round(a / 90);
  if (Math.abs(a - q * 90) < 1e-9) {
    const k = ((q % 4) + 4) % 4;
    return { cos: [1, 0, -1, 0][k], sin: [0, 1, 0, -1][k], quarter: true };
  }
  const r = (a * Math.PI) / 180;
  return { cos: Math.cos(r), sin: Math.sin(r), quarter: false };
}

/**
 * Nearest-neighbour rotation about (cx, cy) into `out` (w × h), from a sw × sh source `s` times its size (1, or 8 for
 * RotSprite). Output pixel (x, y) is pixel (s·x + ⌊s/2⌋, s·y + ⌊s/2⌋) of the rotated source: the source pixel under that
 * pixel's centre turned back. Centre and coordinates are in source pixels; `at` reads a source pixel, and whatever comes
 * from outside the source stays transparent.
 */
function rotateInto(out: Uint32Array, w: number, h: number, sw: number, sh: number, s: number, t: Turn, cx: number, cy: number, at: (x: number, y: number) => number) {
  const c = Math.floor(s / 2) + 0.5;
  for (let y = 0; y < h; y++) {
    const dy = s * y + c - cy;
    const ax = cx + t.sin * dy;
    const ay = cy + t.cos * dy;
    for (let x = 0; x < w; x++) {
      const dx = s * x + c - cx;
      const sx = Math.floor(ax + t.cos * dx);
      const sy = Math.floor(ay - t.sin * dx);
      if (sx >= 0 && sy >= 0 && sx < sw && sy < sh) out[y * w + x] = at(sx, sy);
    }
  }
}

/**
 * RotSprite: rotates pixel art without breaking its lines. Upscales 8× with Scale2x three times, rotates that by nearest
 * neighbour around the image centre, then samples back down 8× (nearest, at block centres). Output has the same size as the
 * input; areas rotated in from outside are transparent. `angle` in degrees, clockwise (screen coordinates, y down).
 * Whole quarter turns only move pixels, so they are done as rotateNearest does them: byte-for-byte (0° is an identical copy),
 * without the 8× work, and with the half-pixel offset of a non-square turn (odd width + height) rounded the same way.
 */
export function rotSprite(src: Img, angle: number, o: { cx?: number; cy?: number } = {}): Img {
  const t = turn(angle);
  if (t.quarter) return rotateNearest(src, angle, o);
  const { width: w, height: h } = src;
  const out = blank(w, h);
  // Fully transparent pixels all become 0 here, so they compare equal (and come out as transparent black).
  let px = keys(src, words(src));
  for (let s = 1; s <= 2; s *= 2) px = scale2xWords(px, px, w * s, h * s);
  // The third Scale2x pass is only worked out where the rotation samples it (an 8× image would be 64 times the size).
  const big = px;
  const w4 = w * 4;
  const h4 = h * 4;
  const at = (x: number, y: number) => quarter(big, big, w4, h4, x >> 1, y >> 1, x & 1, y & 1);
  rotateInto(words(out), w, h, w * 8, h * 8, 8, t, (o.cx ?? w / 2) * 8, (o.cy ?? h / 2) * 8, at);
  return out;
}

/** Rotation by nearest neighbour only (the fast, jaggy one), same conventions as rotSprite. */
export function rotateNearest(src: Img, angle: number, o: { cx?: number; cy?: number } = {}): Img {
  const { width: w, height: h } = src;
  const out = blank(w, h);
  const px = words(src);
  rotateInto(words(out), w, h, w, h, 1, turn(angle), o.cx ?? w / 2, o.cy ?? h / 2, (x, y) => px[y * w + x]);
  return out;
}

// ---------- Free Transform's Pixel art (clean) ----------

/**
 * Art up to this many pixels is transformed the clean way (turning it works out an 8× smoothing that takes 16 words a
 * pixel). Bigger pictures, photos most likely, are resampled by nearest neighbour.
 */
export const CLEAN_MAX_PIXELS = 512 * 512;

/** Art made ready for transformPixelArt, with what it needs worked out on first use and kept for the next call. */
export interface PixelArtSource {
  /** Width and height with a 1-pixel see-through border all round, so the art's edge always meets transparency. */
  pw: number;
  ph: number;
  /** Pixel words with the border, fully transparent ones 0. */
  key: Uint32Array;
  /** Column and row maps already worked out (see resizeMap), by axis and size. */
  maps: Map<string, Int32Array>;
  /** Colours few of the art's pixels have (eyes, highlights), which shrinking tries hardest to keep. */
  rare: Set<number> | null;
  /** How much each pixel counts when the art shrinks as it turns (see detailWeights). */
  weight: Uint8Array | null;
  /** The art smoothed to 4 times its size by Scale2x twice (the third pass is worked out where it is sampled). */
  big: Uint32Array | null;
  /** Too big for the clean way (CLEAN_MAX_PIXELS): resampled by nearest neighbour. */
  plain: boolean;
}

/** Pixel words with a see-through border all round, fully transparent ones 0. */
function bordered(src: Img): Uint32Array {
  const { width: sw, height: sh } = src;
  const k = keys(src, words(src));
  const key = new Uint32Array((sw + 2) * (sh + 2));
  for (let y = 0; y < sh; y++) key.set(k.subarray(y * sw, (y + 1) * sw), (y + 1) * (sw + 2) + 1);
  return key;
}

export function preparePixelArt(src: Img): PixelArtSource {
  const { width: sw, height: sh } = src;
  return { pw: sw + 2, ph: sh + 2, key: bordered(src), maps: new Map(), rare: null, weight: null, big: null, plain: sw * sh > CLEAN_MAX_PIXELS };
}

/** How far the resized columns may drift from where plain scaling puts them, in output pixels. */
const DRIFT = 1;
/** How far one step of resizeMap's search moves a column's extra pixel. */
const REACH = 4;
/**
 * Growing, how much more a one-pixel run coming out wider counts than a wider run coming out a pixel off; shrinking,
 * what losing a run altogether counts.
 */
const THIN = 3;
/** Shrinking, how many times more losing a run of a rare colour counts. */
const RARE = 2;

/** Colours that at most 4% of the art's pixels (and at least 2 pixels' worth) have. */
function rareColors(s: PixelArtSource): Set<number> {
  if (s.rare) return s.rare;
  const count = new Map<number, number>();
  let opaque = 0;
  for (const k of s.key) {
    if (!k) continue;
    opaque++;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const most = Math.max(2, opaque * 0.04);
  s.rare = new Set([...count].filter(([, c]) => c <= most).map(([k]) => k));
  return s.rare;
}

/**
 * Picks which of n columns get one more output column than the rest (`extra` of them), as cheaply as `cost` says,
 * while keeping every column within DRIFT output pixels of where even spacing (`rate` extras a column) puts it. A
 * small extra cost for drifting at all spreads the picks evenly where the costs are equal.
 */
function pickExtras(n: number, extra: number, cost: (i: number) => number, rate = extra / n): Uint8Array {
  const pick = new Uint8Array(n);
  if (extra <= 0) return pick;
  if (extra >= n) return pick.fill(1);
  // best[k]: the lowest cost of columns 0..i with k extras among them; took: whether column i took one for that
  const W = extra + 1;
  let best = new Float64Array(W).fill(Infinity);
  let next = new Float64Array(W);
  const took = new Uint8Array(n * W);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    next.fill(Infinity);
    const ideal = (i + 1) * rate;
    const lo = Math.max(0, Math.ceil(ideal - DRIFT - 1e-9), extra - (n - i - 1));
    const hi = Math.min(extra, i + 1, Math.floor(ideal + DRIFT + 1e-9));
    const c = cost(i);
    for (let k = lo; k <= hi; k++) {
      const drift = (k - ideal) * (k - ideal) * 1e-3;
      const stay = best[k];
      const take = k > 0 ? best[k - 1] + c : Infinity;
      if (take < stay) {
        next[k] = take + drift;
        took[i * W + k] = 1;
      } else next[k] = stay + drift;
    }
    [best, next] = [next, best];
  }
  let k = extra;
  for (let i = n - 1; i >= 0; i--) {
    if (took[i * W + k]) {
      pick[i] = 1;
      k--;
    }
  }
  return pick;
}

/**
 * Which source column (axis 0) or row (axis 1) each of `size` output ones shows: each of the art's n columns gets
 * ⌊size / n⌋ or one more, so every output pixel is one of the art's.
 *
 * Which columns get one more is worked out so that each run of one colour along a row comes out about its length
 * times the scale, except runs one pixel long (outlines, one-pixel lines and gaps), which keep their width when the
 * art grows and are kept rather than dropped when it shrinks, and count most. No column moves more than DRIFT pixels from where plain
 * scaling puts it, so the art keeps its proportions, and art that mirrors (a symmetrical sprite) is resized
 * symmetrically wherever its size allows. A first pick favours the flattest columns (the most detailed when
 * shrinking); a search then moves picks to nearby columns while that brings the runs closer to their sizes.
 */
function resizeMap(s: PixelArtSource, axis: 0 | 1, size: number): Int32Array {
  const id = `${axis}:${size}`;
  const known = s.maps.get(id);
  if (known) return known;
  const { pw, key } = s;
  const n = axis ? s.ph - 2 : pw - 2;
  const lines = axis ? pw - 2 : s.ph - 2;
  const at = axis ? (l: number, i: number) => key[(i + 1) * pw + l + 1] : (l: number, i: number) => key[(l + 1) * pw + i + 1];
  const lo = Math.floor(size / n);
  const extra = size - lo * n;
  let pick: Uint8Array = new Uint8Array(n);
  if (extra > 0) {
    // how much detail each column holds: a pixel whose neighbours along the row are both other colours (a line one
    // pixel thick) counts 1, one that differs on one side (the edge of a wider area) ½; the art's edge meets see-through
    const detail = new Float64Array(n);
    let mirrored = true;
    for (let l = 0; l < lines; l++) {
      let prev = 0;
      for (let i = 0; i < n; i++) {
        const k = at(l, i);
        const next = i + 1 < n ? at(l, i + 1) : 0;
        detail[i] += ((prev !== k ? 1 : 0) + (next !== k ? 1 : 0)) / 2;
        if (mirrored && k !== at(l, n - 1 - i)) mirrored = false;
        prev = k;
      }
    }
    // enlarging, a column that gets one more output column costs its detail; shrinking (lo 0), keeping it saves it
    const cost = (i: number) => (lo >= 1 ? detail[i] : -detail[i]);
    const half = n >> 1;
    const middle = n & 1 ? extra & 1 : 0;
    // mirrored art keeps mirroring if the left half's picks can be copied to the right
    mirrored = mirrored && half > 0 && (n & 1 ? true : extra % 2 === 0);
    if (mirrored) {
      const left = pickExtras(half, (extra - middle) / 2, cost, extra / n);
      for (let i = 0; i < half; i++) pick[i] = pick[n - 1 - i] = left[i];
      if (n & 1) pick[half] = middle;
    } else pick = pickExtras(n, extra, cost);
    improvePick(pick, n, lines, at, lo, size / n, mirrored, lo ? null : rareColors(s));
  }
  const map = new Int32Array(size);
  let o = 0;
  for (let i = 0; i < n; i++) for (let k = lo + pick[i]; k > 0; k--) map[o++] = i;
  s.maps.set(id, map);
  return map;
}

/** resizeMap's search: moves picks (columns that get one more output column, or that are kept) to better columns. */
function improvePick(
  pick: Uint8Array,
  n: number,
  lines: number,
  at: (l: number, i: number) => number,
  lo: number,
  scale: number,
  mirrored: boolean,
  rare: Set<number> | null,
) {
  // the runs of one colour along each row, how many picks each should hold, how much each pick off that counts, and
  // (shrinking) what losing the run counts
  const of = new Int32Array(lines * n);
  const target: number[] = [];
  const weight: number[] = [];
  const lose: number[] = [];
  for (let l = 0; l < lines; l++) {
    let start = 0;
    for (let i = 1; i <= n; i++) {
      if (i < n && at(l, i) === at(l, start)) continue;
      const len = i - start;
      const r = target.length;
      // growing, a run should come out len × scale, but one-pixel runs keep their width; shrinking, at least a pixel.
      // A pixel off counts for less the longer the run (it shows less). Shrinking, losing a run counts most, and more
      // for a rare colour. The see-through margin at either end of a row hardly counts (it only moves the art a pixel).
      target.push(lo >= 1 ? (len === 1 ? 0 : len * (scale - lo)) : Math.max(1, len * scale));
      const margin = !at(l, start) && (start === 0 || i === n);
      weight.push((margin ? 0.1 : lo >= 1 && len === 1 ? THIN : 1) / len);
      lose.push(lo >= 1 || margin ? 0 : THIN * (rare?.has(at(l, start)) ? RARE : 1));
      for (let j = start; j < i; j++) of[l * n + j] = r;
      start = i;
    }
  }
  const cnt = new Int32Array(target.length);
  for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) if (pick[i]) cnt[of[l * n + i]]++;
  let extra = 0;
  for (let i = 0; i < n; i++) extra += pick[i];
  const rate = extra / n;
  // cum[i]: picks among columns 0..i
  const cum = new Int32Array(n);
  const recount = () => {
    let c = 0;
    for (let i = 0; i < n; i++) cum[i] = c += pick[i];
  };
  recount();
  // whether moving a pick from `from` to `to` keeps every column within DRIFT of its place
  const fits = (from: number, to: number) => {
    if (to > from) {
      for (let x = from; x < to; x++) if (cum[x] - 1 < (x + 1) * rate - DRIFT - 1e-9) return false;
    } else {
      for (let x = to; x < from; x++) if (cum[x] + 1 > (x + 1) * rate + DRIFT + 1e-9) return false;
    }
    return true;
  };
  const runCost = (r: number, p: number) => weight[r] * Math.abs(p - target[r]) + (p ? 0 : lose[r]);
  const change = (r: number, d: number) => runCost(r, cnt[r] + d) - runCost(r, cnt[r]);
  const cost = (from: number, to: number) => {
    let d = 0;
    for (let l = 0; l < lines; l++) {
      const a = of[l * n + from];
      const b = of[l * n + to];
      if (a !== b) d += change(a, -1) + change(b, 1);
    }
    return d;
  };
  const move = (from: number, to: number) => {
    pick[from] = 0;
    pick[to] = 1;
    for (let l = 0; l < lines; l++) {
      cnt[of[l * n + from]]--;
      cnt[of[l * n + to]]++;
    }
    recount();
  };
  for (let sweep = 0; sweep < 16; sweep++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      // mirrored art moves the left half's picks, and the right half's along with them
      if (!pick[i] || (mirrored && i >= n - 1 - i)) continue;
      let best = -1e-6;
      let to = -1;
      for (let j = Math.max(0, i - REACH); j <= Math.min(n - 1, i + REACH); j++) {
        if (pick[j] || (mirrored && j >= n - 1 - j) || !fits(i, j)) continue;
        let d = cost(i, j);
        if (mirrored) {
          const mi = n - 1 - i;
          const mj = n - 1 - j;
          move(i, j);
          const ok = pick[mi] === 1 && !pick[mj] && fits(mi, mj);
          if (ok) d += cost(mi, mj);
          move(j, i);
          if (!ok) continue;
        }
        if (d < best) {
          best = d;
          to = j;
        }
      }
      if (to >= 0) {
        move(i, to);
        if (mirrored) move(n - 1 - i, n - 1 - to);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/**
 * How much each pixel counts when art shrinks as it turns: 1, one more on the silhouette's edge (beside a see-through
 * pixel), and one more in a line one pixel thick, so outlines and thin details can outvote the flat areas around them.
 */
function detailWeights(s: PixelArtSource): Uint8Array {
  const { pw, ph, key } = s;
  const wt = new Uint8Array(pw * ph);
  for (let y = 1; y < ph - 1; y++) {
    for (let x = 1; x < pw - 1; x++) {
      const i = y * pw + x;
      const k = key[i];
      if (!k) continue;
      const l = key[i - 1];
      const r = key[i + 1];
      const u = key[i - pw];
      const d = key[i + pw];
      let n = 1;
      if (!l || !r || !u || !d) n++;
      if ((l !== k && r !== k) || (u !== k && d !== k)) n++;
      wt[i] = n;
    }
  }
  return wt;
}

const isZero = (v: number) => Math.abs(v) < 1e-9;
const isUnit = (v: number) => Math.abs(Math.abs(v) - 1) < 1e-9;

/** Straight resizing and flipping, without turning. */
const isStraight = (m: Mat) => isZero(m[1]) && isZero(m[2]);

/**
 * Straight resizing (and flipping): `px` (bordered words the size of the art) through m into o (w × h), column by
 * column and row by row as resizeMap picks them, so every output pixel is one of the art's.
 */
function straightInto(o: Uint32Array, w: number, h: number, s: PixelArtSource, m: Mat, px: Uint32Array) {
  const sw = s.pw - 2;
  const sh = s.ph - 2;
  const nx = Math.max(1, Math.round(sw * Math.abs(m[0])));
  const ny = Math.max(1, Math.round(sh * Math.abs(m[3])));
  const cols = resizeMap(s, 0, nx);
  const rows = resizeMap(s, 1, ny);
  // where the resized art goes: its corner, rounded to a whole pixel (art hanging off the output is cut off)
  const x0 = Math.round(Math.min(m[4], m[4] + m[0] * sw));
  const y0 = Math.round(Math.min(m[5], m[5] + m[3] * sh));
  for (let y = Math.max(0, -y0); y < ny && y0 + y < h; y++) {
    const sy = rows[m[3] < 0 ? ny - 1 - y : y] + 1;
    for (let x = Math.max(0, -x0); x < nx && x0 + x < w; x++) {
      const sx = cols[m[0] < 0 ? nx - 1 - x : x] + 1;
      o[(y0 + y) * w + x0 + x] = px[sy * s.pw + sx];
    }
  }
}

/** Output → bordered art coordinates (the art's pixel (0, 0) is (1, 1) there). */
function toArt(m: Mat): Mat {
  const inv = invert(m);
  inv[4] += 1;
  inv[5] += 1;
  return inv;
}

/**
 * A sample's position in the art, moved a hair towards the art's middle: a sample that falls exactly between two
 * pixels then takes the inner one on both sides of the art, so the result stays symmetrical.
 */
const nudge = (v: number, mid: number) => (v < mid ? v + 1e-7 : v - 1e-7);

/** Nearest neighbour: each output pixel takes the pixel of `px` (bordered, the art's size) under its centre. */
function nearestInto(o: Uint32Array, w: number, h: number, s: PixelArtSource, inv: Mat, px: Uint32Array) {
  const { pw, ph } = s;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cx = x + 0.5;
      const cy = y + 0.5;
      const sx = Math.floor(nudge(inv[0] * cx + inv[2] * cy + inv[4], pw / 2));
      const sy = Math.floor(nudge(inv[1] * cx + inv[3] * cy + inv[5], ph / 2));
      if (sx >= 0 && sy >= 0 && sx < pw && sy < ph) o[y * w + x] = px[sy * pw + sx];
    }
  }
}

/**
 * Pixel art through an affine transform without blurring it or adding colours (Free Transform's Pixel art (clean)).
 * `m` maps the art's pixel coordinates to the output's, where output pixel (x, y) covers x..x+1, y..y+1; the result is
 * w × h, see-through wherever the art doesn't reach.
 * - Straight resizing and flipping go column by column and row by row (see resizeMap): outlines and one-pixel lines
 *   keep their width and flat areas take up the difference, and shrinking keeps thin lines rather than dropping them.
 *   A move or flip at full size copies the pixels as they are, and so does a quarter turn.
 * - Turning by other angles samples a copy of the art smoothed to 8 times its size with Scale2x, as RotSprite does, so
 *   edges step evenly instead of in clumps (it rounds square corners off a little, as Scale2x does).
 * - Turning while shrinking gives each output pixel the colour that covers most of the area it shrinks from, with the
 *   pixels of outlines and thin lines counting extra the more it shrinks.
 * Art over CLEAN_MAX_PIXELS is resampled by nearest neighbour instead.
 */
export function transformPixelArt(art: Img | PixelArtSource, m: Mat, w: number, h: number): Img {
  const s = 'key' in art ? art : preparePixelArt(art);
  const out = blank(w, h);
  const o = words(out);
  if (!(Math.abs(m[0] * m[3] - m[1] * m[2]) > 1e-12)) return out;
  if (isStraight(m) && !s.plain) {
    straightInto(o, w, h, s, m, s.key);
    return out;
  }
  const inv = toArt(m);
  const quarterTurn = isZero(m[0]) && isZero(m[3]) && isUnit(m[1]) && isUnit(m[2]);
  if (s.plain || quarterTurn) {
    nearestInto(o, w, h, s, inv, s.key);
    return out;
  }
  const { pw, ph, key } = s;
  // how far one output pixel reaches in the art, along each output axis
  const ux = Math.hypot(inv[0], inv[1]);
  const uy = Math.hypot(inv[2], inv[3]);
  if (ux <= 1 + 1e-6 && uy <= 1 + 1e-6) {
    if (!s.big) {
      let px = key;
      for (let k = 1; k <= 2; k *= 2) px = scale2xWords(px, px, pw * k, ph * k);
      s.big = px;
    }
    const big = s.big;
    const w4 = pw * 4;
    const h4 = ph * 4;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const cx = x + 0.5;
        const cy = y + 0.5;
        const sx = Math.floor(nudge(inv[0] * cx + inv[2] * cy + inv[4], pw / 2) * 8);
        const sy = Math.floor(nudge(inv[1] * cx + inv[3] * cy + inv[5], ph / 2) * 8);
        if (sx >= 0 && sy >= 0 && sx < w4 * 2 && sy < h4 * 2) o[y * w + x] = quarter(big, big, w4, h4, sx >> 1, sy >> 1, sx & 1, sy & 1);
      }
    }
    return out;
  }
  if (!s.weight) s.weight = detailWeights(s);
  const wt = s.weight;
  // the extra weight of outlines and thin lines grows from nothing at full size to all of it at half size
  const boost = Math.min(1, Math.max(0, (ux * uy - 1) / 3));
  const nx = ux > 1 ? Math.min(16, Math.ceil(ux * 2)) : 1;
  const ny = uy > 1 ? Math.min(16, Math.ceil(uy * 2)) : 1;
  const cols = new Uint32Array(nx * ny);
  const score = new Float32Array(nx * ny);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let j = 0; j < ny; j++) {
        const qy = y + (j + 0.5) / ny;
        for (let i = 0; i < nx; i++) {
          const qx = x + (i + 0.5) / nx;
          const sx = Math.floor(nudge(inv[0] * qx + inv[2] * qy + inv[4], pw / 2));
          const sy = Math.floor(nudge(inv[1] * qx + inv[3] * qy + inv[5], ph / 2));
          let k = 0;
          let v = 1;
          if (sx >= 0 && sy >= 0 && sx < pw && sy < ph) {
            const p = sy * pw + sx;
            k = key[p];
            if (k) v = 1 + (wt[p] - 1) * boost;
          }
          let t = 0;
          while (t < n && cols[t] !== k) t++;
          if (t === n) {
            cols[n] = k;
            score[n++] = 0;
          }
          score[t] += v;
        }
      }
      // the most votes wins; on a tie, art wins over see-through (a silhouette shouldn't wear away)
      let best = 0;
      for (let t = 1; t < n; t++) if (score[t] > score[best] + 1e-6 || (Math.abs(score[t] - score[best]) <= 1e-6 && !cols[best] && cols[t])) best = t;
      o[y * w + x] = cols[best];
    }
  }
  return out;
}

/**
 * A selection or mask (the art's size) moved along with art by transformPixelArt: straight resizing takes the same
 * columns and rows as the art, so the two still line up pixel for pixel; turning takes the mask's pixel under each
 * output pixel's centre.
 */
export function transformPixelArtMask(art: Img | PixelArtSource, mask: Img, m: Mat, w: number, h: number): Img {
  const s = 'key' in art ? art : preparePixelArt(art);
  const out = blank(w, h);
  if (!(Math.abs(m[0] * m[3] - m[1] * m[2]) > 1e-12) || mask.width !== s.pw - 2 || mask.height !== s.ph - 2) return out;
  const px = bordered(mask);
  if (isStraight(m) && !s.plain) straightInto(words(out), w, h, s, m, px);
  else nearestInto(words(out), w, h, s, toArt(m), px);
  return out;
}

// ---------- Image Size's Pixel art (clean) ----------

/** How a whole document resizes the Pixel art (clean) way: which source column and row each output one shows. */
export interface PixelArtMaps {
  cols: Int32Array;
  rows: Int32Array;
  /** The document's size before and after. */
  sw: number;
  sh: number;
  w: number;
  h: number;
}

/**
 * The column and row maps (see resizeMap) that resize a w0 × h0 document to w × h, worked out from pictures of it
 * (its frames, flattened): every layer, mask and frame is then resized by the same maps, so they stay in line.
 */
export function pixelArtMaps(frames: Img[], w: number, h: number): PixelArtMaps {
  const sw = frames[0].width;
  const sh = frames[0].height;
  const n = frames.length;
  // the frames one under another for the columns (each row a line of its own), side by side for the rows
  const tall = blank(sw, sh * n);
  const wide = blank(sw * n, sh);
  frames.forEach((f, i) => {
    tall.data.set(f.data.subarray(0, sw * sh * 4), i * sw * sh * 4);
    for (let y = 0; y < sh; y++) wide.data.set(f.data.subarray(y * sw * 4, (y + 1) * sw * 4), (y * sw * n + i * sw) * 4);
  });
  return { cols: resizeMap(preparePixelArt(tall), 0, w), rows: resizeMap(preparePixelArt(wide), 1, h), sw, sh, w, h };
}

/**
 * Which source column output column i shows (or row: map, n source columns, size output ones). Columns beyond the
 * document's edges, where a layer can reach, go by nearest neighbour at the same scale.
 */
function sourceAt(map: Int32Array, n: number, size: number, i: number): number {
  if (i >= 0 && i < size) return map[i];
  const k = size / n;
  return i < 0 ? Math.floor((i + 0.5) / k) : n + Math.floor((i - size + 0.5) / k);
}

/** The output columns [a, b) showing source columns from..from + len - 1 (one run, as the maps only go up). */
function outputSpan(map: Int32Array, n: number, size: number, from: number, len: number): [number, number] {
  let a = Math.floor((from * size) / n) - 2;
  while (sourceAt(map, n, size, a) >= from) a--;
  while (sourceAt(map, n, size, a) < from) a++;
  let b = a;
  while (sourceAt(map, n, size, b) < from + len) b++;
  return [a, b];
}

/**
 * A picture lying at (x, y) in a document resized by `maps`: its pixels at the new size and where they lie, or null
 * when shrinking leaves nothing of it.
 */
export function remapPlaced(src: Img, x: number, y: number, maps: PixelArtMaps): { img: Img; x: number; y: number } | null {
  const [x0, x1] = outputSpan(maps.cols, maps.sw, maps.w, x, src.width);
  const [y0, y1] = outputSpan(maps.rows, maps.sh, maps.h, y, src.height);
  if (x1 <= x0 || y1 <= y0) return null;
  const w = x1 - x0;
  const out = blank(w, y1 - y0);
  const o = words(out);
  const px = words(src);
  const cols = Int32Array.from({ length: w }, (_, i) => sourceAt(maps.cols, maps.sw, maps.w, x0 + i) - x);
  for (let oy = y0; oy < y1; oy++) {
    const row = (sourceAt(maps.rows, maps.sh, maps.h, oy) - y) * src.width;
    for (let i = 0; i < w; i++) o[(oy - y0) * w + i] = px[row + cols[i]];
  }
  return { img: out, x: x0, y: y0 };
}
