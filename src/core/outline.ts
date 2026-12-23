// The Outline filter's pixels: which pixels make the outline (a new one round the art, or the one it already has)
// and the colour of each. An outline can be one colour, coloured (the darkest colour of the ramp of the colour it
// borders) or selective ("sel-out": one ramp step darker than the colour it borders where the light falls, the
// darkest of the ramp in the shade).
import { packRGB, unpackRGB, type RGB } from './color';
import type { Img } from './pixelscale';
import { toOklab, type RampLookup } from './ramp';

export type OutlineColoring = 'flat' | 'ramp' | 'selout';

export interface OutlineOptions {
  /** How many pixels thick a new outline is. */
  width: number;
  /** A new outline grows in 8 directions (filling the diagonal corners), not 4. */
  corners: boolean;
  /** A new outline covers the art's own edge pixels instead of going round it. */
  inside: boolean;
  /** Recolour the outline the art already has instead of drawing a new one. */
  recolor: boolean;
  coloring: OutlineColoring;
  /** The colour of a one-colour outline. */
  color: RGB;
  /** The palette's ramps, for coloured and selective outlines. */
  ramps: RampLookup | null;
  /** Where the light comes from, for selective outlines: degrees anticlockwise from the right (135 = top left). */
  light: number;
}

/** Pixels at least this opaque count as art. */
const OPAQUE = 128;
/** A ramp whose darkest colour is darker than this (OKLab lightness) starts at black, which a coloured outline skips. */
const NEAR_BLACK = 0.2;
/** Facing the light at least this much (1 = straight at it, 0 = side on), a selective outline is lighter. */
const LIT = 0.3;

/** The 8 neighbours as [dx, dy, weight]: sides count double the corners when neighbours vote on a colour. */
const N8: readonly [number, number, number][] = [
  [-1, -1, 1], [0, -1, 2], [1, -1, 1],
  [-1, 0, 2], [1, 0, 2],
  [-1, 1, 1], [0, 1, 2], [1, 1, 1],
];

export function solidMask(img: Img): Uint8Array {
  const n = img.width * img.height;
  const s = new Uint8Array(n);
  for (let i = 0; i < n; i++) s[i] = img.data[i * 4 + 3] >= OPAQUE ? 1 : 0;
  return s;
}

/**
 * The rings of a new outline: 0 off it, k on the k-th ring out from the art (or in from its edge when `inside`).
 * Pixels beyond the image's edge count as neither art nor background.
 */
export function outlineRings(solid: Uint8Array, w: number, h: number, width: number, corners: boolean, inside: boolean): Uint8Array {
  const ring = new Uint8Array(w * h);
  let front = inside ? solid.map((v) => 1 - v) : solid;
  for (let step = 1; step <= Math.round(width); step++) {
    const next = new Uint8Array(front);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (front[i] || solid[i] !== (inside ? 1 : 0)) continue;
        let hit = false;
        for (let j = -1; j <= 1 && !hit; j++)
          for (let k = -1; k <= 1 && !hit; k++) {
            if ((!j && !k) || (!corners && j && k)) continue;
            const xx = x + k;
            const yy = y + j;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && front[yy * w + xx]) hit = true;
          }
        if (hit) {
          next[i] = 1;
          ring[i] = Math.min(255, step);
        }
      }
    front = next;
  }
  return ring;
}

const lightness = new Map<number, number>();
/** OKLab lightness (0–1) of a packed colour. */
function lightOf(rgb: number): number {
  let L = lightness.get(rgb);
  if (L === undefined) {
    L = toOklab(unpackRGB(rgb))[0];
    if (lightness.size > 4096) lightness.clear();
    lightness.set(rgb, L);
  }
  return L;
}

const packedAt = (d: Uint8ClampedArray, i: number) => (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];

/** The colour most of a pixel's accepted neighbours have (sides count double); -1 when none is accepted. */
function commonNeighbor(w: number, h: number, x: number, y: number, colorAt: (i: number) => number, ok: (i: number) => boolean): number {
  const cols: number[] = [];
  const votes: number[] = [];
  for (const [dx, dy, wt] of N8) {
    const xx = x + dx;
    const yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
    const j = yy * w + xx;
    if (!ok(j)) continue;
    const c = colorAt(j);
    if (c < 0) continue;
    const k = cols.indexOf(c);
    if (k < 0) {
      cols.push(c);
      votes.push(wt);
    } else votes[k] += wt;
  }
  let best = -1;
  let most = 0;
  // ties go to the lighter colour: it is the fill, where a darker one is more likely a line drawn inside the art
  for (let k = 0; k < cols.length; k++)
    if (votes[k] > most || (votes[k] === most && lightOf(cols[k]) > lightOf(best))) {
      best = cols[k];
      most = votes[k];
    }
  return best;
}

