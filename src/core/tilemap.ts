// Tilemap layers (Aseprite 1.3 style): a pixel layer that also keeps a tileset and a map of tile
// numbers, in step with its pixels. Pixels stay the source of truth: after every change, the
// cells that changed are worked out again (reconcile). No DOM here, so the logic runs, and is
// tested, on plain RGBA arrays.

import type { Rect } from './geom';
import type { TerrainSet } from './terrain';

export type TileMode = 'auto' | 'manual';

/** A map value: the tile number in the low bits (0 is the empty tile) and flip flags, as Aseprite stores them. */
export const TILE_INDEX = 0x1fffffff;
export const TILE_FLIP_X = 0x20000000;
export const TILE_FLIP_Y = 0x40000000;
/** Aseprite's diagonal flip (a transpose). Only read from files: maps here use X and Y flips. */
export const TILE_FLIP_D = 0x80000000;

/** The map key of a layer shared by every frame. Animated layers key their maps by frame id. */
export const SHARED = '*';

export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** One cel's tile numbers: `w` × `h` cells, row by row, the first being cell (x, y). Cells outside are empty. */
export interface TileGrid {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly cells: Uint32Array;
}

/** A tilemap layer's tiles. Never changed in place: every change makes a new one (undo keeps the old). */
export interface Tilemap {
  readonly tileW: number;
  readonly tileH: number;
  /** auto: edits make new tiles or reuse matching ones, and unused tiles drop out. manual: edits change the tile everywhere it is used. */
  readonly mode: TileMode;
  /** Where cell (0, 0) starts, in doc coords. */
  readonly ox: number;
  readonly oy: number;
  /** Tile n is tiles[n - 1], RGBA, tileW × tileH. Tile 0 is the empty tile. */
  readonly tiles: readonly Uint8ClampedArray[];
  /** Tile numbers per cel: by frame id, or SHARED. */
  readonly maps: ReadonlyMap<string, TileGrid>;
  /** The terrain some of the tiles make, for the Terrain Brush and exports (see terrain.ts). Its tiles never drop out. */
  readonly terrain?: TerrainSet | null;
}

export function emptyTilemap(tileW: number, tileH: number, mode: TileMode = 'auto'): Tilemap {
  return { tileW, tileH, mode, ox: 0, oy: 0, tiles: [], maps: new Map() };
}

export const tileNumber = (v: number) => v & TILE_INDEX;

/** A number for cell (col, row), for maps of cells. Cells stay within ±32767. */
export const cellKey = (col: number, row: number) => (row + 0x8000) * 0x10000 + (col + 0x8000);
export const cellOfKey = (k: number) => ({ col: (k % 0x10000) - 0x8000, row: Math.floor(k / 0x10000) - 0x8000 });

/** The tile number at a cell of a grid (0 outside it). */
export function gridValue(g: TileGrid | undefined, col: number, row: number): number {
  if (!g) return 0;
  const x = col - g.x;
  const y = row - g.y;
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return 0;
  return g.cells[y * g.w + x];
}

/** The cell a doc point falls in. */
export function cellAt(tm: Tilemap, x: number, y: number): { col: number; row: number } {
  return { col: Math.floor((x - tm.ox) / tm.tileW), row: Math.floor((y - tm.oy) / tm.tileH) };
}

/** A cell's box in doc coords. */
export function cellRect(tm: Tilemap, col: number, row: number): Rect {
  return { x: tm.ox + col * tm.tileW, y: tm.oy + row * tm.tileH, w: tm.tileW, h: tm.tileH };
}

/** The box of the whole cells a doc rect (not empty) overlaps. */
export function cellsBox(tm: Tilemap, r: Rect): Rect {
  const a = cellAt(tm, r.x, r.y);
  const b = cellAt(tm, r.x + r.w - 1, r.y + r.h - 1);
  return { x: tm.ox + a.col * tm.tileW, y: tm.oy + a.row * tm.tileH, w: (b.col - a.col + 1) * tm.tileW, h: (b.row - a.row + 1) * tm.tileH };
}

interface Range {
  c0: number;
  r0: number;
  /** exclusive */
  c1: number;
  r1: number;
}

