import { describe, expect, it } from 'vitest';
import {
  BLOB,
  BLOB_MASKS,
  blobTile,
  cellLine,
  CORNER,
  CORNER_MASKS,
  cornerTile,
  flipCorners,
  godotPeeringBits,
  godotTerrainMode,
  makeTerrainTiles,
  PIECES,
  quarterSplit,
  TERRAIN_SHEETS,
  terrainFromJSON,
  terrainIconTile,
  terrainToJSON,
  TerrainStroke,
  tidyBlob,
  tiledWangId,
  tiledWangType,
  type PieceName,
  type TerrainKind,
  type TerrainSet,
} from '../../src/core/terrain';
import { cellKey, reconcile, renumberTerrain, SHARED, TILE_FLIP_X, TILE_FLIP_Y, TILE_INDEX, type CelCheck, type Tilemap } from '../../src/core/tilemap';
import type { Rect } from '../../src/core/geom';
import { image, pixel, setPixel } from './helpers';

type RGBA = [number, number, number, number];
const CLEAR: RGBA = [0, 0, 0, 0];
const GRASS: RGBA = [70, 150, 50, 255];
const EDGE: RGBA = [30, 60, 20, 255];
const DIRT: RGBA = [120, 80, 40, 255];

const { N, NE, E, SE, S, SW, W, NW } = BLOB;

/** A block of pieces where each pixel says where it is: (x, y) in the block. */
function coded(tw: number, th: number) {
  const img = image(2 * tw, 3 * th);
  for (let y = 0; y < 3 * th; y++) for (let x = 0; x < 2 * tw; x++) setPixel(img, x, y, [x, y, 7, 255]);
  return img;
}

/**
 * Pieces of a terrain with a 1 px border: a 2 × 2-tile patch bordered all round, inner corners
 * notched by one pixel, and the outside given (or clear).
 */
function bordered(tw: number, th: number, outside: RGBA = CLEAR) {
  const img = image(2 * tw, 3 * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) setPixel(img, x, y, outside);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const corner = (x === 0 || x === tw - 1) && (y === 0 || y === th - 1);
      setPixel(img, tw + x, y, corner ? EDGE : GRASS);
    }
  }
  for (let y = 0; y < 2 * th; y++) {
    for (let x = 0; x < 2 * tw; x++) {
      const rim = x === 0 || y === 0 || x === 2 * tw - 1 || y === 2 * th - 1;
      setPixel(img, x, th + y, rim ? EDGE : GRASS);
    }
  }
  return img;
}

/** Which piece a blob quarter comes from, written out as a table (quarters TL, TR, BL, BR). */
const BLOB_TABLE: Record<'outer' | 'vEdge' | 'hEdge' | 'inner' | 'fill', [PieceName, PieceName, PieceName, PieceName]> = {
  outer: ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'],
  // the terrain runs on up or down past a border on the left or right
  vEdge: ['bottomLeft', 'bottomRight', 'topLeft', 'topRight'],
  // the terrain runs on sideways past a border at the top or bottom
  hEdge: ['topRight', 'topLeft', 'bottomRight', 'bottomLeft'],
  inner: ['inner', 'inner', 'inner', 'inner'],
  fill: ['bottomRight', 'bottomLeft', 'topRight', 'topLeft'],
};

function quarterType(v: boolean, h: boolean, c: boolean) {
  if (!v && !h) return 'outer';
  if (v && !h) return 'vEdge';
  if (!v && h) return 'hEdge';
  return c ? 'fill' : 'inner';
}

const tileImage = (px: Uint8ClampedArray, w: number, h: number) => ({ width: w, height: h, data: px, colorSpace: 'srgb' }) as unknown as ImageData;

/** A terrain whose tile n is cell n − 1 of the kind's sample sheet. */
function sheetTerrain(kind: TerrainKind, withGround = true): TerrainSet {
  const masks = TERRAIN_SHEETS[kind].masks.filter((m) => m >= 0 && (withGround || kind === 'blob' || m > 0));
  return { name: 'Grass', color: '#46963c', kind, tiles: new Map(masks.map((m, i) => [i + 1, m])) };
}

