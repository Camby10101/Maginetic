// Bugs found in the 0.7.0 colour ramps bug hunt, kept from coming back.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bakeColorCycle } from '../../src/app/colorcycle';
import { currentRamps, replaceSwatch, setRamps } from '../../src/app/ramps';
import { settings } from '../../src/app/settings';
import { parseHex, toHex, type RGB } from '../../src/core/color';
import { Doc } from '../../src/core/doc';
import { createMask, RasterLayer } from '../../src/core/layer';
import { RampLookup } from '../../src/core/ramp';
import { image, setPixel } from './helpers';

const rgb = (hex: string): RGB => parseHex(hex)!;
const INDIGOS = ['#323353', '#484a77', '#4d65b4', '#4d9be6', '#8fd3ff'];

// the painting tools load UI modules that listen on the window when they load; settings save through window.setTimeout
let paint: typeof import('../../src/tools/paint');
beforeAll(async () => {
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, setTimeout: () => 0 });
  paint = await import('../../src/tools/paint');
});
afterAll(() => vi.unstubAllGlobals());

describe('ramp colours of half see-through pixels', () => {
  const ramps = new RampLookup([{ name: 'Indigos', colors: INDIGOS }]);

  it('are found though the canvas gives their colour back rounded', () => {
    // #4d65b4 at alpha 128 comes back from a canvas as #4e66b3
    expect(ramps.find(rgb('#4e66b3'))).toBeNull();
    expect(ramps.findFaint(rgb('#4e66b3'), 128)).toEqual({ ramp: 0, index: 2 });
    // the fainter the pixel, the further its colour may be off
    expect(ramps.findFaint(rgb('#5168b0'), 128)).toBeNull();
    expect(ramps.findFaint(rgb('#5168b0'), 24)).toEqual({ ramp: 0, index: 2 });
  });

  it('are only found exactly when the pixel is opaque', () => {
    expect(ramps.findFaint(rgb('#4e66b3'), 255)).toBeNull();
    expect(ramps.findFaint(rgb('#4d65b4'), 255)).toEqual({ ramp: 0, index: 2 });
  });

  it('take the nearest ramp colour', () => {
    const close = new RampLookup([{ name: 'Grays', colors: ['#101010', '#131313', '#808080'] }]);
    expect(close.findFaint(rgb('#121212'), 40)).toEqual({ ramp: 0, index: 1 });
  });

  it('step along their ramp with the shading inks', () => {
    const styles = new Map<string, string>();
    const ctx = {
      fillStyle: '',
      fillRect(x: number, y: number) {
        styles.set(`${x},${y}`, this.fillStyle);
      },
    };
    const src = image(4, 1);
    setPixel(src, 0, 0, [0x4e, 0x66, 0xb3, 128]);
    // the dark end, faint: it stays as it is
    setPixel(src, 1, 0, [0x33, 0x34, 0x52, 128]);
    const p = new paint.PixelPlotter(
      ctx as unknown as CanvasRenderingContext2D,
      { size: 1, shape: 'square', pixelPerfect: false, ink: 'darken', shadeRamps: ramps },
      '#000000',
      { width: 4, height: 1 } as Doc,
      () => {},
      { data: src, x: 0, y: 0 },
    );
    p.point(0, 0);
    p.point(1, 0);
    expect(styles.get('0,0')).toBe('#484a77');
    expect(styles.has('1,0')).toBe(false);
  });
});

describe('Replace with Foreground in My Swatches', () => {
  beforeEach(() => {
    settings.ramps = {};
    settings.palette = 'custom';
    settings.swatches = ['#202020', '#606060', '#a0a0a0', '#401010', '#902020', '#e04040'];
  });

  it('keeps each colour once: one already there moves to the replaced place', () => {
    replaceSwatch(1, '#E04040');
    expect(settings.swatches).toEqual(['#202020', '#e04040', '#a0a0a0', '#401010', '#902020']);
    // from before the place, too
    replaceSwatch(4, '#202020');
    expect(settings.swatches).toEqual(['#e04040', '#a0a0a0', '#401010', '#202020']);
  });

  it('puts the colour in the replaced one\'s place in its ramp', () => {
    setRamps('custom', [
      { name: 'Grays', colors: ['#202020', '#606060', '#a0a0a0'] },
      { name: 'Reds', colors: ['#401010', '#902020', '#e04040'] },
    ]);
    replaceSwatch(1, '#e04040');
    expect(currentRamps().map((r) => r.colors)).toEqual([
      ['#202020', '#e04040', '#a0a0a0'],
      ['#401010', '#902020'],
    ]);
  });

  it('replaces with a new colour as before', () => {
    replaceSwatch(2, '#123456');
    expect(settings.swatches).toEqual(['#202020', '#606060', '#123456', '#401010', '#902020', '#e04040']);
  });
});

