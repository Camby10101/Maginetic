// Tilemap layers in files: Aseprite tilesets and tilemap cels, the tiles of a .mgn document, and a
// tilemap layer as a Tiled map. Pixels are the truth here as everywhere: what a file says about the
// tiles is checked against the pixels as the document opens (verifyTilemap).
import { createCanvas } from '../core/canvas';
import type { Doc, Frame } from '../core/doc';
import { applyCel, celOf, emptyCel, type Cel, type RasterLayer } from '../core/layer';
import { terrainFromJSON, terrainToJSON, tilesetColumns, type MgnTerrain } from '../core/terrain';
import {
  cellKey,
  gridOf,
  gridValue,
  SHARED,
  TILE_FLIP_D,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  TILE_INDEX,
  type TileGrid,
  type TileMode,
  type Tilemap,
} from '../core/tilemap';
import { celKeys, tilemapInStep, verifyTilemap } from '../core/tilesync';
import { celOpacityFromByte, celOpacityToByte, type AseTilemap, type AseTileset, type AseWriteCel, type AseWriteInput, type AseWriteLayer } from './aseprite';
import { FLIP_H, FLIP_V, tilesetImage, type TileCut } from './gamedata';

const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Tilesets for writeAseprite. */
export type AseTilesets = NonNullable<AseWriteInput['tilesets']>;

/** The largest tile side a file may give (as for the tile grid). */
const MAX_TILE = 1024;

/**
 * Tiles as a canvas gives them back: faint pixels come back rounded (the canvas keeps premultiplied
 * alpha), and clear ones as transparent black. Tiles made so match the layer's pixels exactly.
 */
function canonicalTiles(tw: number, th: number, tiles: readonly ArrayLike<number>[]): Uint8ClampedArray[] {
  const n = tw * th * 4;
  const out: Uint8ClampedArray[] = [];
  // a strip of tiles at a time, to keep the canvas small
  const per = Math.max(1, Math.floor(4096 / th));
  for (let i = 0; i < tiles.length; i += per) {
    const k = Math.min(per, tiles.length - i);
    const c = createCanvas(tw, th * k);
    const img = new ImageData(tw, th * k);
    for (let j = 0; j < k; j++) {
      const t = tiles[i + j];
      for (let p = 0; p < n && p < t.length; p++) img.data[j * n + p] = t[p];
    }
    c.ctx.putImageData(img, 0, 0);
    const back = c.ctx.getImageData(0, 0, tw, th * k).data;
    for (let p = 3; p < back.length; p += 4) if (!back[p]) back[p - 3] = back[p - 2] = back[p - 1] = 0;
    for (let j = 0; j < k; j++) out.push(back.slice(j * n, (j + 1) * n));
  }
  return out;
}

// ---------- Aseprite ----------

/** A tilemap cel's pixels, drawn from its tiles, and its tile numbers when they can be kept as they are. */
function drawAseCel(c: AseTilemap, tiles: readonly Uint8ClampedArray[], tw: number, th: number, ox: number, oy: number) {
  const w = c.width * tw;
  const h = c.height * th;
  if (w < 1 || h < 1 || w > 30_000 || h > 30_000 || w * h > 200_000_000) return null;
  const img = new ImageData(w, h);
  const out = new Uint32Array(img.data.buffer);
  // a cel off the grid changes what the cells show: its tiles are then worked out from the pixels
  // (cel opacity stays the cel's own, as in Aseprite, so it leaves the pixels and tiles as they are)
  const keep = mod(c.x - ox, tw) === 0 && mod(c.y - oy, th) === 0;
  const col0 = Math.round((c.x - ox) / tw);
  const row0 = Math.round((c.y - oy) / th);
  const cells: [number, number][] = [];
  for (let ty = 0; ty < c.height; ty++) {
    for (let tx = 0; tx < c.width; tx++) {
      const v = c.cells[ty * c.width + tx];
      const t = tiles[(v & TILE_INDEX) - 1];
      if (!t) continue;
      const src = new Uint32Array(t.buffer, t.byteOffset, tw * th);
      const fx = (v & TILE_FLIP_X) !== 0;
      const fy = (v & TILE_FLIP_Y) !== 0;
      // a diagonal flip swaps x and y (square tiles only), then the x and y flips apply
      const fd = (v & TILE_FLIP_D) !== 0 && tw === th;
      for (let y = 0; y < th; y++) {
        const sy = fy ? th - 1 - y : y;
        const row = (ty * th + y) * w + tx * tw;
        for (let x = 0; x < tw; x++) {
          const sx = fx ? tw - 1 - x : x;
          out[row + x] = src[fd ? sx * tw + sy : sy * tw + sx];
        }
      }
      // tiles here flip on x and y only: a diagonal flip is worked out again from the pixels
      if (keep && !(v & TILE_FLIP_D)) cells.push([cellKey(col0 + tx, row0 + ty), (v & (TILE_INDEX | TILE_FLIP_X | TILE_FLIP_Y)) >>> 0]);
    }
  }
  const k = createCanvas(w, h);
  k.ctx.putImageData(img, 0, 0);
  return { canvas: k.canvas, grid: gridOf(cells) };
}