/**
 * The outline the art already has: pixels on the rim of the silhouette (next to the background, corners included)
 * in an outline colour. An outline colour is one that makes up a fair share of the rim, lies mostly on it, and is
 * darker than the art next to it, so the art's own edge colours and the lines drawn inside it are left alone.
 */
export function existingOutline(img: Img, solid: Uint8Array): Uint8Array {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  // 1: next to the background on a side; 2: only at a corner
  const rim = new Uint8Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!solid[i]) continue;
      for (const [dx, dy, wt] of N8) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || solid[yy * w + xx]) continue;
        if (wt === 2) {
          rim[i] = 1;
          break;
        }
        rim[i] = 2;
      }
    }
  const total = new Map<number, number>();
  const onRim = new Map<number, number>();
  const darker = new Map<number, number>();
  const voted = new Map<number, number>();
  let rimSize = 0;
  const add = (m: Map<number, number>, k: number) => m.set(k, (m.get(k) ?? 0) + 1);
  for (let i = 0; i < n; i++) {
    if (!solid[i]) continue;
    const c = packedAt(d, i);
    add(total, c);
    if (rim[i] !== 1) continue;
    rimSize++;
    add(onRim, c);
    // compare with the art inside the rim
    const inner = commonNeighbor(w, h, i % w, (i / w) | 0, (j) => packedAt(d, j), (j) => solid[j] === 1 && rim[j] !== 1);
    if (inner < 0) continue;
    add(voted, c);
    if (lightOf(c) < lightOf(inner) - 0.05) add(darker, c);
  }
  const outlineColors = new Set<number>();
  for (const [c, k] of onRim) {
    const votes = voted.get(c) ?? 0;
    if (k >= Math.max(2, rimSize * 0.03) && k >= (total.get(c) ?? 0) * 0.3 && votes > 0 && (darker.get(c) ?? 0) >= votes * 0.6) outlineColors.add(c);
  }
  const out = new Uint8Array(n);
  const stack: number[] = [];
  for (let i = 0; i < n; i++)
    if (rim[i] && outlineColors.has(packedAt(d, i))) {
      out[i] = 1;
      stack.push(i);
    }
  // lines drawn in the outline colour that join the outline (between the head and the body, say) go with it;
  // details drawn apart from it, like eyes, stay
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i / w) | 0;
    for (const [dx, dy, wt] of N8) {
      if (wt !== 2) continue;
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (out[j] || !solid[j] || packedAt(d, j) !== packedAt(d, i)) continue;
      out[j] = 1;
      stack.push(j);
    }
  }
  return out;
}

/** Two passes of a 3-4 chamfer: distance in pixels from every pixel to the nearest seed (capped at 64). */
function chamfer(seed: Uint8Array, w: number, h: number): Float32Array {
  const CAP = 64 * 3;
  const dist = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) dist[i] = seed[i] ? 0 : CAP;
  const relax = (i: number, x: number, y: number, dx: number, dy: number, cost: number) => {
    const xx = x + dx;
    const yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= w || yy >= h) return;
    const v = dist[yy * w + xx] + cost;
    if (v < dist[i]) dist[i] = v;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      relax(i, x, y, -1, 0, 3);
      relax(i, x, y, 0, -1, 3);
      relax(i, x, y, -1, -1, 4);
      relax(i, x, y, 1, -1, 4);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      relax(i, x, y, 1, 0, 3);
      relax(i, x, y, 0, 1, 3);
      relax(i, x, y, 1, 1, 4);
      relax(i, x, y, -1, 1, 4);
    }
  for (let i = 0; i < w * h; i++) dist[i] /= 3;
  return dist;
}

/** Distance to the art's edge: positive outside the art, negative inside. */
export function signedDistance(solid: Uint8Array, w: number, h: number): Float32Array {
  const out = chamfer(solid, w, h);
  const inn = chamfer(solid.map((v) => 1 - v), w, h);
  const sd = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) sd[i] = out[i] - inn[i];
  return sd;
}

/**
 * How much the art's edge at (x, y) faces the light: 1 straight at it, -1 away, 0 side on (or no clear direction).
 * The edge faces the way the distance from the art grows; `light` is in degrees anticlockwise from the right.
 */