/** The cells a doc rect overlaps. */
function cellsOver(tm: Tilemap, r: Rect): Range {
  if (r.w <= 0 || r.h <= 0) return { c0: 0, r0: 0, c1: 0, r1: 0 };
  return {
    c0: Math.floor((r.x - tm.ox) / tm.tileW),
    r0: Math.floor((r.y - tm.oy) / tm.tileH),
    c1: Math.floor((r.x + r.w - 1 - tm.ox) / tm.tileW) + 1,
    r1: Math.floor((r.y + r.h - 1 - tm.oy) / tm.tileH) + 1,
  };
}

const rangeEmpty = (a: Range) => a.c1 <= a.c0 || a.r1 <= a.r0;
const rangeAnd = (a: Range, b: Range): Range => ({ c0: Math.max(a.c0, b.c0), r0: Math.max(a.r0, b.r0), c1: Math.min(a.c1, b.c1), r1: Math.min(a.r1, b.r1) });
const inRange = (a: Range, c: number, r: number) => c >= a.c0 && c < a.c1 && r >= a.r0 && r < a.r1;

/** 32-bit pixels over the same bytes (copied when the bytes are not aligned). */
function u32(a: Uint8ClampedArray): Uint32Array {
  if (a.byteOffset % 4 === 0) return new Uint32Array(a.buffer, a.byteOffset, a.length >> 2);
  return new Uint32Array(a.slice().buffer);
}

const bytesOf = (a: Uint32Array) => new Uint8ClampedArray(a.slice().buffer);

/** Tile v (with its flips) as tileW × tileH RGBA. */
export function renderTile(tm: Tilemap, v: number): Uint8ClampedArray {
  const tw = tm.tileW;
  const th = tm.tileH;
  const out = new Uint8ClampedArray(tw * th * 4);
  const t = tm.tiles[tileNumber(v) - 1];
  if (!t) return out;
  const src = u32(t);
  const dst = u32(out);
  const fx = (v & TILE_FLIP_X) !== 0;
  const fy = (v & TILE_FLIP_Y) !== 0;
  for (let y = 0; y < th; y++) {
    const sy = fy ? th - 1 - y : y;
    for (let x = 0; x < tw; x++) dst[y * tw + x] = src[sy * tw + (fx ? tw - 1 - x : x)];
  }
  return out;
}

/** How many cells use each tile, over every frame (index = tile number; [0] is unused). */
export function tileUses(tm: Tilemap): number[] {
  return countUses(tm.maps.values(), tm.tiles.length);
}

function countUses(grids: Iterable<TileGrid>, n: number): number[] {
  const counts = new Array<number>(n + 1).fill(0);
  for (const g of grids) {
    for (const v of g.cells) {
      const t = v & TILE_INDEX;
      if (t > 0 && t <= n) counts[t]++;
    }
  }
  return counts;
}

export const withMode = (tm: Tilemap, mode: TileMode): Tilemap => (tm.mode === mode ? tm : { ...tm, mode });

/** The grid moved with the pixels (canvas size, crop). */
export const shiftTilemap = (tm: Tilemap, dx: number, dy: number): Tilemap => (dx || dy ? { ...tm, ox: tm.ox + dx, oy: tm.oy + dy } : tm);

/**
 * The tilemap scaled with the image (Image Size): tiles resampled to the nearest pixel and the
 * grid scaled, so each tile still covers the same picture. Null when the tile size would not come
 * out in whole pixels (the tiles are then worked out again at the old size).
 */
export function scaleTilemap(tm: Tilemap, sx: number, sy: number): Tilemap | null {
  const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6;
  const tw = tm.tileW * sx;
  const th = tm.tileH * sy;
  if (!(sx > 0 && sy > 0) || !whole(tw) || !whole(th) || !whole(tm.ox * sx) || !whole(tm.oy * sy)) return null;
  const nw = Math.round(tw);
  const nh = Math.round(th);
  if (nw < 1 || nh < 1 || nw > 1024 || nh > 1024) return null;
  if (nw === tm.tileW && nh === tm.tileH) return tm;
  const tiles = tm.tiles.map((t) => {
    const src = u32(t);
    const out = new Uint32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      const syy = Math.min(tm.tileH - 1, Math.floor(((y + 0.5) * tm.tileH) / nh));
      for (let x = 0; x < nw; x++) out[y * nw + x] = src[syy * tm.tileW + Math.min(tm.tileW - 1, Math.floor(((x + 0.5) * tm.tileW) / nw))];
    }
    return bytesOf(out);
  });
  return { ...tm, tileW: nw, tileH: nh, ox: Math.round(tm.ox * sx), oy: Math.round(tm.oy * sy), tiles };
}

