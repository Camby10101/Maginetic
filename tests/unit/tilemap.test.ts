import { describe, expect, it } from 'vitest';
import {
  cellKey,
  emptyTilemap,
  gridValue,
  reconcile,
  renderTile,
  scaleTilemap,
  shiftTilemap,
  SHARED,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  tileUses,
  withMode,
  type CelCheck,
  type Tilemap,
} from '../../src/core/tilemap';
import type { Rect } from '../../src/core/geom';
import { FLIP_H, FLIP_V } from '../../src/io/gamedata';
import { tilemapCut } from '../../src/io/tilemaps';
import { image, pixel, setPixel } from './helpers';

type RGBA = [number, number, number, number];
const RED: RGBA = [255, 0, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const GREEN: RGBA = [0, 200, 0, 255];

/** A check reading from an image that sits at (x, y) in the document. */
function check(key: string, img: ImageData, o: Partial<CelCheck> & { x?: number; y?: number } = {}): CelCheck {
  const x = o.x ?? 0;
  const y = o.y ?? 0;
  return {
    key,
    bounds: { x, y, w: img.width, h: img.height },
    full: o.full ?? true,
    area: o.area,
    how: o.how,
    hints: o.hints,
    read(r: Rect) {
      const out = image(r.w, r.h);
      for (let j = 0; j < r.h; j++) {
        for (let i = 0; i < r.w; i++) setPixel(out, i, j, pixel(img, r.x - x + i, r.y - y + j) as RGBA);
      }
      return out;
    },
  };
}

/** Paints the cell (col, row) of a 4x4-tile image with a pattern: a corner pixel marks which way round it is. */
function pattern(img: ImageData, col: number, row: number, c: RGBA, flipX = false) {
  const x0 = col * 4;
  const y0 = row * 4;
  for (let i = 0; i < 4; i++) setPixel(img, x0 + i, y0, c);
  setPixel(img, x0 + (flipX ? 3 : 0), y0 + 1, c);
}

/** Every cell of the map shows exactly the image's pixels (within the image). */
function expectInStep(tm: Tilemap, key: string, img: ImageData, x = 0, y = 0) {
  const g = tm.maps.get(key);
  for (let py = 0; py < img.height; py++) {
    for (let px = 0; px < img.width; px++) {
      const dx = x + px - tm.ox;
      const dy = y + py - tm.oy;
      const col = Math.floor(dx / tm.tileW);
      const row = Math.floor(dy / tm.tileH);
      const v = gridValue(g, col, row);
      const t = renderTile(tm, v);
      const i = ((dy - row * tm.tileH) * tm.tileW + (dx - col * tm.tileW)) * 4;
      const want = pixel(img, px, py);
      const got = [...t.subarray(i, i + 4)];
      if (want[3] === 0) expect(got[3]).toBe(0);
      else expect(got).toEqual(want);
    }
  }
}

/** Draws the cells listed in writes from the tilemap into the image (what the app does after a Manual edit). */
function applyWrites(tm: Tilemap, writes: { key: string; col: number; row: number }[], img: ImageData) {
  for (const w of writes) {
    const t = renderTile(tm, gridValue(tm.maps.get(w.key), w.col, w.row));
    for (let j = 0; j < tm.tileH; j++) {
      for (let i = 0; i < tm.tileW; i++) {
        const x = w.col * tm.tileW + i;
        const y = w.row * tm.tileH + j;
        if (x < img.width && y < img.height) setPixel(img, x, y, [...t.subarray((j * tm.tileW + i) * 4, (j * tm.tileW + i) * 4 + 4)] as RGBA);
      }
    }
  }
}

describe('tilemap: working out tiles from pixels', () => {
  it('reuses identical and mirrored tiles and leaves clear cells empty', () => {
    const img = image(16, 4);
    pattern(img, 0, 0, RED);
    pattern(img, 1, 0, RED);
    pattern(img, 2, 0, RED, true);
    const { tilemap: tm } = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]);
    expect(tm.tiles.length).toBe(1);
    const g = tm.maps.get(SHARED)!;
    expect(gridValue(g, 0, 0)).toBe(1);
    expect(gridValue(g, 1, 0)).toBe(1);
    expect(gridValue(g, 2, 0)).toBe((1 | TILE_FLIP_X) >>> 0);
    expect(gridValue(g, 3, 0)).toBe(0);
    expect(tileUses(tm)[1]).toBe(3);
    expectInStep(tm, SHARED, img);
  });

  it('finds upside-down and turned-around tiles', () => {
    const img = image(8, 4);
    pattern(img, 0, 0, BLUE);
    // the same tile flipped both ways
    const t = image(4, 4);
    pattern(t, 0, 0, BLUE);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) setPixel(img, 4 + 3 - x, 3 - y, pixel(t, x, y) as RGBA);
    const { tilemap: tm } = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]);
    expect(tm.tiles.length).toBe(1);
    expect(gridValue(tm.maps.get(SHARED), 1, 0)).toBe((1 | TILE_FLIP_X | TILE_FLIP_Y) >>> 0);
    expectInStep(tm, SHARED, img);
  });

  it('is a no-op when the pixels still match (same object back)', () => {
    const img = image(8, 8);
    pattern(img, 0, 0, RED);
    pattern(img, 1, 1, GREEN);
    const a = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]).tilemap;
    const b = reconcile(a, [check(SHARED, img)]);
    expect(b.tilemap).toBe(a);
    expect(b.writes).toEqual([]);
  });

  it('handles cells cut by the edge of the layer and a grid that does not start at 0', () => {
    const img = image(6, 6, [9, 9, 9, 255]);
    // the layer sits at (2, 2): cells overlap it partly
    const { tilemap: tm } = reconcile(emptyTilemap(4, 4), [check(SHARED, img, { x: 2, y: 2 })]);
    expectInStep(tm, SHARED, img, 2, 2);
    const g = tm.maps.get(SHARED)!;
    expect([g.x, g.y, g.w, g.h]).toEqual([0, 0, 2, 2]);
    const moved = shiftTilemap(emptyTilemap(4, 4), 2, 2);
    const aligned = reconcile(moved, [check(SHARED, img, { x: 2, y: 2 })]).tilemap;
    // a grid that moved with the layer: two full cells of one colour make one tile, plus edge pieces
    expectInStep(aligned, SHARED, img, 2, 2);
    expect(gridValue(aligned.maps.get(SHARED), 0, 0)).toBe(1);
  });
});