export function facing(sd: Float32Array, w: number, h: number, x: number, y: number, light: number): number {
  const at = (xx: number, yy: number) => sd[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
  const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
  const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
  const len = Math.hypot(gx, gy);
  if (len < 1e-6) return 0;
  const a = (light * Math.PI) / 180;
  // screen y grows downwards, so a light from above has a negative y
  return (gx * Math.cos(a) - gy * Math.sin(a)) / len;
}

/** Chooses outline colours from ramps; colours in no ramp get the darkest colour there is. */
export class OutlineColors {
  private readonly darkest: number;

  constructor(private readonly ramps: RampLookup | null, artColors: Iterable<number>) {
    let best = -1;
    const consider = (c: number) => {
      if (best < 0 || lightOf(c) < lightOf(best)) best = c;
    };
    if (ramps?.size) for (const r of ramps.ramps) for (const c of r) consider(packRGB(c));
    // with no palette to go by, stay on the art's own colours
    else for (const c of artColors) consider(c);
    this.darkest = best;
  }

  /** The darkest colour there is, when it is darker than c; otherwise c itself. */
  private darkerThan(c: number): number {
    return this.darkest >= 0 && lightOf(this.darkest) < lightOf(c) ? this.darkest : c;
  }

  /**
   * The outline colour next to art of colour `inner`. Coloured: the darkest of its ramp (the second darkest when the
   * ramp starts at black). Selective: where the edge faces the light, one step lighter than that, and never lighter
   * than one step below `inner`, so the outline still stands out from the art; elsewhere as coloured.
   */
  pick(inner: number, coloring: 'ramp' | 'selout', face = 0): number {
    const hit = this.ramps?.findPacked(inner);
    if (!hit) return this.darkerThan(inner);
    const r = this.ramps!.ramps[hit.ramp];
    const i = hit.index;
    if (i === 0) return this.darkerThan(inner);
    const c0 = r.length > 2 && lightOf(packRGB(r[0])) < NEAR_BLACK ? 1 : 0;
    const dark = i > c0 ? c0 : i - 1;
    const lit = Math.min(i - 1, dark + 1);
    return packRGB(r[coloring === 'selout' && face >= LIT ? lit : dark]);
  }
}

/** Draws the outline into img (in place). */
export function drawOutline(img: Img, o: OutlineOptions): void {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const solid = solidMask(img);
  const flat = o.coloring === 'flat' || !o.ramps;
  // which pixels: k > 0 on the outline (the ring a new outline's pixel is on)
  const line = o.recolor ? existingOutline(img, solid) : outlineRings(solid, w, h, o.width, o.corners, o.inside);
  if (flat) {
    for (let i = 0; i < n; i++)
      if (line[i]) {
        d[i * 4] = o.color.r;
        d[i * 4 + 1] = o.color.g;
        d[i * 4 + 2] = o.color.b;
        if (!o.recolor) d[i * 4 + 3] = 255;
      }
    return;
  }
  // the colour of the art each outline pixel borders (-1 while unknown)
  const inner = new Int32Array(n).fill(-1);
  const colorOf = (j: number) => packedAt(d, j);
  if (o.recolor) {
    const outlineColor = new Set<number>();
    for (let i = 0; i < n; i++) if (line[i]) outlineColor.add(colorOf(i));
    for (let i = 0; i < n; i++)
      if (line[i]) inner[i] = commonNeighbor(w, h, i % w, (i / w) | 0, colorOf, (j) => solid[j] === 1 && !line[j] && !outlineColor.has(colorOf(j)));
    // an outline pixel with no art of its own beside it (round a thin tip) follows the outline pixels next to it
    for (let pass = 0; pass < 3; pass++)
      for (let i = 0; i < n; i++)
        if (line[i] && inner[i] < 0) inner[i] = commonNeighbor(w, h, i % w, (i / w) | 0, (j) => inner[j], (j) => line[j] > 0);
  } else if (o.inside) {
    for (let i = 0; i < n; i++) if (line[i]) inner[i] = colorOf(i);
  } else {
    // the first ring borders the art; each ring after it follows the one inside it
    const rings = Math.max(1, Math.round(o.width));
    for (let k = 1; k <= rings; k++)
      for (let i = 0; i < n; i++) {
        if (line[i] !== k) continue;
        inner[i] = k === 1
          ? commonNeighbor(w, h, i % w, (i / w) | 0, colorOf, (j) => solid[j] === 1)
          : commonNeighbor(w, h, i % w, (i / w) | 0, (j) => inner[j], (j) => line[j] === k - 1);
      }
  }
  const art = new Set<number>();
  for (let i = 0; i < n; i++) if (solid[i]) art.add(colorOf(i));
  const pick = new OutlineColors(o.ramps, art);
  const sd = o.coloring === 'selout' ? signedDistance(solid, w, h) : null;
  const out = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (!line[i] || inner[i] < 0) continue;
    const face = sd ? facing(sd, w, h, i % w, (i / w) | 0, o.light) : 0;
    out[i] = pick.pick(inner[i], o.coloring as 'ramp' | 'selout', face);
  }
  for (let i = 0; i < n; i++) {
    const c = out[i];
    if (c < 0) continue;
    d[i * 4] = (c >> 16) & 255;
    d[i * 4 + 1] = (c >> 8) & 255;
    d[i * 4 + 2] = c & 255;
    if (!o.recolor) d[i * 4 + 3] = 255;
  }
}
