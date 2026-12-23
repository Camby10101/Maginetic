// Bugs found in the 0.7.0 brushes bug hunt, kept from coming back.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { App } from '../../src/app/app';
import { settings } from '../../src/app/settings';
import type { Doc } from '../../src/core/doc';
import type { Rect } from '../../src/core/geom';
import type { ToolPointer } from '../../src/tools/tool';

// the painting tools load UI modules that listen on the window when they load
let paint: typeof import('../../src/tools/paint');
beforeAll(async () => {
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
  paint = await import('../../src/tools/paint');
  // the stroke buffer and the brush's dabs are canvases: here they only take the calls
  vi.stubGlobal('document', { createElement: () => blankCanvas() });
  settings.symmetry = 'off';
});
afterAll(() => vi.unstubAllGlobals());

function blankCanvas() {
  const props: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(props, {
    get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })),
    set: (t, k, v) => {
      t[k] = v;
      return true;
    },
  });
  const canvas = { width: 1, height: 1, getContext: () => ctx };
  props.canvas = canvas;
  return canvas;
}

/** A document that keeps the areas a stroke marks as changed. */
function stubDoc(width: number, height: number) {
  const marked: Rect[] = [];
  const doc = {
    width,
    height,
    rect: { x: 0, y: 0, w: width, h: height },
    selection: { active: false },
    view: { tilePreview: false },
    editMask: false,
    active: { kind: 'raster', alphaLocked: false },
    live: null,
    markPixels: (r: Rect | null) => r && marked.push(r),
    beginPixels: () => null,
  };
  return { doc: doc as unknown as Doc, marked };
}

const at = (x: number, y: number, shift = false): ToolPointer => ({ x, y, sx: 0, sy: 0, pressure: 1, button: 0, shift, alt: false, ctrl: false, pointerType: 'mouse', time: 0 });

describe('brush and soft eraser Shift-click lines', () => {
  it('never start from where a stroke in another document ended', () => {
    const a = stubDoc(64, 64);
    const b = stubDoc(64, 64);
    const app = { doc: a.doc, fg: { r: 0, g: 0, b: 0 }, bg: { r: 255, g: 255, b: 255 }, paintTarget: () => ({ layer: app.doc.active, which: 'layer' }) };
    for (const tool of [new paint.BrushTool(app as unknown as App), new paint.EraserTool(app as unknown as App)]) {
      tool.opts.size = 4;
      app.doc = a.doc;
      tool.down(at(5.5, 5.5));
      tool.move(at(6.5, 6.5));
      tool.up(at(6.5, 6.5));
      // in the same document a Shift-click draws the line from there
      a.marked.length = 0;
      tool.down(at(30.5, 6.5, true));
      tool.up(at(30.5, 6.5, true));
      expect(Math.min(...a.marked.map((r) => r.x)), tool.name).toBeLessThan(10);
      // in another one it is a dab where it was clicked
      app.doc = b.doc;
      b.marked.length = 0;
      tool.down(at(50.5, 50.5, true));
      tool.up(at(50.5, 50.5, true));
      expect(b.marked.length, tool.name).toBeGreaterThan(0);
      expect(Math.min(...b.marked.map((r) => Math.min(r.x, r.y))), tool.name).toBeGreaterThan(40);
    }
  });
});

describe('pixel eraser cursor', () => {
  it('is the size the eraser erases: its tips stop at 128 pixels', () => {
    const app = { doc: null, fg: { r: 0, g: 0, b: 0 }, bg: { r: 255, g: 255, b: 255 } };
    const eraser = new paint.EraserTool(app as unknown as App);
    const before = { ...eraser.opts };
    eraser.opts.size = 200;
    eraser.opts.mode = 'pencil';
    for (const shape of ['square', 'round', 'diamond']) {
      eraser.opts.shape = shape;
      expect(eraser.brushSize(), shape).toBe(128);
      // a shaped tip's outline fills the square the cursor puts it in
      const edges = eraser.brushEdges();
      if (edges) expect(Math.max(...edges.flat()), shape).toBe(eraser.brushSize());
    }
    eraser.opts.mode = 'brush';
    expect(eraser.brushSize()).toBe(200);
    Object.assign(eraser.opts, before);
  });
});