/** Builds a grid from cell values (zeros left out), trimmed to the cells in use. Null when every cell is empty. */
export function gridOf(cells: Iterable<[number, number]>): TileGrid | null {
  let c0 = Infinity;
  let r0 = Infinity;
  let c1 = -Infinity;
  let r1 = -Infinity;
  const list: [number, number, number][] = [];
  for (const [k, v] of cells) {
    if (!(v & TILE_INDEX)) continue;
    const { col, row } = cellOfKey(k);
    list.push([col, row, v]);
    c0 = Math.min(c0, col);
    r0 = Math.min(r0, row);
    c1 = Math.max(c1, col);
    r1 = Math.max(r1, row);
  }
  if (!list.length) return null;
  const w = c1 - c0 + 1;
  const h = r1 - r0 + 1;
  const g = new Uint32Array(w * h);
  for (const [col, row, v] of list) g[(row - r0) * w + (col - c0)] = v;
  return { x: c0, y: r0, w, h, cells: g };
}

/** A grid's cells that are not empty, as [cellKey, value]. */
export function* gridCells(g: TileGrid): Generator<[number, number]> {
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const v = g.cells[y * g.w + x];
      if (v & TILE_INDEX) yield [cellKey(g.x + x, g.y + y), v];
    }
  }
}

// ---------- finding tiles ----------

const ORIENTS: [boolean, boolean][] = [
  [false, false],
  [true, false],
  [false, true],
  [true, true],
];

/** A hash of pixels read flipped (so a cell can be looked up as each orientation of a tile). */
function hashOf(px: Uint32Array, w: number, h: number, fx: boolean, fy: boolean): number {
  let s = 0x811c9dc5;
  for (let y = 0; y < h; y++) {
    const row = (fy ? h - 1 - y : y) * w;
    for (let x = 0; x < w; x++) {
      s = Math.imul(s ^ px[row + (fx ? w - 1 - x : x)], 0x01000193);
      s ^= s >>> 13;
    }
  }
  return s >>> 0;
}

/** Whether tile t, drawn with flips (fx, fy), gives exactly the pixels px. */
function sameAs(px: Uint32Array, t: Uint32Array, w: number, h: number, fx: boolean, fy: boolean): boolean {
  for (let y = 0; y < h; y++) {
    const row = (fy ? h - 1 - y : y) * w;
    for (let x = 0; x < w; x++) if (t[y * w + x] !== px[row + (fx ? w - 1 - x : x)]) return false;
  }
  return true;
}

class TileIndex {
  private byHash = new Map<number, number[]>();
  constructor(
    private tiles: Uint8ClampedArray[],
    private w: number,
    private h: number,
  ) {
    for (let i = 1; i <= tiles.length; i++) this.add(i);
  }
  add(i: number) {
    const k = hashOf(u32(this.tiles[i - 1]), this.w, this.h, false, false);
    const list = this.byHash.get(k);
    if (list) list.push(i);
    else this.byHash.set(k, [i]);
  }
  remove(i: number) {
    const k = hashOf(u32(this.tiles[i - 1]), this.w, this.h, false, false);
    const list = this.byHash.get(k);
    if (list) list.splice(list.indexOf(i) >>> 0, 1);
  }
  /** The lowest-numbered tile that gives these pixels, unflipped first, with its flips; 0 if none. */
  find(px: Uint32Array, skip?: ReadonlyMap<number, unknown>): number {
    for (const [fx, fy] of ORIENTS) {
      const list = this.byHash.get(hashOf(px, this.w, this.h, fx, fy));
      if (!list) continue;
      let best = 0;
      for (const i of list) if ((!best || i < best) && !skip?.has(i) && sameAs(px, u32(this.tiles[i - 1]), this.w, this.h, fx, fy)) best = i;
      if (best) return (best | (fx ? TILE_FLIP_X : 0) | (fy ? TILE_FLIP_Y : 0)) >>> 0;
    }
    return 0;
  }
}