/**
 * Opens an Aseprite tilemap layer into r: each cel's pixels drawn from the tiles, with the tileset
 * and tile numbers kept. `cels` are the layer's tilemap cels by frame index.
 */
export function openAseTilemap(doc: Doc, r: RasterLayer, ts: AseTileset, cels: ReadonlyMap<number, AseTilemap>, frames: readonly Frame[], warnings: Set<string>) {
  const tw = ts.tileW;
  const th = ts.tileH;
  const tiles = canonicalTiles(tw, th, ts.tiles);
  // the grid lines up with the first cel; cels off it get their tiles worked out from their pixels
  const first = [...cels.values()].sort((a, b) => a.frame - b.frame)[0];
  const ox = first ? mod(first.x, tw) : 0;
  const oy = first ? mod(first.y, th) : 0;
  const maps = new Map<string, TileGrid>();
  // linked cels share one image; every frame still gets a canvas of its own
  const made = new Map<number, { canvas: HTMLCanvasElement; grid: TileGrid | null } | null>();
  const celFor = (f: number, key: string): Cel => {
    const c = cels.get(f);
    if (!c) return emptyCel();
    const src = c.linkedFrame ?? c.frame;
    let m = made.get(src);
    let canvas: HTMLCanvasElement | null = null;
    if (m === undefined) {
      m = drawAseCel(c, tiles, tw, th, ox, oy);
      if (!m && c.width && c.height) warnings.add('Some tilemap cels were too large to open and were left out.');
      made.set(src, m);
      canvas = m?.canvas ?? null;
    } else if (m) {
      const k = createCanvas(m.canvas.width, m.canvas.height);
      k.ctx.drawImage(m.canvas, 0, 0);
      canvas = k.canvas;
    }
    if (!m || !canvas) return emptyCel();
    if (m.grid) maps.set(key, m.grid);
    return { ...emptyCel(), canvas, x: c.x, y: c.y, opacity: celOpacityFromByte(c.opacity) };
  };
  const sources = frames.map((_, f) => {
    const c = cels.get(f);
    return c ? (c.linkedFrame ?? c.frame) : -1;
  });
  if (frames.length > 1 && sources.every((s) => s >= 0 && s === sources[0])) {
    // one tilemap on every frame: a shared layer
    r.animated = false;
    applyCel(r, celFor(0, SHARED));
  } else if (frames.length > 1) {
    for (let f = 0; f < frames.length; f++) r.cels.set(frames[f].id, celFor(f, frames[f].id));
    applyCel(r, r.cels.get(doc.frame.id)!);
  } else {
    applyCel(r, celFor(0, frames[0].id));
  }
  r.tilemap = { tileW: tw, tileH: th, mode: 'auto', ox, oy, tiles, maps };
  verifyTilemap(doc, r);
}

/**
 * Writes a tilemap layer as an Aseprite tilemap: a tileset and tilemap cels. Returns false (and the
 * layer is written as image cels) when its tiles can't stand for it: a layer mask, type, or tiles
 * that no longer show its pixels.
 */
