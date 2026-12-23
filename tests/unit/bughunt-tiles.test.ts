// Tilemap layers: fixes from the 0.6.0 bug hunt. The tilesync tests run whole documents on a small
// stand-in for the browser's 2D canvas (straight RGBA, opaque colours only), enough for layers,
// history and frames.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../../src/core/doc';
import type { Rect } from '../../src/core/geom';
import { RasterLayer } from '../../src/core/layer';
import { cellKey, cellsBox, emptyTilemap, gridValue, reconcile, renderTile, SHARED, withMode, type CelCheck, type Tilemap } from '../../src/core/tilemap';
import { setTilemap, tilemapInStep } from '../../src/core/tilesync';
import { tileWindow } from '../../src/ui/panels/tileset';
import { image, pixel, setPixel } from './helpers';

type RGBA = [number, number, number, number];
const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 200, 0, 255];

// ---------- a stand-in canvas ----------

class FakeImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(a: Uint8ClampedArray | number, b: number, c?: number) {
    if (typeof a === 'number') {
      this.width = a;
      this.height = b;
      this.data = new Uint8ClampedArray(a * b * 4);
    } else {
      this.data = a;
      this.width = b;
      this.height = c ?? a.length / 4 / b;
    }
  }
}

function parseColor(s: string): RGBA {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(s);
  if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 255];
  const r = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s);
  if (r) return [+r[1], +r[2], +r[3], 255];
  throw new Error(`colour ${s}`);
}

class FakeContext {
  fillStyle = '#000000';
  strokeStyle = '#000000';
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';
  imageSmoothingEnabled = true;
  imageSmoothingQuality = 'low';
  filter = 'none';
  constructor(readonly canvas: FakeCanvas) {}
  private get px() {
    return this.canvas.px;
  }
  getImageData(x: number, y: number, w: number, h: number) {
    const out = new FakeImageData(w, h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const sx = x + i;
        const sy = y + j;
        if (sx < 0 || sy < 0 || sx >= this.canvas.width || sy >= this.canvas.height) continue;
        out.data.set(this.px.subarray((sy * this.canvas.width + sx) * 4, (sy * this.canvas.width + sx) * 4 + 4), (j * w + i) * 4);
      }
    }
    return out;
  }
  createImageData(w: number, h: number) {
    return new FakeImageData(w, h);
  }
  putImageData(img: FakeImageData, dx: number, dy: number, rx = 0, ry = 0, rw = img.width, rh = img.height) {
    for (let j = ry; j < ry + rh; j++) {
      for (let i = rx; i < rx + rw; i++) {
        const x = dx + i;
        const y = dy + j;
        if (x < 0 || y < 0 || x >= this.canvas.width || y >= this.canvas.height || i >= img.width || j >= img.height) continue;
        this.px.set(img.data.subarray((j * img.width + i) * 4, (j * img.width + i) * 4 + 4), (y * this.canvas.width + x) * 4);
      }
    }
  }
  private plot(x: number, y: number, c: ArrayLike<number>) {
    if (x < 0 || y < 0 || x >= this.canvas.width || y >= this.canvas.height || !c[3]) return;
    if (c[3] !== 255) throw new Error('the stand-in canvas draws opaque colours only');
    this.px.set([c[0], c[1], c[2], c[3]], (y * this.canvas.width + x) * 4);
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const c = parseColor(this.fillStyle);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.plot(i, j, c);
  }
  clearRect(x: number, y: number, w: number, h: number) {
    for (let j = Math.max(0, y); j < Math.min(this.canvas.height, y + h); j++) {
      for (let i = Math.max(0, x); i < Math.min(this.canvas.width, x + w); i++) this.px.fill(0, (j * this.canvas.width + i) * 4, (j * this.canvas.width + i) * 4 + 4);
    }
  }
  drawImage(src: FakeCanvas, dx: number, dy: number) {
    if (arguments.length !== 3) throw new Error('the stand-in canvas draws whole images only');
    for (let j = 0; j < src.height; j++) for (let i = 0; i < src.width; i++) this.plot(dx + i, dy + j, src.px.subarray((j * src.width + i) * 4, (j * src.width + i) * 4 + 4));
  }
  setTransform() {}
  save() {}
  restore() {}
}

class FakeCanvas {
  private w = 300;
  private h = 150;
  px = new Uint8ClampedArray(this.w * this.h * 4);
  private ctx = new FakeContext(this);
  get width() {
    return this.w;
  }
  set width(v: number) {
    this.w = v;
    this.px = new Uint8ClampedArray(this.w * this.h * 4);
  }
  get height() {
    return this.h;
  }
  set height(v: number) {
    this.h = v;
    this.px = new Uint8ClampedArray(this.w * this.h * 4);
  }
  getContext() {
    return this.ctx;
  }
}

const g = globalThis as unknown as Record<string, unknown>;
const saved = { document: g.document, ImageData: g.ImageData };
beforeAll(() => {
  g.document = { createElement: () => new FakeCanvas() };
  g.ImageData = FakeImageData;
});
afterAll(() => {
  g.document = saved.document;
  g.ImageData = saved.ImageData;
});

