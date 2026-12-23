// The custom brush as the brush, pencil and eraser stamp it: tinted or in its own colours, turned for each
// symmetry image, with a preview under the pointer.
import { activeBrush, brushOrient } from '../app/brushes';
import { orientPixels, tintPixels, type BrushPixels } from '../core/brushes';
import { createCanvas } from '../core/canvas';
import { toHex, type RGB } from '../core/color';
import type { Rect } from '../core/geom';
import type { CanvasView } from '../view/view';

/** A custom brush ready to stamp: its pixels and canvas in each orientation a symmetry image asks for. */
export class Stamp {
  readonly w: number;
  readonly h: number;
  private pix = new Map<number, BrushPixels>();
  private canvases = new Map<number, HTMLCanvasElement>();

  constructor(private base: BrushPixels) {
    this.w = base.width;
    this.h = base.height;
  }

  /** The stamp's pixels turned or flipped by a symmetry image's orientation. */
  pixels(o = 0): BrushPixels {
    let p = this.pix.get(o);
    if (!p) {
      p = orientPixels(this.base, o);
      this.pix.set(o, p);
    }
    return p;
  }

  canvas(o = 0): HTMLCanvasElement {
    let c = this.canvases.get(o);
    if (!c) {
      const p = this.pixels(o);
      const { canvas, ctx } = createCanvas(p.width, p.height);
      const img = ctx.createImageData(p.width, p.height);
      img.data.set(p.data);
      ctx.putImageData(img, 0, 0);
      c = canvas;
      this.canvases.set(o, c);
    }
    return c;
  }
}

const stamps = new Map<string, Stamp>();

/**
 * The active custom brush as a stamp, or null when the tools use their own tips. `tint` paints every pixel in
 * one colour (black for masks and the eraser, where only the brush's shape counts); null keeps its colours.
 */
export function currentStamp(tint: RGB | null): Stamp | null {
  const b = activeBrush();
  if (!b) return null;
  const o = brushOrient();
  const key = `${b.brush.id}|${o}|${tint ? toHex(tint) : ''}`;
  let s = stamps.get(key);
  if (!s) {
    if (stamps.size > 24) stamps.clear();
    const px = tint ? tintPixels(b.pixels, tint.r, tint.g, tint.b) : b.pixels;
    s = new Stamp(orientPixels(px, o));
    stamps.set(key, s);
  }
  return s;
}

/** The size of the active custom brush as it is turned now, or null. */
export function stampSize(): { w: number; h: number } | null {
  const s = currentStamp({ r: 0, g: 0, b: 0 });
  return s ? { w: s.w, h: s.h } : null;
}

/** Where the brush tool puts a stamp centred on (x, y). */
export function brushStampRect(x: number, y: number, w: number, h: number): Rect {
  return { x: Math.round(x - w / 2), y: Math.round(y - h / 2), w, h };
}

/** Shows the stamp faintly where it would land, under the brush outline. */
export function previewStamp(ctx: CanvasRenderingContext2D, view: CanvasView, stamp: Stamp, r: Rect) {
  const s = view.toScreen(r.x, r.y);
  const z = view.zoom;
  ctx.save();
  ctx.imageSmoothingEnabled = z < 1;
  ctx.globalAlpha = 0.55;
  ctx.drawImage(stamp.canvas(), Math.round(s.x), Math.round(s.y), Math.round(r.w * z), Math.round(r.h * z));
  ctx.restore();
}