describe('tilemap: Auto mode', () => {
  it('gives an edited cell a new tile when the old one is used elsewhere, and changes it in place when not', () => {
    const img = image(8, 4);
    pattern(img, 0, 0, RED);
    pattern(img, 1, 0, RED);
    let { tilemap: tm } = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]);
    expect(tm.tiles.length).toBe(1);
    // paint over cell 1: tile 1 is still used by cell 0, so cell 1 gets tile 2
    setPixel(img, 5, 2, BLUE);
    tm = reconcile(tm, [check(SHARED, img, { full: false, area: { x: 5, y: 2, w: 1, h: 1 }, how: 'edit' })]).tilemap;
    expect(tm.tiles.length).toBe(2);
    expect(gridValue(tm.maps.get(SHARED), 1, 0)).toBe(2);
    // painting cell 1 again changes tile 2 itself (only cell 1 uses it)
    const before = tm.tiles[1];
    setPixel(img, 6, 3, BLUE);
    tm = reconcile(tm, [check(SHARED, img, { full: false, area: { x: 6, y: 3, w: 1, h: 1 }, how: 'edit' })]).tilemap;
    expect(tm.tiles.length).toBe(2);
    expect(tm.tiles[1]).not.toBe(before);
    expectInStep(tm, SHARED, img);
  });

  it('drops tiles an edit left unused and renumbers the rest', () => {
    const img = image(12, 4);
    pattern(img, 0, 0, RED);
    pattern(img, 1, 0, GREEN);
    pattern(img, 2, 0, BLUE);
    let { tilemap: tm } = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]);
    expect(tm.tiles.length).toBe(3);
    // erase the green cell: tile 2 goes, blue becomes tile 2
    for (let y = 0; y < 4; y++) for (let x = 4; x < 8; x++) setPixel(img, x, y, [0, 0, 0, 0]);
    tm = reconcile(tm, [check(SHARED, img, { full: false, area: { x: 4, y: 0, w: 4, h: 4 }, how: 'edit' })]).tilemap;
    expect(tm.tiles.length).toBe(2);
    expect(gridValue(tm.maps.get(SHARED), 1, 0)).toBe(0);
    expect(gridValue(tm.maps.get(SHARED), 2, 0)).toBe(2);
    expectInStep(tm, SHARED, img);
  });

  it('keeps tiles that were already unused, and drops maps of frames that are gone', () => {
    const a = image(4, 4);
    pattern(a, 0, 0, RED);
    const b = image(4, 4);
    pattern(b, 0, 0, GREEN);
    let { tilemap: tm } = reconcile(emptyTilemap(4, 4), [check('f1', a), check('f2', b)]);
    expect(tm.tiles.length).toBe(2);
    // frame f2 is deleted: its tile drops out (Auto)
    const gone = reconcile(tm, [], new Set(['f1'])).tilemap;
    expect(gone.tiles.length).toBe(1);
    expect(gone.maps.has('f2')).toBe(false);
    // Manual mode keeps the tileset as it is
    const kept = reconcile(withMode(tm, 'manual'), [], new Set(['f1'])).tilemap;
    expect(kept.tiles.length).toBe(2);
    tm = kept;
    expect(tileUses(tm)[2]).toBe(0);
  });
});