export function writeAseTilemap(
  doc: Doc,
  l: RasterLayer,
  li: number,
  layer: AseWriteLayer,
  tilesets: AseTilesets,
  cels: AseWriteCel[],
  warnings: Set<string>,
): boolean {
  const tm = l.tilemap;
  if (!tm) return false;
  if (tm.terrain) warnings.add('Terrains were left out: Aseprite files keep the tiles, but not the terrain rules the Terrain Brush uses. Save a .mgn copy to keep them.');
  const shared = !l.animated || doc.frames.length === 1;
  const list = shared ? [celOf(l)] : doc.frames.map((f) => l.cels.get(f.id)).filter((c): c is Cel => !!c);
  if (list.some((c) => c.kind === 'text' || c.mask?.enabled)) {
    warnings.add('Tilemap layers with a layer mask were saved as image layers (Aseprite tilemaps have no masks).');
    return false;
  }
  if (!tilemapInStep(doc, l)) {
    warnings.add('Some tilemap layers were saved as image layers, as their tiles no longer match their pixels.');
    return false;
  }
  if (list.some((c) => c.mask)) warnings.add('Turned-off layer masks were left out.');
  layer.tileset = tilesets.length;
  tilesets.push({ name: l.name, tileW: tm.tileW, tileH: tm.tileH, tiles: tm.tiles.map((t) => new Uint8Array(t.buffer, t.byteOffset, t.length)) });
  // cel opacity is Aseprite's own (Cel Properties), as for image cels; linked cels share their cel's
  const put = (frame: number, g: TileGrid | undefined, opacity: number) => {
    if (!g) return false;
    const x = tm.ox + g.x * tm.tileW;
    const y = tm.oy + g.y * tm.tileH;
    cels.push({ layer: li, frame, x, y, width: 0, height: 0, rgba: new Uint8Array(0), opacity, tiles: { width: g.w, height: g.h, cells: g.cells } });
    return true;
  };
  if (shared) {
    // the same tiles on every frame: linked cels, as Aseprite stores them
    const opacity = celOpacityToByte(l.celOpacity);
    if (put(0, tm.maps.get(celKeys(doc, l)[0]), opacity)) {
      for (let f = 1; f < doc.frames.length; f++) cels.push({ layer: li, frame: f, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), linkTo: 0, opacity });
    }
  } else {
    doc.frames.forEach((fr, f) => put(f, tm.maps.get(fr.id), celOpacityToByte(l.cels.get(fr.id)?.opacity)));
  }
  return true;
}

// ---------- .mgn ----------

/** A tilemap layer's tiles in a .mgn document. */
export interface MgnTilemap {
  tileW: number;
  tileH: number;
  mode: TileMode;
  /** Where cell (0, 0) starts. */
  ox: number;
  oy: number;
  count: number;
  /** The tiles in a PNG, `columns` to a row, tile 1 first. */
  tiles?: string;
  columns: number;
  /**
   * Tile numbers by frame index ('*': the layer is the same on every frame), in a file of 32-bit
   * little-endian values, row by row: the tile number with Aseprite's flip bits.
   */
  maps: { frame: number | '*'; x: number; y: number; w: number; h: number; file: string }[];
  /** The terrain some of the tiles make (see core/terrain.ts), when there is one. */
  terrain?: MgnTerrain;
}

/** Stores a layer's tiles: the tiles as a PNG and the tile numbers as small binary files. */
export async function saveMgnTiles(
  doc: Doc,
  l: RasterLayer,
  i: number,
  files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]>,
  encodePNG: (c: HTMLCanvasElement) => Promise<Uint8Array>,
): Promise<MgnTilemap | undefined> {
  const tm = l.tilemap;
  if (!tm) return undefined;
  const count = tm.tiles.length;
  const columns = Math.max(1, Math.ceil(Math.sqrt(count)));
  const e: MgnTilemap = { tileW: tm.tileW, tileH: tm.tileH, mode: tm.mode, ox: tm.ox, oy: tm.oy, count, columns, maps: [] };
  if (tm.terrain) e.terrain = terrainToJSON(tm.terrain);
  if (count) {
    const rows = Math.ceil(count / columns);
    const sheet = tilesetImage(
      tm.tiles.map((data) => ({ width: tm.tileW, height: tm.tileH, data })),
      tm.tileW,
      tm.tileH,
      columns,
    ).image;
    const c = createCanvas(columns * tm.tileW, rows * tm.tileH);
    const img = new ImageData(sheet.width, sheet.height);
    img.data.set(sheet.data);
    c.ctx.putImageData(img, 0, 0);
    e.tiles = `tiles/${i}.png`;
    files[e.tiles] = [await encodePNG(c.canvas), { level: 0 }];
  }
  for (const key of celKeys(doc, l)) {
    const g = tm.maps.get(key);
    if (!g) continue;
    const frame = key === SHARED ? '*' : doc.frames.findIndex((f) => f.id === key);
    if (frame === -1) continue;
    const bytes = new Uint8Array(g.cells.length * 4);
    const view = new DataView(bytes.buffer);
    g.cells.forEach((v, k) => view.setUint32(k * 4, v >>> 0, true));
    const file = `tiles/${i}-${frame === '*' ? 'all' : frame}.bin`;
    files[file] = bytes;
    e.maps.push({ frame, x: g.x, y: g.y, w: g.w, h: g.h, file });
  }
  return e;
}