/** Finds tile v among tiles in a tilemap (exact pixels, flips allowed). For stamping and tests. */
export function findTile(tm: Tilemap, px: Uint8ClampedArray): number {
  return new TileIndex([...tm.tiles], tm.tileW, tm.tileH).find(u32(px));
}

// ---------- keeping the map in step ----------

export interface CelCheck {
  /** The cel's map key: a frame id, or SHARED. One check per key. */
  key: string;
  /** Where the cel's pixels are, in doc coords. Empty: the cel has none. */
  bounds: Rect;
  /** Reads the pixels of a doc rect inside bounds. */
  read(r: Rect): Pixels;
  /** Look at every cell (anything may have changed, say after a transform): cells outside `area` are worked out afresh. */
  full: boolean;
  /** The cells overlapping this doc rect were edited. */
  area?: Rect | null;
  /** How the area was edited. edit: painted (in Manual mode the tile changes everywhere). place: whole tiles stamped (see hints). */
  how?: 'edit' | 'place';
  /** The tile values stamped, by cellKey. */
  hints?: ReadonlyMap<number, number>;
}

export interface Reconciled {
  /** The new tilemap, or the same object when nothing changed. */
  tilemap: Tilemap;
  /** Cells whose pixels must be drawn from the new tiles: an edit in Manual mode reaching every use of its tile. */
  writes: { key: string; col: number; row: number }[];
}

/**
 * Brings a tilemap in step with its pixels after a change. Cells that still show their tile are
 * left alone. A changed cell becomes the empty tile if it is clear, else a tile that matches it
 * exactly (flipped if need be), else, in Auto mode, its own tile changed if no other cell uses
 * it, else a new tile. In Manual mode an edit changes the cell's tile itself, and every other
 * cell using it is listed in `writes`. Auto mode drops tiles the change left unused.
 * `live`: the keys of the layer's cels; maps of other keys (deleted frames) go.
 */