describe('tilemap: Manual mode', () => {
  it('carries an edit to every use of the tile, mirrored where the use is flipped', () => {
    const img = image(12, 4);
    pattern(img, 0, 0, RED);
    pattern(img, 1, 0, RED, true);
    pattern(img, 2, 0, RED);
    let { tilemap: tm } = reconcile(emptyTilemap(4, 4, 'manual'), [check(SHARED, img)]);
    expect(tm.tiles.length).toBe(1);
    expect(gridValue(tm.maps.get(SHARED), 1, 0)).toBe((1 | TILE_FLIP_X) >>> 0);
    // paint one pixel near the left of cell 0
    setPixel(img, 1, 3, BLUE);
    const r = reconcile(tm, [check(SHARED, img, { full: false, area: { x: 1, y: 3, w: 1, h: 1 }, how: 'edit' })]);
    tm = r.tilemap;
    expect(tm.tiles.length).toBe(1);
    expect(r.writes.map((w) => w.col).sort()).toEqual([1, 2]);
    applyWrites(tm, r.writes, img);
    // the flipped use shows the change on the other side
    expect(pixel(img, 4 + 2, 3)).toEqual(BLUE);
    expect(pixel(img, 8 + 1, 3)).toEqual(BLUE);
    expectInStep(tm, SHARED, img);
  });

  it('reaches other frames, and leaves an erased cell with its (now clear) tile', () => {
    const a = image(4, 4);
    pattern(a, 0, 0, RED);
    const b = image(8, 4);
    pattern(b, 1, 0, RED);
    let { tilemap: tm } = reconcile(emptyTilemap(4, 4, 'manual'), [check('f1', a), check('f2', b)]);
    expect(tm.tiles.length).toBe(1);
    for (let x = 0; x < 4; x++) setPixel(a, x, 0, [0, 0, 0, 0]);
    setPixel(a, 0, 1, [0, 0, 0, 0]);
    const r = reconcile(tm, [check('f1', a, { full: false, area: { x: 0, y: 0, w: 4, h: 4 }, how: 'edit' })]);
    tm = r.tilemap;
    expect(r.writes).toEqual([{ key: 'f2', col: 1, row: 0 }]);
    expect(gridValue(tm.maps.get('f1'), 0, 0)).toBe(1);
    applyWrites(tm, r.writes, b);
    expect(pixel(b, 4, 0)[3]).toBe(0);
  });

  it('gives new tiles to cells drawn where there was none, and to fresh cells matching a tile being edited', () => {
    const img = image(8, 4);
    pattern(img, 0, 0, RED);
    let { tilemap: tm } = reconcile(emptyTilemap(4, 4, 'manual'), [check(SHARED, img)]);
    // one fill changes cell 0 and draws the old look of tile 1 into the empty cell 1
    const old = image(4, 4);
    pattern(old, 0, 0, RED);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) setPixel(img, 4 + x, y, pixel(old, x, y) as RGBA);
    setPixel(img, 2, 2, GREEN);
    const r = reconcile(tm, [check(SHARED, img, { full: false, area: { x: 0, y: 0, w: 8, h: 4 }, how: 'edit' })]);
    tm = r.tilemap;
    expect(tm.tiles.length).toBe(2);
    expect(r.writes).toEqual([]);
    expectInStep(tm, SHARED, img);
  });
});