// ---------- a stand-in for the browser's 2D canvas (straight RGBA, opaque colours only), enough for a document ----------

class FakeImageData {
  readonly data: Uint8ClampedArray;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

class FakeContext {
  fillStyle = '#000000';
  globalCompositeOperation = 'source-over';
  constructor(readonly canvas: FakeCanvas) {}
  private at(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.canvas.width && y < this.canvas.height ? (y * this.canvas.width + x) * 4 : -1;
  }
  private each(x: number, y: number, w: number, h: number, fn: (k: number, i: number, j: number) => void) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = this.at(x + i, y + j);
        if (k >= 0) fn(k, i, j);
      }
    }
  }
  getImageData(x: number, y: number, w: number, h: number) {
    const out = new FakeImageData(w, h);
    this.each(x, y, w, h, (k, i, j) => out.data.set(this.canvas.px.subarray(k, k + 4), (j * w + i) * 4));
    return out;
  }
  putImageData(img: FakeImageData, x: number, y: number) {
    this.each(x, y, img.width, img.height, (k, i, j) => this.canvas.px.set(img.data.subarray((j * img.width + i) * 4, (j * img.width + i) * 4 + 4), k));
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const c = parseHex(this.fillStyle)!;
    this.each(x, y, w, h, (k) => this.canvas.px.set([c.r, c.g, c.b, 255], k));
  }
  clearRect(x: number, y: number, w: number, h: number) {
    this.each(x, y, w, h, (k) => this.canvas.px.fill(0, k, k + 4));
  }
  drawImage(src: FakeCanvas, x: number, y: number) {
    if (arguments.length !== 3) throw new Error('the stand-in canvas draws whole images only');
    this.each(x, y, src.width, src.height, (k, i, j) => {
      const s = (j * src.width + i) * 4;
      if (src.px[s + 3]) this.canvas.px.set(src.px.subarray(s, s + 4), k);
    });
  }
  setTransform() {}
  save() {}
  restore() {}
}

class FakeCanvas {
  private w = 1;
  private h = 1;
  px = new Uint8ClampedArray(4);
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

describe('Color Cycle on a layer with a mask', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: () => new FakeCanvas() });
    vi.stubGlobal('ImageData', FakeImageData);
  });

  /** The loaded frame's row 0 of the layer as the document shows it: a colour, or '' where it is see-through or masked. */
  const shown = (l: RasterLayer, w: number) =>
    Array.from({ length: w }, (_, x) => {
      // outside the mask's canvas reads as see-through, which hides the pixel, as when the frame is drawn
      const m = l.mask!.ctx.getImageData(x - l.x, -l.y, 1, 1).data[3];
      const p = l.ctx.getImageData(x - l.x, -l.y, 1, 1).data;
      return m && p[3] ? toHex({ r: p[0], g: p[1], b: p[2] }) : '';
    });

  it("keeps a replaced frame's mask where it was when the frames' cels differ in size", () => {
    const doc = new Doc('Test', 8, 1);
    const l = new RasterLayer('Art', 8, 1);
    doc.layers.push(l);
    doc.activeId = l.id;
    l.ctx.fillStyle = '#100000';
    l.ctx.fillRect(0, 0, 8, 1);
    doc.addFrame();
    // the second frame's mask hides x 4-5
    l.mask = createMask(8, 1, true);
    l.mask.ctx.clearRect(4, 0, 2, 1);
    doc.gotoFrame(0);
    // on the first frame the art went 2 px off the canvas and back, so its cel starts at x -2
    l.ensureCovers({ x: -2, y: 0, w: 10, h: 1 });
    l.mask = createMask(10, 1, true);

    bakeColorCycle(doc, l, { ramp: ['#100000', '#400000', '#800000'].map(rgb), dir: 'forward', steps: 1, frames: 2, selection: null });
    const B = '#400000';
    expect(doc.withFrame(1, () => shown(l, 8))).toEqual([B, B, B, B, '', '', B, B]);
    doc.history.undo();
    expect(doc.withFrame(1, () => shown(l, 8))).toEqual(['#100000', '#100000', '#100000', '#100000', '', '', '#100000', '#100000']);
  });
});