/** Paints a rect on the active layer as one undoable step, as the tools do. */
function paint(doc: Doc, color: string, x: number, y: number, w: number, h: number) {
  const l = doc.activeRaster!;
  const tx = doc.beginPixels(l, 'layer', { x, y, w, h }, 'Paint')!;
  l.ctx.fillStyle = color;
  l.ctx.fillRect(x - l.x, y - l.y, w, h);
  tx.commit();
}

/** The alpha of frame i of layer l at a doc point. */
function alphaAt(doc: Doc, l: RasterLayer, i: number, x: number, y: number): number {
  const f = doc.frames[i];
  const c = f.id === doc.loadedFrameId ? { canvas: l.canvas, x: l.x, y: l.y } : l.cels.get(f.id)!;
  if (x < c.x || y < c.y || x >= c.x + c.canvas.width || y >= c.y + c.canvas.height) return 0;
  return c.canvas.getContext('2d')!.getImageData(x - c.x, y - c.y, 1, 1).data[3];
}

function tilemapDoc(w: number, h: number, tile: number): { doc: Doc; l: RasterLayer } {
  const doc = new Doc('Test', w, h);
  const l = new RasterLayer('Tiles', w, h);
  doc.layers.push(l);
  doc.activeId = l.id;
  l.tilemap = emptyTilemap(tile, tile);
  return { doc, l };
}

// ---------- pure: cells cut by the edge of a cel ----------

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
      for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) setPixel(out, i, j, pixel(img, r.x - x + i, r.y - y + j) as RGBA);
      return out;
    },
  };
}

/** Every cell of the map shows the image's pixels, and is clear where it lies past the image (as tilemapInStep asks). */
function expectWhole(tm: Tilemap, key: string, img: ImageData, x = 0, y = 0) {
  const map = tm.maps.get(key);
  if (!map) return;
  for (let row = map.y; row < map.y + map.h; row++) {
    for (let col = map.x; col < map.x + map.w; col++) {
      const t = renderTile(tm, gridValue(map, col, row));
      for (let j = 0; j < tm.tileH; j++) {
        for (let i = 0; i < tm.tileW; i++) {
          const px = tm.ox + col * tm.tileW + i - x;
          const py = tm.oy + row * tm.tileH + j - y;
          const inside = px >= 0 && py >= 0 && px < img.width && py < img.height;
          const want = inside ? pixel(img, px, py) : [0, 0, 0, 0];
          const got = [...t.subarray((j * tm.tileW + i) * 4, (j * tm.tileW + i) * 4 + 4)];
          expect(got[3] ? got : [0, 0, 0, 0], `cell ${col},${row} at ${i},${j}`).toEqual(want[3] ? want : [0, 0, 0, 0]);
        }
      }
    }
  }
}

describe('bug hunt: tilemap cells cut by the edge of the layer', () => {
  it('gives a cut cell a tile of its own when its old tile has pixels past the edge (a layer moved by part of a tile)', () => {
    const img = image(8, 4, RED);
    let tm = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]).tilemap;
    expect(tm.tiles.length).toBe(1);
    // the layer moved 1 px right: cell 0 now shows 3 red columns and nothing where the layer no longer is
    tm = reconcile(tm, [check(SHARED, img, { x: 1 })]).tilemap;
    expect(gridValue(tm.maps.get(SHARED), 0, 0)).not.toBe(1);
    expect(gridValue(tm.maps.get(SHARED), 1, 0)).toBe(1);
    expectWhole(tm, SHARED, img, 1, 0);
  });

  it('keeps a stamped tile only where the layer holds all of it', () => {
    // cell 1 is cut 2 px in by the layer's right edge
    const img = image(6, 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) setPixel(img, x, y, GREEN);
    let tm = reconcile(emptyTilemap(4, 4), [check(SHARED, img)]).tilemap;
    // tile 1 stamped into the cut cell: only its left half fits in the layer
    for (let y = 0; y < 4; y++) for (let x = 4; x < 6; x++) setPixel(img, x, y, GREEN);
    const hints = new Map([[cellKey(1, 0), 1]]);
    tm = reconcile(tm, [check(SHARED, img, { full: false, area: { x: 4, y: 0, w: 2, h: 4 }, how: 'place', hints })]).tilemap;
    expect(gridValue(tm.maps.get(SHARED), 1, 0)).toBe(2);
    expectWhole(tm, SHARED, img);
  });

  it('finds the box of whole cells over a rect, on a grid that does not start at 0', () => {
    const tm = { ...emptyTilemap(8, 8), ox: 3, oy: -2 };
    expect(cellsBox(tm, { x: 0, y: 0, w: 30, h: 30 })).toEqual({ x: -5, y: -2, w: 40, h: 32 });
    expect(cellsBox(emptyTilemap(16, 16), { x: 0, y: 0, w: 320, h: 180 })).toEqual({ x: 0, y: 0, w: 320, h: 192 });
  });
});

