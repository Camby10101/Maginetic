// Pixel aspect ratio: reading it from files, the fit and stretched sizes the view uses, stretching pixels for exports,
// setting it on a document as one undo step, and carrying it through Aseprite files.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../../src/core/doc';
import {
  fitZoom,
  isSquare,
  PIXEL_RATIOS,
  ratioLabel,
  readPixelRatio,
  sameRatio,
  SQUARE_PIXELS,
  stretchedSize,
  stretchPixels,
  stretchSlices,
} from '../../src/core/pixelratio';
import { readAseprite, writeAseprite } from '../../src/io/aseprite';

const WIDE = { w: 2, h: 1 };
const HIGH = { w: 1, h: 2 };

describe('readPixelRatio', () => {
  it('keeps whole numbers from 1 to 255, in lowest terms', () => {
    expect(readPixelRatio(2, 1)).toEqual(WIDE);
    expect(readPixelRatio(1, 2)).toEqual(HIGH);
    expect(readPixelRatio(4, 2)).toEqual(WIDE);
    expect(readPixelRatio(255, 3)).toEqual({ w: 85, h: 1 });
  });

  it('reads anything else as square pixels', () => {
    for (const [w, h] of [
      [undefined, undefined],
      [0, 2],
      [2, 0],
      [1.5, 1],
      [256, 1],
      ['2', 1],
      [-2, 1],
      [NaN, 1],
      [3, 3],
    ]) {
      expect(readPixelRatio(w, h)).toBe(SQUARE_PIXELS);
    }
  });
});

describe('ratios', () => {
  it('tells square pixels and matching shapes', () => {
    expect(isSquare(SQUARE_PIXELS)).toBe(true);
    expect(isSquare({ w: 2, h: 2 })).toBe(true);
    expect(isSquare(null)).toBe(true);
    expect(isSquare(WIDE)).toBe(false);
    expect(sameRatio({ w: 4, h: 2 }, WIDE)).toBe(true);
    expect(sameRatio(WIDE, HIGH)).toBe(false);
    expect(ratioLabel(WIDE)).toBe('2:1');
  });

  it('offers square, double-wide and double-high pixels in the menu', () => {
    expect(PIXEL_RATIOS.map((p) => [p.label, ratioLabel(p.ratio)])).toEqual([
      ['Square Pixels (1:1)', '1:1'],
      ['Double-wide Pixels (2:1)', '2:1'],
      ['Double-high Pixels (1:2)', '1:2'],
    ]);
  });
});

describe('fitZoom and stretchedSize', () => {
  it('stretches the size each way by the ratio', () => {
    expect(stretchedSize(32, 16, WIDE)).toEqual({ width: 64, height: 16 });
    expect(stretchedSize(32, 16, HIGH)).toEqual({ width: 32, height: 32 });
  });

  it('fits the stretched picture, at a whole zoom from 1 up', () => {
    // 32 × 32 square in 400 × 300: 9× (288 high)
    expect(fitZoom(32, 32, SQUARE_PIXELS, 400, 300)).toBe(9);
    // double-wide, the width (64 a zoom) decides: 6×
    expect(fitZoom(32, 32, WIDE, 400, 300)).toBe(6);
    // double-high, the height (64 a zoom) decides: 4×
    expect(fitZoom(32, 32, HIGH, 400, 300)).toBe(4);
    // too big: shrinks smoothly
    expect(fitZoom(1000, 100, WIDE, 500, 500)).toBe(0.25);
  });
});

describe('stretchPixels', () => {
  it('repeats each pixel w across and h down, nearest neighbour', () => {
    // 2 × 1: red, green
    const src = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]);
    const wide = stretchPixels(src, 2, 1, WIDE);
    expect([...wide]).toEqual([255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255]);
    const high = stretchPixels(src, 2, 1, HIGH);
    expect([...high]).toEqual([255, 0, 0, 255, 0, 255, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255]);
  });

  it('leaves square pixels as they are', () => {
    const src = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...stretchPixels(src, 1, 2, SQUARE_PIXELS)]).toEqual([...src]);
  });
});