/** Runs a stroke over a map of cells (by cellKey) and puts its changes into the map. */
function paint(t: TerrainSet, grid: Map<number, number>, cells: [number, number][], o: { erase?: boolean; can?: (c: number, r: number) => boolean } = {}) {
  const s = new TerrainStroke(t, { get: (c, r) => grid.get(cellKey(c, r)) ?? 0, can: o.can ?? (() => true) }, !!o.erase);
  const changed = cells.flatMap(([c, r]) => s.add(c, r));
  for (const [k, v] of s.changes) grid.set(k, v);
  return changed;
}

/** The mask of the terrain tile at a cell (with its flips, for corner sets), or null when it holds none. */
function maskAt(t: TerrainSet, grid: Map<number, number>, c: number, r: number): number | null {
  const v = grid.get(cellKey(c, r)) ?? 0;
  const m = t.tiles.get(v & TILE_INDEX);
  if (m === undefined) return null;
  return t.kind === 'corner' ? flipCorners(m, (v & TILE_FLIP_X) !== 0, (v & TILE_FLIP_Y) !== 0) : m;
}

describe('terrain masks', () => {
  it('has the 47 blob masks: a corner counts only with both sides next to it', () => {
    expect(BLOB_MASKS).toHaveLength(47);
    expect(BLOB_MASKS[0]).toBe(0);
    expect(BLOB_MASKS[46]).toBe(255);
    for (const m of BLOB_MASKS) expect(tidyBlob(m)).toBe(m);
    expect(tidyBlob(NE)).toBe(0);
    expect(tidyBlob(N | NE)).toBe(N);
    expect(tidyBlob(N | E | NE)).toBe(N | E | NE);
    expect(tidyBlob(255 & ~E)).toBe(N | S | W | SW | NW);
    // every mask of the eight neighbours lands on one of the 47
    for (let m = 0; m < 256; m++) expect(BLOB_MASKS).toContain(tidyBlob(m));
  });

  it('has the 16 corner masks', () => {
    expect(CORNER_MASKS).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(CORNER.NE | CORNER.SE | CORNER.SW | CORNER.NW).toBe(15);
  });

  it('lays out each sample sheet with every tile once, joined wherever tiles meet', () => {
    const blob = TERRAIN_SHEETS.blob;
    expect([...blob.masks].filter((m) => m >= 0).sort((a, b) => a - b)).toEqual(BLOB_MASKS);
    const at = (c: number, r: number) => (c >= 0 && r >= 0 && c < blob.columns && r * blob.columns + c < blob.masks.length ? blob.masks[r * blob.columns + c] : -1);
    const rows = Math.ceil(blob.masks.length / blob.columns);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < blob.columns; c++) {
        const m = at(c, r);
        if (m < 0) continue;
        // a side joins only a tile that joins back (never the edge of the sheet or the gap)
        const right = at(c + 1, r);
        expect(!!(m & E), `cell ${c},${r} east`).toBe(right >= 0 && !!(right & W));
        const down = at(c, r + 1);
        expect(!!(m & S), `cell ${c},${r} south`).toBe(down >= 0 && !!(down & N));
        if (c === 0) expect(m & W).toBe(0);
        if (r === 0) expect(m & N).toBe(0);
        // the four tiles around a corner agree on it
        const se = at(c + 1, r + 1);
        if (right >= 0 && down >= 0 && se >= 0) {
          const corners = [!!(m & SE), !!(right & SW), !!(down & NE), !!(se & NW)];
          expect(new Set(corners).size, `corner below right of ${c},${r}`).toBe(1);
        }
      }
    }
    const corner = TERRAIN_SHEETS.corner;
    expect([...corner.masks].sort((a, b) => a - b)).toEqual(CORNER_MASKS);
    expect(corner.masks[corner.masks.length - 1]).toBe(0);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const m = corner.masks[r * 4 + c];
        if (c < 3) {
          const right = corner.masks[r * 4 + c + 1];
          expect(!!(m & CORNER.NE)).toBe(!!(right & CORNER.NW));
          expect(!!(m & CORNER.SE)).toBe(!!(right & CORNER.SW));
        }
        if (r < 3) {
          const down = corner.masks[(r + 1) * 4 + c];
          expect(!!(m & CORNER.SW)).toBe(!!(down & CORNER.NW));
          expect(!!(m & CORNER.SE)).toBe(!!(down & CORNER.NE));
        }
      }
    }
  });
});