export function reconcile(tm: Tilemap, checks: readonly CelCheck[], live?: ReadonlySet<string> | null): Reconciled {
  const tw = tm.tileW;
  const th = tm.tileH;
  const n = tw * th;
  const orig = tm.tiles;
  const tiles = orig.slice();
  const maps = new Map(tm.maps);
  let changed = false;
  if (live) {
    for (const k of tm.maps.keys()) {
      if (!live.has(k)) {
        maps.delete(k);
        changed = true;
      }
    }
  }
  const usedBefore = countUses(tm.maps.values(), orig.length);
  const counts = countUses(maps.values(), orig.length);
  const origPx = (t: number) => u32(orig[t - 1]);
  let index: TileIndex | null = null;
  const lookup = () => (index ??= new TileIndex(tiles, tw, th));

  /** Changed cells per key. */
  const edits = new Map<string, Map<number, number>>();
  const valueAt = (key: string, col: number, row: number) => {
    const e = edits.get(key)?.get(cellKey(col, row));
    return e !== undefined ? e : gridValue(maps.get(key), col, row);
  };
  const set = (key: string, col: number, row: number, v: number) => {
    const old = valueAt(key, col, row);
    if (old === v) return;
    let m = edits.get(key);
    if (!m) edits.set(key, (m = new Map()));
    m.set(cellKey(col, row), v);
    const a = old & TILE_INDEX;
    const b = v & TILE_INDEX;
    if (a > 0 && a < counts.length) counts[a]--;
    if (b > 0 && b < counts.length) counts[b]++;
    changed = true;
  };

  // tiles stamped in this change are not repainted in place (Auto mode), so the stamps stay true
  const hinted = new Set<number>();
  for (const ch of checks) for (const v of ch.hints?.values() ?? []) hinted.add(v & TILE_INDEX);

  // Manual mode: the tiles being edited, and the edited cells' pixels (which already show the result, mostly)
  const work = new Map<number, Uint32Array>();
  const edited = new Map<string, Map<number, Uint32Array>>();

  /**
   * Whether the cell pixels px show value v. The whole cell counts: px is clear where the cel does not
   * reach, so a cell cut by the cel's edge shows a tile only if the tile is clear past that edge (else
   * the tile would hold pixels the layer has not got: a tile stamped past the canvas, a layer moved or
   * cropped by part of a tile).
   */
  const shows = (px: Uint32Array, v: number, src: (t: number) => Uint32Array | null) => {
    const t = v & TILE_INDEX;
    const tile = t > 0 && t <= tiles.length ? src(t) : null;
    const fx = (v & TILE_FLIP_X) !== 0;
    const fy = (v & TILE_FLIP_Y) !== 0;
    for (let y = 0; y < th; y++) {
      const sy = fy ? th - 1 - y : y;
      for (let x = 0; x < tw; x++) {
        const want = tile ? tile[sy * tw + (fx ? tw - 1 - x : x)] : 0;
        if (px[y * tw + x] !== want) return false;
      }
    }
    return true;
  };
  const now = (t: number) => u32(tiles[t - 1]);
  const before = (t: number) => (t <= orig.length ? origPx(t) : null);
  type Changed = { key: string; col: number; row: number; px: Uint32Array; x0: number; y0: number; x1: number; y1: number; old: number };
  /** Changed cells: edits to tiles (Manual mode), then cells to work out afresh. */
  const paint: Changed[] = [];
  const fresh: Changed[] = [];

  /** A tile number for a changed cell, worked out from its pixels. */
  const derive = (px: Uint32Array, old: number): number => {
    let clear = true;
    for (let i = 0; i < n; i++) {
      if (px[i]) {
        clear = false;
        break;
      }
    }
    if (clear) return 0;
    // (tiles being edited are about to change, so a cell matching their old look gets its own)
    const found = lookup().find(px, work);
    if (found) return found;
    const t = old & TILE_INDEX;
    if (tm.mode === 'auto' && t > 0 && t <= tiles.length && counts[t] === 1 && !hinted.has(t)) {
      // only this cell uses the tile: change it rather than add one
      lookup().remove(t);
      tiles[t - 1] = bytesOf(px);
      lookup().add(t);
      return t;
    }
    tiles.push(bytesOf(px));
    counts.push(0);
    lookup().add(tiles.length);
    return tiles.length;
  };

  for (const ch of checks) {
    const b = ch.bounds;
    const all = cellsOver(tm, b);
    const range = ch.full ? all : rangeAnd(all, cellsOver(tm, ch.area ?? { x: 0, y: 0, w: 0, h: 0 }));
    const areaRange = ch.area ? cellsOver(tm, ch.area) : null;
    if (ch.full) {
      // cells the cel no longer reaches are empty
      const g = maps.get(ch.key);
      if (g) for (const [k] of gridCells(g)) {
        const { col, row } = cellOfKey(k);
        if (!inRange(all, col, row)) set(ch.key, col, row, 0);
      }
    }
    if (rangeEmpty(range)) continue;
    const rx = Math.max(b.x, tm.ox + range.c0 * tw);
    const ry = Math.max(b.y, tm.oy + range.r0 * th);
    const read = { x: rx, y: ry, w: Math.min(b.x + b.w, tm.ox + range.c1 * tw) - rx, h: Math.min(b.y + b.h, tm.oy + range.r1 * th) - ry };
    if (read.w <= 0 || read.h <= 0) continue;
    const img = ch.read(read);
    const src = u32(img.data);
    const bytes = img.data;
    for (let row = range.r0; row < range.r1; row++) {
      for (let col = range.c0; col < range.c1; col++) {
        const cx = tm.ox + col * tw;
        const cy = tm.oy + row * th;
        // the part of the cell the cel covers, in cell coords
        const x0 = Math.max(cx, read.x) - cx;
        const y0 = Math.max(cy, read.y) - cy;
        const x1 = Math.min(cx + tw, read.x + read.w) - cx;
        const y1 = Math.min(cy + th, read.y + read.h) - cy;
        if (x1 <= x0 || y1 <= y0) continue;
        const px = new Uint32Array(n);
        for (let y = y0; y < y1; y++) {
          const s = (cy + y - read.y) * img.width + (cx - read.x);
          for (let x = x0; x < x1; x++) px[y * tw + x] = bytes[(s + x) * 4 + 3] ? src[s + x] : 0;
        }
        const inArea = !ch.full || (!!areaRange && inRange(areaRange, col, row));
        const how = inArea ? (ch.how ?? 'edit') : 'derive';
        const old = valueAt(ch.key, col, row);
        if (how === 'place') {
          const hint = ch.hints?.get(cellKey(col, row));
          if (hint !== undefined && shows(px, hint, now)) {
            set(ch.key, col, row, hint);
            continue;
          }
        }
        if (shows(px, old, before)) continue;
        const t = old & TILE_INDEX;
        const cell = { key: ch.key, col, row, px, x0, y0, x1, y1, old };
        if (tm.mode === 'manual' && how === 'edit' && t > 0 && t <= orig.length) paint.push(cell);
        else fresh.push(cell);
      }
    }
  }

  for (const { key, col, row, px, x0, y0, x1, y1, old } of paint) {
    // Manual mode: draw the change into the tile itself (undoing the cell's flips)
    const t = old & TILE_INDEX;
    const base = origPx(t);
    let w = work.get(t);
    if (!w) work.set(t, (w = base.slice()));
    const fx = (old & TILE_FLIP_X) !== 0;
    const fy = (old & TILE_FLIP_Y) !== 0;
    for (let y = y0; y < y1; y++) {
      const sy = fy ? th - 1 - y : y;
      for (let x = x0; x < x1; x++) {
        const si = sy * tw + (fx ? tw - 1 - x : x);
        const got = px[y * tw + x];
        if (got !== base[si]) w[si] = got;
      }
    }
    let m = edited.get(key);
    if (!m) edited.set(key, (m = new Map()));
    m.set(cellKey(col, row), px);
  }
  for (const { key, col, row, px, old } of fresh) set(key, col, row, derive(px, old));

  // the new maps
  const grids = new Map(maps);
  for (const [key, m] of edits) {
    const g = maps.get(key);
    const cells = new Map<number, number>(g ? gridCells(g) : []);
    for (const [k, v] of m) cells.set(k, v);
    const ng = gridOf(cells);
    if (ng) grids.set(key, ng);
    else grids.delete(key);
  }

  const writes: Reconciled['writes'] = [];
  if (work.size) {
    // Manual mode: the edited tiles change, and every cell using them shows it
    for (const [t, w] of work) tiles[t - 1] = bytesOf(w);
    changed = true;
    for (const [key, g] of grids) {
      for (const [k, v] of gridCells(g)) {
        if (!work.has(v & TILE_INDEX)) continue;
        const e = edited.get(key)?.get(k);
        const { col, row } = cellOfKey(k);
        if (e && shows(e, v, now)) continue;
        writes.push({ key, col, row });
      }
    }
  }

  let out = tiles;
  let terrain = tm.terrain;
  if (tm.mode === 'auto') {
    // tiles this change left unused drop out, and the rest close up (a terrain's tiles stay: the
    // Terrain Brush puts them down again)
    const keep = new Array<number>(tiles.length + 1).fill(0);
    let next = 0;
    let dropped = false;
    for (let t = 1; t <= tiles.length; t++) {
      if (t <= orig.length && usedBefore[t] > 0 && counts[t] <= 0 && !terrain?.tiles.has(t)) {
        dropped = true;
        continue;
      }
      keep[t] = ++next;
    }
    if (dropped) {
      out = tiles.filter((_, i) => keep[i + 1] > 0);
      for (const [key, g] of grids) {
        const cells = g.cells.map((v) => {
          const t = keep[v & TILE_INDEX] ?? 0;
          return t ? (t | (v & (TILE_FLIP_X | TILE_FLIP_Y))) >>> 0 : 0;
        });
        grids.set(key, { ...g, cells });
      }
      if (terrain) terrain = renumberTerrain(terrain, keep);
      changed = true;
    }
  }
  if (!changed && out.length === orig.length && out.every((t, i) => t === orig[i])) return { tilemap: tm, writes };
  return { tilemap: { ...tm, tiles: out, maps: grids, ...(terrain === undefined ? {} : { terrain }) }, writes };
}

/** A terrain with its tiles renumbered (keep[old] = new, 0: gone); null when none are left. */
export function renumberTerrain(t: TerrainSet, keep: readonly number[]): TerrainSet | null {
  const tiles = new Map<number, number>();
  for (const [n, m] of t.tiles) {
    const k = keep[n] ?? 0;
    if (k > 0) tiles.set(k, m);
  }
  return tiles.size ? { ...t, tiles } : null;
}