describe('tilemap: stamping and scaling', () => {
  it('takes stamped tiles as given, even where a duplicate matches first', () => {
    const img = image(8, 4);
    pattern(img, 0, 0, RED);
    let { tilemap: tm } = reconcile(emptyTilemap(4, 4, 'manual'), [check(SHARED, img)]);
    // a second tile with the same look (Manual tilesets can hold duplicates)
    tm = { ...tm, tiles: [...tm.tiles, tm.tiles[0].slice()] };
    const t = renderTile(tm, 2 | TILE_FLIP_Y);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) setPixel(img, 4 + x, y, [...t.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4)] as RGBA);
    const hints = new Map([[cellKey(1, 0), (2 | TILE_FLIP_Y) >>> 0]]);
    const r = reconcile(tm, [check(SHARED, img, { full: false, area: { x: 4, y: 0, w: 4, h: 4 }, how: 'place', hints })]);
    expect(gridValue(r.tilemap.maps.get(SHARED), 1, 0)).toBe((2 | TILE_FLIP_Y) >>> 0);
    expect(r.writes).toEqual([]);
  });

  it('scales tiles with the image when the tile size stays whole', () => {
    const img = image(8, 4);
    pattern(img, 0, 0, RED);
    pattern(img, 1, 0, GREEN);
    const tm = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]).tilemap;
    const big = scaleTilemap(tm, 2, 2)!;
    expect([big.tileW, big.tileH]).toEqual([8, 8]);
    expect(big.maps).toBe(tm.maps);
    const t = big.tiles[0];
    // pixel (0, 1) of the 4x4 tile became the 2x2 block at (0, 2)
    expect([...t.subarray((2 * 8 + 1) * 4, (2 * 8 + 1) * 4 + 4)]).toEqual(RED);
    expect(scaleTilemap(tm, 1.3, 1.3)).toBeNull();
    expect(scaleTilemap(tm, 1.5, 1.5)!.tileW).toBe(6);
  });
});

describe('tilemap: a tilemap layer as a Tiled map', () => {
  it('keeps the tile numbers and turns flips into Tiled flags, over the whole picture', () => {
    const img = image(12, 4);
    pattern(img, 0, 0, RED);
    pattern(img, 1, 0, RED, true);
    const t = image(4, 4);
    pattern(t, 0, 0, RED);
    // upside down in cell (2, 0)
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) setPixel(img, 8 + x, 3 - y, pixel(t, x, y) as RGBA);
    const tm = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]).tilemap;
    const cut = tilemapCut(tm, SHARED, 14, 5, 'Ground');
    if (typeof cut === 'string') throw new Error(cut);
    // 14 x 5 px is 4 x 2 tiles: the cells past the picture's edge are padded, empty
    expect([cut.columns, cut.rows, cut.tiles]).toEqual([4, 2, 1]);
    expect(cut.layers).toEqual([{ name: 'Ground', cells: [1, (1 | FLIP_H) >>> 0, (1 | FLIP_V) >>> 0, 0, 0, 0, 0, 0] }]);
    expect([cut.mirrored, cut.empty]).toEqual([2, 5]);
    expect([cut.tileset.width, cut.tileset.height]).toEqual([4, 4]);
    expect([...cut.tileset.data.subarray(0, 16)]).toEqual([...tm.tiles[0].subarray(0, 16)]);
  });

  it('follows a grid moved by whole tiles, and refuses one that is not', () => {
    const img = image(8, 4);
    pattern(img, 0, 0, GREEN);
    const tm = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]).tilemap;
    // the picture grew by a tile on the left: cell (0, 0) is now the second column
    const cut = tilemapCut(shiftTilemap(tm, 4, 0), SHARED, 12, 4, 'L');
    if (typeof cut === 'string') throw new Error(cut);
    expect(cut.layers[0].cells).toEqual([0, 1, 0]);
    expect(typeof tilemapCut(shiftTilemap(tm, 2, 0), SHARED, 12, 4, 'L')).toBe('string');
    expect(typeof tilemapCut(emptyTilemap(4, 4), SHARED, 12, 4, 'L')).toBe('string');
  });
});