describe('putting tiles together from quarters', () => {
  it('splits odd sizes with the middle column and row in the left and top quarters', () => {
    expect(quarterSplit(16, 16)).toEqual({ x: 8, y: 8 });
    expect(quarterSplit(5, 3)).toEqual({ x: 3, y: 2 });
    expect(quarterSplit(2, 7)).toEqual({ x: 1, y: 4 });
  });

  for (const [tw, th] of [
    [4, 4],
    [5, 3],
    [6, 9],
    [2, 2],
  ]) {
    it(`takes each quarter of a blob tile from the right piece, pixel for pixel (${tw} × ${th})`, () => {
      const block = coded(tw, th);
      const { x: a, y: b } = quarterSplit(tw, th);
      for (const mask of BLOB_MASKS) {
        const px = tileImage(blobTile(block, tw, th, mask), tw, th);
        for (let y = 0; y < th; y++) {
          for (let x = 0; x < tw; x++) {
            const right = x >= a;
            const bottom = y >= b;
            const q = (bottom ? 2 : 0) + (right ? 1 : 0);
            const v = !!(mask & (bottom ? S : N));
            const h = !!(mask & (right ? E : W));
            const c = !!(mask & (bottom ? (right ? SE : SW) : right ? NE : NW));
            const [pc, pr] = PIECES[BLOB_TABLE[quarterType(v, h, c)][q]];
            expect(pixel(px, x, y), `mask ${mask} at ${x},${y}`).toEqual([pc * tw + x, pr * th + y, 7, 255]);
          }
        }
      }
    });

    it(`takes each quarter of a corner tile from the opposite quarter of a piece (${tw} × ${th})`, () => {
      const block = coded(tw, th);
      const { x: a, y: b } = quarterSplit(tw, th);
      for (const mask of CORNER_MASKS) {
        const px = tileImage(cornerTile(block, tw, th, mask), tw, th);
        const on = { nw: !!(mask & CORNER.NW), ne: !!(mask & CORNER.NE), sw: !!(mask & CORNER.SW), se: !!(mask & CORNER.SE) };
        for (let y = 0; y < th; y++) {
          for (let x = 0; x < tw; x++) {
            // the tile splits the other way round: its left quarters are tw − a wide
            const right = x >= tw - a;
            const bottom = y >= th - b;
            // the quarter near a corner is the opposite quarter of the blob tile centred on that corner
            const here = bottom ? (right ? on.se : on.sw) : right ? on.ne : on.nw;
            const v = bottom ? (right ? on.ne : on.nw) : right ? on.se : on.sw;
            const h = bottom ? (right ? on.sw : on.se) : right ? on.nw : on.ne;
            const c = bottom ? (right ? on.nw : on.ne) : right ? on.sw : on.se;
            const q = (bottom ? 0 : 2) + (right ? 0 : 1);
            const [pc, pr] = here ? PIECES[BLOB_TABLE[quarterType(v, h, c)][q]] : PIECES.outside;
            const sx = right ? x - (tw - a) : x + a;
            const sy = bottom ? y - (th - b) : y + b;
            expect(pixel(px, x, y), `mask ${mask} at ${x},${y}`).toEqual([pc * tw + sx, pr * th + sy, 7, 255]);
          }
        }
      }
    });
  }

  it('makes a blob tile from the four outer corners, and the full tile from the middle of the patch', () => {
    const block = coded(4, 4);
    const lone = tileImage(blobTile(block, 4, 4, 0), 4, 4);
    expect(pixel(lone, 0, 0)).toEqual([0, 4, 7, 255]);
    expect(pixel(lone, 3, 0)).toEqual([7, 4, 7, 255]);
    expect(pixel(lone, 0, 3)).toEqual([0, 11, 7, 255]);
    expect(pixel(lone, 3, 3)).toEqual([7, 11, 7, 255]);
    // the full tile is the patch's middle, (2..5, 6..9) of the block, half a tile round: each quarter where it was
    const full = tileImage(blobTile(block, 4, 4, 255), 4, 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(pixel(full, x, y)).toEqual([[4, 5, 2, 3][x], [8, 9, 6, 7][y], 7, 255]);
    // and so is the corner set's full tile, all in one piece
    const allIn = tileImage(cornerTile(block, 4, 4, 15), 4, 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(pixel(allIn, x, y)).toEqual([2 + x, 6 + y, 7, 255]);
    // the ground tile is the Outside piece, half a tile round
    const ground = tileImage(cornerTile(block, 4, 4, 0), 4, 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(pixel(ground, x, y)).toEqual([(x + 2) % 4, (y + 2) % 4, 7, 255]);
  });

  for (const kind of ['blob', 'corner'] as const) {
    for (const [tw, th] of [
      [8, 8],
      [5, 7],
      [6, 4],
    ]) {
      it(`leaves no seams where the ${kind} sample sheet's tiles meet (${tw} × ${th})`, () => {
        const made = makeTerrainTiles(bordered(tw, th), tw, th, kind);
        if (typeof made === 'string') throw new Error(made);
        const { columns, rows, cells } = made.sheet;
        const W = columns * tw;
        const sheet = image(W, rows * th);
        cells.forEach((n, i) => {
          if (!n) return;
          const px = tileImage(made.tiles[n - 1], tw, th);
          for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) setPixel(sheet, (i % columns) * tw + x, Math.floor(i / columns) * th + y, pixel(px, x, y) as RGBA);
        });
        // wherever two tiles meet, the pixels on either side match: borders meet borders, grass meets grass
        const tileAt = (c: number, r: number) => (c < columns && r < rows ? cells[r * columns + c] : 0);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < columns; c++) {
            if (!tileAt(c, r)) continue;
            if (tileAt(c + 1, r)) for (let y = r * th; y < (r + 1) * th; y++) expect(pixel(sheet, (c + 1) * tw - 1, y), `column ${(c + 1) * tw}, row ${y}`).toEqual(pixel(sheet, (c + 1) * tw, y));
            if (tileAt(c, r + 1)) for (let x = c * tw; x < (c + 1) * tw; x++) expect(pixel(sheet, x, (r + 1) * th - 1), `row ${(r + 1) * th}, column ${x}`).toEqual(pixel(sheet, x, (r + 1) * th));
          }
        }
        // and only the pieces' colours
        const colours = new Set<string>();
        for (const t of made.tiles) for (let i = 0; i < t.length; i += 4) colours.add(String([...t.subarray(i, i + 4)]));
        for (const c of colours) expect([String(GRASS), String(EDGE), String(CLEAR)]).toContain(c);
      });
    }
  }
});