describe('stretchSlices', () => {
  const slices = [
    { name: 'hit', color: '#ff0000', keys: [{ frame: 0, x: 2, y: 3, w: 4, h: 5, center: { x: 1, y: 1, w: 2, h: 3 }, pivot: { x: 2, y: 5 } }, { frame: 2, x: 1, y: 1, w: 2, h: 2 }] },
  ];

  it('stretches boxes, 9-slice middles and pivots across or down', () => {
    expect(stretchSlices(slices, WIDE)).toEqual([
      { name: 'hit', color: '#ff0000', keys: [{ frame: 0, x: 4, y: 3, w: 8, h: 5, center: { x: 2, y: 1, w: 4, h: 3 }, pivot: { x: 4, y: 5 } }, { frame: 2, x: 2, y: 1, w: 4, h: 2 }] },
    ]);
    expect(stretchSlices(slices, HIGH)[0].keys[1]).toEqual({ frame: 2, x: 1, y: 2, w: 2, h: 4 });
    // the document's own slices stay as they were
    expect(slices[0].keys[0].x).toBe(2);
  });

  it('gives square pixels the same list', () => {
    expect(stretchSlices(slices, SQUARE_PIXELS)).toBe(slices);
  });
});

/** A stand-in canvas that draws nothing: setting the ratio never touches pixels. */
class NullContext {
  constructor(readonly canvas: NullCanvas) {}
  getImageData(_x: number, _y: number, w: number, h: number) {
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  }
  putImageData() {}
  fillRect() {}
  clearRect() {}
  drawImage() {}
  setTransform() {}
  save() {}
  restore() {}
}
class NullCanvas {
  width = 300;
  height = 150;
  private ctx = new NullContext(this);
  getContext() {
    return this.ctx;
  }
}
const g = globalThis as unknown as Record<string, unknown>;
const saved = g.document;
beforeAll(() => {
  g.document = { createElement: () => new NullCanvas() };
});
afterAll(() => {
  g.document = saved;
});

describe('Doc.setPixelRatio', () => {
  it('is one undo step that marks the document changed', () => {
    const d = new Doc('Ratio', 8, 8);
    const seen: { w: number; h: number }[] = [];
    d.events.on('pixelRatio', (was) => seen.push(was));
    expect(d.pixelRatio).toEqual(SQUARE_PIXELS);
    expect(d.dirty).toBe(false);
    d.setPixelRatio(WIDE);
    expect(d.pixelRatio).toEqual(WIDE);
    expect(d.dirty).toBe(true);
    expect(d.history.index).toBe(1);
    expect(d.history.entries[0].label).toBe('Pixel Aspect Ratio');
    d.history.undo();
    expect(d.pixelRatio).toEqual(SQUARE_PIXELS);
    expect(d.dirty).toBe(false);
    d.history.redo();
    expect(d.pixelRatio).toEqual(WIDE);
    // each change says what the ratio was before
    expect(seen).toEqual([SQUARE_PIXELS, WIDE, SQUARE_PIXELS]);
  });

  it('does nothing when the pixels already show that shape', () => {
    const d = new Doc('Ratio', 8, 8);
    d.setPixelRatio({ w: 3, h: 3 });
    expect(d.history.index).toBe(0);
    d.setPixelRatio(HIGH);
    d.setPixelRatio({ w: 2, h: 4 });
    expect(d.history.index).toBe(1);
  });
});

describe('Aseprite pixel width and height', () => {
  const input = {
    width: 2,
    height: 1,
    frames: [{ duration: 100 }],
    layers: [{ name: 'L', visible: true, opacity: 255, blend: 0 }],
    cels: [{ layer: 0, frame: 0, x: 0, y: 0, width: 2, height: 1, rgba: new Uint8Array(8).fill(255) }],
    tags: [],
  };

  it('writes and reads them back', () => {
    const bytes = writeAseprite({ ...input, pixelRatio: WIDE });
    expect([bytes[34], bytes[35]]).toEqual([2, 1]);
    expect(readAseprite(bytes).pixelRatio).toEqual(WIDE);
    expect(readAseprite(bytes).warnings).toEqual([]);
  });

  it('writes square pixels when there is no ratio, and reads none back', () => {
    const bytes = writeAseprite(input);
    expect([bytes[34], bytes[35]]).toEqual([1, 1]);
    expect(readAseprite(bytes).pixelRatio).toBeUndefined();
  });
});