// ---------- documents: Manual mode reaching every use ----------

describe('bug hunt: Manual mode edits reach every use of the tile', () => {
  it('reaches a frame whose cel does not cover the whole cell, and undo and redo follow', () => {
    const { doc, l } = tilemapDoc(32, 32, 8);
    // frame 1: a mark at the top left of cell (1, 1)
    paint(doc, '#d03030', 9, 9, 2, 2);
    // frame 2 starts empty and grows only as far as what is drawn: the same mark in cell (2, 1)
    doc.addFrame(false);
    paint(doc, '#d03030', 17, 9, 2, 2);
    expect(l.tilemap!.tiles.length).toBe(1);
    expect(gridValue(l.tilemap!.maps.get(doc.frames[1].id), 2, 1)).toBe(1);
    expect(l.canvas.width).toBeLessThan(24);
    setTilemap(doc, l, withMode(l.tilemap!, 'manual'), 'Manual Tile Mode');
    doc.gotoFrame(0);
    // a dot at the far corner of tile 1: on frame 2 it falls past the cel's edge
    paint(doc, '#30d030', 14, 14, 1, 1);
    expect(alphaAt(doc, l, 0, 14, 14)).toBe(255);
    expect(alphaAt(doc, l, 1, 22, 14)).toBe(255);
    expect(tilemapInStep(doc, l)).toBe(true);
    doc.history.undo();
    expect(alphaAt(doc, l, 0, 14, 14)).toBe(0);
    expect(alphaAt(doc, l, 1, 22, 14)).toBe(0);
    expect(tilemapInStep(doc, l)).toBe(true);
    doc.history.redo();
    expect(alphaAt(doc, l, 1, 22, 14)).toBe(255);
    expect(tilemapInStep(doc, l)).toBe(true);
  });

  it('reaches a cell cut by the canvas edge, past the edge', () => {
    const { doc, l } = tilemapDoc(30, 30, 8);
    paint(doc, '#2050c0', 0, 0, 2, 2);
    paint(doc, '#2050c0', 24, 24, 2, 2);
    const key = doc.loadedFrameId;
    expect(gridValue(l.tilemap!.maps.get(key), 3, 3)).toBe(1);
    setTilemap(doc, l, withMode(l.tilemap!, 'manual'), 'Manual Tile Mode');
    // a dot at (7, 7) of tile 1: in cell (3, 3) it falls at (31, 31), past the canvas
    paint(doc, '#ffffff', 7, 7, 1, 1);
    expect(alphaAt(doc, l, 0, 31, 31)).toBe(255);
    expect(gridValue(l.tilemap!.maps.get(key), 3, 3)).toBe(1);
    expect(tilemapInStep(doc, l)).toBe(true);
    doc.history.undo();
    expect(alphaAt(doc, l, 0, 31, 31)).toBe(0);
    expect(tilemapInStep(doc, l)).toBe(true);
  });
});

describe('bug hunt: the Tileset panel only makes buttons for the tiles in sight', () => {
  // buttons are 34 px with 3 px between them
  it('works out the columns and the rows in sight, with two more each way', () => {
    // 21 buttons (the empty tile and 20 tiles), 3 columns in 120 px, 100 px high, at the top
    expect(tileWindow(21, 120, 100, 0)).toEqual({ cols: 3, rows: 7, first: 0, last: 5, above: 0, below: 2 * 37 - 3 });
    // scrolled to the end: no space below
    const end = tileWindow(21, 120, 100, 7 * 37 - 3 - 100);
    expect(end.last).toBe(7);
    expect(end.below).toBe(0);
    // too narrow for one column still shows one
    expect(tileWindow(5, 10, 100, 0).cols).toBe(1);
    // a few tiles: all of them
    expect(tileWindow(4, 300, 200, 0)).toMatchObject({ first: 0, last: 1, above: 0, below: 0 });
  });

  it('keeps the grid as tall as every tile would make it, and covers what is in sight, wherever it is scrolled', () => {
    for (const count of [1, 7, 100, 4223, 16385]) {
      for (const width of [34, 120, 250]) {
        const height = 300;
        const all = tileWindow(count, width, height, 0);
        const full = all.rows * 37 - 3;
        for (const top of [0, 37, 500, 1234.5, full - height, full + 50]) {
          const w = tileWindow(count, width, height, top);
          const shown = w.last > w.first ? (w.last - w.first) * 37 - 3 : 0;
          // the space above and below, the rows shown, and the gaps between them
          const parts = [w.above, shown, w.below].filter((x) => x > 0);
          expect(parts.reduce((a, b) => a + b, 0) + 3 * (parts.length - 1)).toBe(full);
          if (top <= full - height) {
            expect(w.first * 37).toBeLessThanOrEqual(Math.max(0, top));
            expect(Math.min(w.last * 37, full)).toBeGreaterThanOrEqual(Math.min(top + height, full));
          }
          // never many more than the rows in sight
          expect(w.last - w.first).toBeLessThanOrEqual(Math.ceil(height / 37) + 5);
        }
      }
    }
  });
});