describe('making a terrain from pieces', () => {
  it('makes 47 tiles for a blob set, laid out as the sample sheet', () => {
    const made = makeTerrainTiles(bordered(6, 6), 6, 6, 'blob');
    if (typeof made === 'string') throw new Error(made);
    expect(made.tiles).toHaveLength(47);
    expect(made.masks).toEqual(TERRAIN_SHEETS.blob.masks.filter((m) => m >= 0));
    expect(made.sheet.columns).toBe(8);
    expect(made.sheet.rows).toBe(6);
    expect(made.sheet.cells.slice(0, 47)).toEqual(Array.from({ length: 47 }, (_, i) => i + 1));
    expect(made.sheet.cells[47]).toBe(0);
    expect(made.color).toBe('#469632');
  });

  it('makes 16 tiles for a corner set, or 15 when nothing is drawn outside', () => {
    const ground = makeTerrainTiles(bordered(6, 6, DIRT), 6, 6, 'corner');
    if (typeof ground === 'string') throw new Error(ground);
    expect(ground.tiles).toHaveLength(16);
    expect(ground.masks[15]).toBe(0);
    expect(ground.sheet.cells).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    const bare = makeTerrainTiles(bordered(6, 6), 6, 6, 'corner');
    if (typeof bare === 'string') throw new Error(bare);
    expect(bare.tiles).toHaveLength(15);
    expect(bare.sheet.cells[15]).toBe(0);
    expect(bare.masks).not.toContain(0);
  });

  it('says what is wrong with the pieces', () => {
    expect(makeTerrainTiles(bordered(6, 6), 1, 6, 'blob')).toMatch(/at least 2 × 2/);
    expect(makeTerrainTiles(bordered(6, 6), 7, 6, 'blob')).toMatch(/14 × 18 px/);
    const noInner = bordered(6, 6);
    for (let y = 0; y < 6; y++) for (let x = 6; x < 12; x++) setPixel(noInner, x, y, CLEAR);
    expect(makeTerrainTiles(noInner, 6, 6, 'blob')).toMatch(/Inner corners piece is empty/);
    // tiny tiles whose outer corners are clear make a clear tile
    const round = bordered(2, 2);
    for (const [x, y] of [
      [0, 2],
      [3, 2],
      [0, 5],
      [3, 5],
    ])
      setPixel(round, x, y, CLEAR);
    expect(makeTerrainTiles(round, 2, 2, 'blob')).toMatch(/come out clear/);
  });
});