const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** Gives r the tiles a .mgn document stored for it, checked against its pixels. */
export async function openMgnTiles(
  doc: Doc,
  r: RasterLayer,
  m: MgnTilemap,
  files: Record<string, Uint8Array>,
  decodePNG: (bytes: Uint8Array) => Promise<HTMLCanvasElement>,
) {
  if (!m || !whole(m.tileW, 1, MAX_TILE) || !whole(m.tileH, 1, MAX_TILE)) return;
  const tw = m.tileW;
  const th = m.tileH;
  let tiles: Uint8ClampedArray[] = [];
  const png = m.tiles ? files[m.tiles] : undefined;
  if (png && whole(m.count, 1, 1 << 20) && whole(m.columns, 1, 1 << 20)) {
    try {
      const c = await decodePNG(png);
      const cols = Math.min(m.columns, Math.floor(c.width / tw));
      const fit = cols * Math.floor(c.height / th);
      const data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
      const raw: Uint8ClampedArray[] = [];
      for (let k = 0; k < Math.min(m.count, fit); k++) {
        const x0 = (k % cols) * tw;
        const y0 = Math.floor(k / cols) * th;
        const t = new Uint8ClampedArray(tw * th * 4);
        for (let y = 0; y < th; y++) t.set(data.subarray(((y0 + y) * c.width + x0) * 4, ((y0 + y) * c.width + x0 + tw) * 4), y * tw * 4);
        raw.push(t);
      }
      tiles = canonicalTiles(tw, th, raw);
    } catch {
      // the tiles are worked out from the pixels below
    }
  }
  const maps = new Map<string, TileGrid>();
  for (const e of Array.isArray(m.maps) ? m.maps : []) {
    const f = e?.frame;
    const key = f === '*' ? SHARED : whole(f, 0, doc.frames.length - 1) ? doc.frames[f].id : null;
    const bytes = e && typeof e.file === 'string' ? files[e.file] : undefined;
    if (!key || !bytes || !whole(e.w, 1, 0xffff) || !whole(e.h, 1, 0xffff) || !whole(e.x, -0x7fff, 0x7fff) || !whole(e.y, -0x7fff, 0x7fff)) continue;
    if (bytes.length < e.w * e.h * 4) continue;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const cells: [number, number][] = [];
    for (let k = 0; k < e.w * e.h; k++) {
      const v = view.getUint32(k * 4, true);
      const t = v & TILE_INDEX;
      if (t && t <= tiles.length) cells.push([cellKey(e.x + (k % e.w), e.y + Math.floor(k / e.w)), (v & (TILE_INDEX | TILE_FLIP_X | TILE_FLIP_Y)) >>> 0]);
    }
    const g = gridOf(cells);
    if (g) maps.set(key, g);
  }
  const mode: TileMode = m.mode === 'manual' ? 'manual' : 'auto';
  const ox = whole(m.ox, -1e6, 1e6) ? m.ox : 0;
  const oy = whole(m.oy, -1e6, 1e6) ? m.oy : 0;
  r.tilemap = { tileW: tw, tileH: th, mode, ox, oy, tiles, maps };
  // (files before 0.8.0 have no terrain)
  const terrain = terrainFromJSON(m.terrain, tiles.length);
  if (terrain) r.tilemap = { ...r.tilemap, terrain };
  verifyTilemap(doc, r);
}

// ---------- Tiled ----------

/**
 * A tilemap layer's cel as a Tiled map over the whole picture: its own tile size, its tiles in
 * number order (Tiled's tile n is tile n here) and Tiled's flip flags. Pure, for tests.
 */
export function tilemapCut(tm: Tilemap, key: string, width: number, height: number, name: string): TileCut | string {
  const tw = tm.tileW;
  const th = tm.tileH;
  if (mod(tm.ox, tw) || mod(tm.oy, th)) return 'This layer’s tile grid does not start at the top left corner of the picture, so its cells can’t be a Tiled map.';
  if (!tm.tiles.length) return 'This tilemap layer has no tiles yet.';
  const columns = Math.ceil(width / tw);
  const rows = Math.ceil(height / th);
  const c0 = -tm.ox / tw;
  const r0 = -tm.oy / th;
  const g = tm.maps.get(key);
  const cells: number[] = [];
  let mirrored = 0;
  let empty = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const v = gridValue(g, c0 + x, r0 + y);
      const t = v & TILE_INDEX;
      if (!t || t > tm.tiles.length) {
        cells.push(0);
        empty++;
        continue;
      }
      const flips = (v & TILE_FLIP_X ? FLIP_H : 0) | (v & TILE_FLIP_Y ? FLIP_V : 0);
      if (flips) mirrored++;
      cells.push((t | flips) >>> 0);
    }
  }
  const ts = tilesetImage(
    tm.tiles.map((data) => ({ width: tw, height: th, data })),
    tw,
    th,
    // (a terrain's tiles laid out as its sample sheet)
    tilesetColumns(tm.terrain),
  );
  return { layers: [{ name, cells }], tiles: tm.tiles.length, columns, rows, tileset: ts.image, tilesetColumns: ts.columns, mirrored, empty };
}