describe('the Terrain Brush', () => {
  it('picks blob tiles from the neighbours as a line is painted', () => {
    const t = sheetTerrain('blob');
    const grid = new Map<number, number>();
    paint(t, grid, [[5, 5]]);
    expect(maskAt(t, grid, 5, 5)).toBe(0);
    paint(t, grid, cellLine({ col: 6, row: 5 }, { col: 8, row: 5 }).map((p) => [p.col, p.row]));
    expect([5, 6, 7, 8].map((c) => maskAt(t, grid, c, 5))).toEqual([E, E | W, E | W, W]);
    expect(maskAt(t, grid, 5, 4)).toBeNull();
  });

  it('fills a block, then erasing its middle borders the hole', () => {
    const t = sheetTerrain('blob');
    const grid = new Map<number, number>();
    const block: [number, number][] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) block.push([c, r]);
    paint(t, grid, block);
    expect(maskAt(t, grid, 1, 1)).toBe(255);
    expect(maskAt(t, grid, 0, 0)).toBe(E | SE | S);
    expect(maskAt(t, grid, 1, 0)).toBe(E | SE | S | SW | W);
    const changed = paint(t, grid, [[1, 1]], { erase: true });
    expect(changed[0]).toEqual({ col: 1, row: 1, value: 0 });
    expect(changed).toHaveLength(9);
    expect(grid.get(cellKey(1, 1))).toBe(0);
    expect(maskAt(t, grid, 1, 0)).toBe(E | W);
    expect(maskAt(t, grid, 0, 0)).toBe(E | S);
    expect(maskAt(t, grid, 2, 2)).toBe(N | W);
    // erasing where there is no terrain changes nothing
    expect(paint(t, grid, [[1, 1]], { erase: true })).toEqual([]);
    expect(paint(t, grid, [[9, 9]], { erase: true })).toEqual([]);
  });

  it('joins new terrain to what is there, and leaves other tiles and cells it may not change', () => {
    const t = sheetTerrain('blob');
    const grid = new Map<number, number>([[cellKey(3, 0), 99]]);
    paint(t, grid, [[0, 0]]);
    paint(t, grid, [[1, 0]]);
    expect(maskAt(t, grid, 0, 0)).toBe(E);
    expect(maskAt(t, grid, 1, 0)).toBe(W);
    // a tile that is not the terrain is no neighbour, and painting over it makes it the terrain
    paint(t, grid, [[2, 0]]);
    expect(grid.get(cellKey(3, 0))).toBe(99);
    expect(maskAt(t, grid, 2, 0)).toBe(W);
    // cells it may not change (outside the picture or the selection) keep their tiles but still count
    const before = grid.get(cellKey(2, 0));
    paint(t, grid, [[2, 1]], { can: (c, r) => !(c === 2 && r === 0) });
    expect(grid.get(cellKey(2, 0))).toBe(before);
    expect(maskAt(t, grid, 2, 1)).toBe(N);
    // (its corner below right needs the side below too)
    expect(maskAt(t, grid, 1, 0)).toBe(W | E);
    expect(paint(t, grid, [[5, 5]], { can: () => false })).toEqual([]);
  });

  it('gives the edge of the map a border, as nothing is past it', () => {
    const t = sheetTerrain('blob');
    const grid = new Map<number, number>();
    const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < 4 && r < 4;
    const all: [number, number][] = [];
    for (let r = -1; r < 5; r++) for (let c = -1; c < 5; c++) all.push([c, r]);
    paint(t, grid, all, { can: inside });
    expect(grid.get(cellKey(-1, 0))).toBeUndefined();
    expect(maskAt(t, grid, 0, 0)).toBe(E | SE | S);
    expect(maskAt(t, grid, 3, 3)).toBe(N | NW | W);
    paint(t, grid, [[0, 0]], { erase: true, can: inside });
    expect(grid.get(cellKey(0, 0))).toBe(0);
    expect(maskAt(t, grid, 1, 0)).toBe(E | SE | S);
    expect(maskAt(t, grid, 0, 1)).toBe(E | SE | S);
    expect(maskAt(t, grid, 1, 1)).toBe(255 & ~NW);
  });

  it('paints a corner set on the corners of cells, leading the cells around into it', () => {
    const t = sheetTerrain('corner');
    const grid = new Map<number, number>();
    paint(t, grid, [[2, 2]]);
    expect(maskAt(t, grid, 2, 2)).toBe(15);
    expect(maskAt(t, grid, 2, 1)).toBe(CORNER.SE | CORNER.SW);
    expect(maskAt(t, grid, 3, 1)).toBe(CORNER.SW);
    expect(maskAt(t, grid, 3, 2)).toBe(CORNER.NW | CORNER.SW);
    expect(maskAt(t, grid, 1, 3)).toBe(CORNER.NE);
    expect(maskAt(t, grid, 4, 2)).toBeNull();
    paint(t, grid, [[3, 2]]);
    expect(maskAt(t, grid, 3, 1)).toBe(CORNER.SW | CORNER.SE);
    expect(maskAt(t, grid, 4, 3)).toBe(CORNER.NW);
    // erasing puts the ground tile down where no corner is left, and leads the rest away
    paint(t, grid, [[2, 2]], { erase: true });
    expect(maskAt(t, grid, 2, 2)).toBe(0);
    expect(maskAt(t, grid, 1, 1)).toBe(0);
    expect(maskAt(t, grid, 3, 2)).toBe(CORNER.NE | CORNER.SE);
    expect(maskAt(t, grid, 2, 1)).toBe(0);
  });

  it('erases a corner set to empty cells when it has no ground tile', () => {
    const t = sheetTerrain('corner', false);
    expect(t.tiles.size).toBe(15);
    const grid = new Map<number, number>();
    paint(t, grid, [[0, 0]]);
    paint(t, grid, [[0, 0]], { erase: true });
    for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) expect(grid.get(cellKey(c, r)) ?? 0).toBe(0);
  });

  it('reads flipped corner tiles the way they show', () => {
    expect(flipCorners(CORNER.NE, true, false)).toBe(CORNER.NW);
    expect(flipCorners(CORNER.NE, false, true)).toBe(CORNER.SE);
    expect(flipCorners(CORNER.NE | CORNER.SW, true, true)).toBe(CORNER.SW | CORNER.NE);
    const t = sheetTerrain('corner');
    const tileOf = (m: number) => [...t.tiles].find(([, mm]) => mm === m)![0];
    // a cell showing its terrain in its top right corner, by a tile with it top left flipped
    const grid = new Map<number, number>([[cellKey(0, 0), (tileOf(CORNER.NW) | TILE_FLIP_X) >>> 0]]);
    expect(maskAt(t, grid, 0, 0)).toBe(CORNER.NE);
    paint(t, grid, [[1, 1]]);
    // the corner the flipped tile shows is shared with the painted cell's top left: it stays
    expect(maskAt(t, grid, 0, 0)).toBe(CORNER.SE | CORNER.NE);
    expect(maskAt(t, grid, 1, 0)).toBe(CORNER.SW | CORNER.SE | CORNER.NW);
  });

  it('stands a near tile in for a mask the set has lost', () => {
    const t = sheetTerrain('blob');
    const tiles = new Map(t.tiles);
    for (const [n, m] of tiles) if (m === (E | W)) tiles.delete(n);
    const s = new TerrainStroke({ ...t, tiles }, { get: () => 0, can: () => true }, false);
    const near = tiles.get(s.tileFor(E | W))!;
    expect([E, W, E | W | N, E | W | S]).toContain(near);
  });

  it('finds the cells on a line, with no gaps', () => {
    expect(cellLine({ col: 0, row: 0 }, { col: 3, row: 1 })).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
    ]);
    expect(cellLine({ col: 2, row: 2 }, { col: 2, row: 2 })).toEqual([{ col: 2, row: 2 }]);
  });
});

describe('terrain exports', () => {
  it('gives Godot 4 peering bits for each tile, in the order Godot lists them', () => {
    expect(godotTerrainMode('blob')).toBe(0);
    expect(godotTerrainMode('corner')).toBe(1);
    expect(godotPeeringBits('blob', 255)).toEqual(['right_side', 'bottom_right_corner', 'bottom_side', 'bottom_left_corner', 'left_side', 'top_left_corner', 'top_side', 'top_right_corner']);
    expect(godotPeeringBits('blob', N | E | NE)).toEqual(['right_side', 'top_side', 'top_right_corner']);
    // a corner without both sides next to it is no peering bit
    expect(godotPeeringBits('blob', N | NE)).toEqual(['top_side']);
    expect(godotPeeringBits('blob', S | W | SW)).toEqual(['bottom_side', 'bottom_left_corner', 'left_side']);
    expect(godotPeeringBits('blob', 0)).toEqual([]);
    expect(godotPeeringBits('corner', 15)).toEqual(['bottom_right_corner', 'bottom_left_corner', 'top_left_corner', 'top_right_corner']);
    expect(godotPeeringBits('corner', CORNER.NE)).toEqual(['top_right_corner']);
    expect(godotPeeringBits('corner', CORNER.SW | CORNER.NW)).toEqual(['bottom_left_corner', 'top_left_corner']);
  });

  it('gives Tiled wangids: top, top right, right, bottom right, bottom, bottom left, left, top left', () => {
    expect(tiledWangType('blob')).toBe('mixed');
    expect(tiledWangType('corner')).toBe('corner');
    expect(tiledWangId('blob', 255)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(tiledWangId('blob', N | E | NE)).toEqual([1, 1, 1, 0, 0, 0, 0, 0]);
    expect(tiledWangId('blob', N | E)).toEqual([1, 0, 1, 0, 0, 0, 0, 0]);
    expect(tiledWangId('blob', S | W | SW | NW)).toEqual([0, 0, 0, 0, 1, 1, 1, 0]);
    expect(tiledWangId('blob', 0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(tiledWangId('corner', CORNER.SE | CORNER.SW)).toEqual([0, 0, 0, 1, 0, 1, 0, 0]);
    expect(tiledWangId('corner', CORNER.NE | CORNER.NW)).toEqual([0, 1, 0, 0, 0, 0, 0, 1]);
    expect(tiledWangId('corner', 15)).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
  });

  it('shows a terrain by its full tile', () => {
    expect(terrainIconTile(sheetTerrain('blob'))).toBe(TERRAIN_SHEETS.blob.masks.indexOf(255) + 1);
    expect(terrainIconTile(sheetTerrain('corner'))).toBe(TERRAIN_SHEETS.corner.masks.indexOf(15) + 1);
  });
});

describe('terrains in files and as tiles change', () => {
  it('keeps a terrain through JSON, and checks what a file gives', () => {
    const t = sheetTerrain('corner');
    const back = terrainFromJSON(JSON.parse(JSON.stringify(terrainToJSON(t))), 16);
    expect(back).toEqual(t);
    // tiles past the tileset's end, and masks the kind can't have, are left out
    expect(terrainFromJSON({ kind: 'blob', tiles: [[1, 255], [2, NE], [3, 0], [60, 0], ['x', 1]], name: ' Sand ', color: '#ABCDEF' }, 10)).toEqual({
      name: 'Sand',
      color: '#abcdef',
      kind: 'blob',
      tiles: new Map([
        [1, 255],
        [3, 0],
      ]),
    });
    expect(terrainFromJSON({ kind: 'blob', tiles: [], name: 'x', color: 'red' }, 10)).toBeNull();
    expect(terrainFromJSON({ kind: 'hex', tiles: [[1, 0]] }, 10)).toBeNull();
    expect(terrainFromJSON(null, 10)).toBeNull();
    expect(terrainFromJSON({ kind: 'corner', tiles: [[1, 3]] }, 10)).toEqual({ name: 'Terrain', color: '#4c9a2a', kind: 'corner', tiles: new Map([[1, 3]]) });
  });

  it('renumbers a terrain with its tiles', () => {
    const t: TerrainSet = { name: 'G', color: '#000000', kind: 'blob', tiles: new Map([[2, 0], [3, 255]]) };
    expect(renumberTerrain(t, [0, 0, 1, 2])!.tiles).toEqual(new Map([[1, 0], [2, 255]]));
    expect(renumberTerrain(t, [0, 1, 0, 0])).toBeNull();
  });

  /** A check of a whole 8 × 4 picture of 4 × 4 tiles. */
  function check(img: ImageData): CelCheck {
    return {
      key: SHARED,
      bounds: { x: 0, y: 0, w: img.width, h: img.height },
      full: true,
      read(r: Rect) {
        const out = image(r.w, r.h);
        for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) setPixel(out, i, j, pixel(img, r.x + i, r.y + j) as RGBA);
        return out;
      },
    };
  }

  it("keeps a terrain's tiles in Auto mode when no cell uses them, and renumbers them as others drop out", () => {
    const solid = (c: RGBA) => {
      const px = new Uint8ClampedArray(64);
      for (let i = 0; i < 16; i++) px.set(c, i * 4);
      return px;
    };
    const img = image(8, 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) setPixel(img, x, y, x < 4 ? DIRT : GRASS);
    const grid = new Uint32Array([1, 2]);
    const tm: Tilemap = {
      tileW: 4,
      tileH: 4,
      mode: 'auto',
      ox: 0,
      oy: 0,
      tiles: [solid(DIRT), solid(GRASS), solid(EDGE)],
      maps: new Map([[SHARED, { x: 0, y: 0, w: 2, h: 1, cells: grid }]]),
      terrain: { name: 'G', color: '#000000', kind: 'blob', tiles: new Map([[2, 255], [3, 0]]) },
    };
    // the dirt cell is cleared and the grass cell too: tile 1 drops out, the terrain's tile 2 stays
    const cleared = image(8, 4);
    const r = reconcile(tm, [check(cleared)], null).tilemap;
    expect(r.tiles).toHaveLength(2);
    expect(r.tiles[0]).toEqual(solid(GRASS));
    expect(r.terrain!.tiles).toEqual(new Map([[1, 255], [2, 0]]));
    expect(r.maps.get(SHARED)).toBeUndefined();
    // a tilemap with no terrain gets no terrain key
    const { terrain: _, ...bare } = tm;
    const plain = reconcile(bare, [check(cleared)], null).tilemap;
    expect('terrain' in plain).toBe(false);
    expect(plain.tiles).toHaveLength(1);
    // nothing changed: the same tilemap back
    expect(reconcile(tm, [check(img)], null).tilemap).toBe(tm);
  });
});
