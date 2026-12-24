// Polygon, curve and contour: the shape tools drawn with more than one drag (Aseprite's Shift+D, Shift+L and D),
// plus the symmetry copies every shape tool makes.
import { settings, toolOptions } from '../app/settings';
import { scratchCanvas, type Ctx } from '../core/canvas';
import { luma, toHex } from '../core/color';
import type { Doc } from '../core/doc';
import { intersect, snapOut, union, type Point, type Rect } from '../core/geom';
import { RasterLayer } from '../core/layer';
import { bezierPixels, contourOutline, fillOutline, polygonSpans, polylinePixels, type Px, type Span } from '../core/shapes';
import { snapPixelLine } from '../core/snap';
import { mirrorArea, mirrorRect, mirrorTransform, symmetryOrients } from '../core/symmetry';
import type { CanvasView } from '../view/view';
import { BufferTool } from './paint';
import { snapAt } from './snapto';
import type { OptSpec, ToolPointer } from './tool';

// ---------- symmetry for shapes ----------

/**
 * Where a shape tool draws when symmetry is on: a scratch canvas (in document coordinates) whose picture `apply`
 * then copies into the stroke buffer once per symmetry image, turned and flipped about the canvas center. Null when
 * symmetry is off. `apply` takes the shape's whole rect, off the canvas too, and returns the rect of its images.
 */
export function mirrorTarget(doc: Doc): { ctx: Ctx; apply: (dst: Ctx, r: Rect) => Rect } | null {
  const orients = symmetryOrients(settings.symmetry);
  if (orients.length < 2) return null;
  // the scratch canvas covers all that an image can bring onto the canvas: on a canvas that isn't square, the
  // diagonal and quarter-turn images bring a shape hanging over its edge back onto it, as they do a brush stroke
  const area = mirrorArea(settings.symmetry, doc.width, doc.height);
  const src = scratchCanvas('shape-mirror', area.w, area.h);
  src.ctx.clearRect(0, 0, src.canvas.width, src.canvas.height);
  src.ctx.setTransform(1, 0, 0, 1, -area.x, -area.y);
  return {
    ctx: src.ctx,
    apply: (dst, r) => {
      const b = intersect(snapOut(r), area);
      if (!b) return r;
      let out: Rect | null = null;
      dst.save();
      dst.imageSmoothingEnabled = false;
      for (const o of orients) {
        dst.setTransform(...mirrorTransform(o, doc.width, doc.height));
        dst.drawImage(src.canvas, b.x - area.x, b.y - area.y, b.w, b.h, b.x, b.y, b.w, b.h);
        out = union(out, snapOut(mirrorRect(b, o, doc.width, doc.height)));
      }
      dst.restore();
      return out ?? r;
    },
  };
}

// ---------- shared ----------

const fillSpans = (ctx: Ctx, spans: Span[]) => {
  for (const s of spans) ctx.fillRect(s.x0, s.y, s.x1 - s.x0, 1);
};

/** A w × w square on each pixel, like the line tool's hard lines. */
const plotPixels = (ctx: Ctx, pts: Px[], w: number) => {
  const off = Math.floor((w - 1) / 2);
  for (const [x, y] of pts) ctx.fillRect(x - off, y - off, w, w);
};

function boundsOf(pts: Point[], pad: number): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: Math.floor(x0) - pad, y: Math.floor(y0) - pad, w: Math.ceil(x1 - x0) + 2 * pad + 2, h: Math.ceil(y1 - y0) + 2 * pad + 2 };
}

const toPx = (p: Point): Px => [p.x, p.y];

/** A small square handle on the overlay. */
function handle(ctx: CanvasRenderingContext2D, view: CanvasView, p: Point, pixel: boolean, size: number, fill = '#fff') {
  const s = view.toScreen(p.x + (pixel ? 0.5 : 0), p.y + (pixel ? 0.5 : 0));
  const x = Math.round(s.x);
  const y = Math.round(s.y);
  const r = Math.floor(size / 2);
  ctx.fillStyle = fill;
  ctx.strokeStyle = '#000';
  ctx.fillRect(x - r, y - r, size, size);
  ctx.strokeRect(x - r - 0.5, y - r - 0.5, size + 1, size + 1);
}

/** Base for the shape tools that build a shape over several pointer moves before writing it to the layer. */
abstract class MultiShapeTool extends BufferTool {
  readonly group = 'shape';
  brushCursor = false;
  paints = true;
  altPicks = false;
  cursor = 'crosshair';
  /** The part of the stroke buffer drawn last time. */
  private drawn: Rect | null = null;

  protected get pixel(): boolean {
    return !this.opts.antialias;
  }

  /** Whether the shape's points snap to guides and the rest (View › Snap): its corners do, a freehand outline doesn't. */
  protected snaps = true;

  /** A pointer position: whole pixels for pixel shapes. */
  protected at(p: { x: number; y: number }): Point {
    if (this.snaps) p = snapAt(this.doc, this.view.zoom, p);
    return this.pixel ? { x: Math.floor(p.x), y: Math.floor(p.y) } : { x: p.x, y: p.y };
  }

  /** Starts the shape: a new layer if asked for, then the stroke buffer. False when the layer can't take paint. */
  protected start(): boolean {
    const doc = this.doc;
    if (!doc) return false;
    if (this.opts.newLayer && !(doc.editMask && doc.active?.mask)) {
      const l = new RasterLayer(doc.nextLayerName(this.name), doc.width, doc.height);
      doc.addLayer(l, undefined, `New ${this.name} Layer`);
    }
    this.drawn = null;
    return this.begin('paint', this.opts.opacity / 100, luma(this.app.fg) / 255);
  }

  /** Whether the shape's stroke is still the one on the document (an undo or a document switch drops it). */
  protected get alive(): boolean {
    return !!this.live && this.doc?.live === this.live;
  }

  /** Foreground and background as the shape paints them: black on a mask, where the mask value is set apart. */
  protected colors(): { fill: string; stroke: string } {
    const mask = this.tgt?.which === 'mask';
    const fg = mask ? '#000000' : toHex(this.app.fg);
    const bg = mask ? '#000000' : toHex(this.app.bg);
    return { fill: fg, stroke: this.opts.style === 'both' ? bg : fg };
  }

  /** Redraws the shape (and its symmetry images) in the stroke buffer. `draw` returns the rect it painted. */
  protected paint(draw: (ctx: Ctx) => Rect | null) {
    const doc = this.doc;
    const buf = this.buf;
    if (!doc || !buf || !this.alive) return;
    if (this.drawn) buf.ctx.clearRect(this.drawn.x, this.drawn.y, this.drawn.w, this.drawn.h);
    const mirror = mirrorTarget(doc);
    const r = draw(mirror ? mirror.ctx : buf.ctx);
    const b = r ? intersect(mirror ? mirror.apply(buf.ctx, r) : snapOut(r), doc.rect) : null;
    this.touched(union(this.drawn, b));
    this.drawn = b;
    this.view.requestOverlay();
  }

  /** Writes the shape to the layer as one undoable step, or drops it when nothing was drawn. */
  protected finishShape(apply: boolean) {
    const doc = this.doc;
    const layer = this.tgt?.layer;
    if (apply && this.drawn && doc && layer && doc.layers.includes(layer)) this.commit_(this.name, this.icon);
    else if (this.live) this.abort();
    this.drawn = null;
    this.view.requestOverlay();
  }

  keyDown(e: KeyboardEvent): boolean {
    if (e.key === 'Escape' && this.busy) return this.cancel();
    return false;
  }

  deactivate() {
    this.cancel();
  }
}

const STYLE_OPT: OptSpec = {
  type: 'select',
  key: 'style',
  label: 'Style',
  options: [
    { value: 'fill', label: 'Fill' },
    { value: 'stroke', label: 'Outline' },
    { value: 'both', label: 'Fill + outline' },
  ],
  width: 120,
};
const OPACITY_OPT: OptSpec = { type: 'number', key: 'opacity', label: 'Opacity', min: 1, max: 100, unit: '%' };
const AA_OPT: OptSpec = { type: 'check', key: 'antialias', label: 'Anti-alias', tip: 'Turn off for crisp pixel-art shapes' };
const NEW_LAYER_OPT: OptSpec = { type: 'check', key: 'newLayer', label: 'New layer' };

// ---------- polygon ----------

export class PolygonTool extends MultiShapeTool {
  readonly id = 'shape-polygon';
  readonly name = 'Polygon';
  readonly icon = 'shape-polygon';
  hint = 'Click to add corners. Click the first corner, double-click or press Enter to finish. Backspace removes a corner.';
  opts = toolOptions('shape-polygon', { style: 'fill', width: 2, antialias: true, opacity: 100, newLayer: false });
  private pts: Point[] = [];
  /** Where the next corner would go: the pointer, while no button is held. */
  private next: Point | null = null;

  options(): OptSpec[] {
    return [
      STYLE_OPT,
      ...(this.opts.style !== 'fill' ? [{ type: 'number', key: 'width', label: 'Outline', min: 1, max: 500, unit: 'px' } as OptSpec] : []),
      OPACITY_OPT,
      { type: 'sep' },
      AA_OPT,
      NEW_LAYER_OPT,
    ];
  }

  optionChanged() {
    // a change made mid-shape shows straight away
    if (this.busy) this.redraw();
  }

  get busy() {
    return this.pts.length > 0;
  }

  /** The pointer as the next corner: Shift keeps the new side at 45° steps, or clean pixel steps (2:1, 3:1…). */
  private corner(p: ToolPointer, from: Point | undefined): Point {
    const q = this.at(p);
    if (!p.shift || !from) return q;
    const dx = q.x - from.x;
    const dy = q.y - from.y;
    if (this.pixel) {
      const l = snapPixelLine(dx, dy);
      return { x: from.x + l.dx, y: from.y + l.dy };
    }
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return { x: from.x + Math.cos(ang) * len, y: from.y + Math.sin(ang) * len };
  }

  private same(a: Point, b: Point) {
    return this.pixel ? a.x === b.x && a.y === b.y : Math.hypot(a.x - b.x, a.y - b.y) * this.view.zoom < 3;
  }

  down(p: ToolPointer) {
    if (!this.doc) return;
    if (this.pts.length && !this.alive) this.reset();
    if (!this.pts.length) {
      if (!this.start()) return;
      const q = this.at(p);
      // the first press puts down a corner and drags out the first side
      this.pts = [q, { ...q }];
      this.next = null;
      this.redraw();
      return;
    }
    if (this.pts.length >= 3) {
      const first = this.pts[0];
      const f = this.view.toScreen(first.x + (this.pixel ? 0.5 : 0), first.y + (this.pixel ? 0.5 : 0));
      // a click near the first corner closes the shape, and in pixels so does any click on its own pixel, however
      // far zoomed in, where that pixel is wider than the few screen pixels a click is let off by
      if (Math.hypot(f.x - p.sx, f.y - p.sy) < 7 || (this.pixel && this.same(this.at(p), first))) {
        this.finish();
        return;
      }
    }
    const q = this.corner(p, this.pts[this.pts.length - 1]);
    this.next = null;
    // the second click of a double-click lands on the corner just made
    if (!this.same(q, this.pts[this.pts.length - 1])) this.pts.push(q);
    this.redraw();
  }

  move(p: ToolPointer) {
    if (!this.alive || this.pts.length < 2) return;
    // dragging places the newest corner
    this.pts[this.pts.length - 1] = this.corner(p, this.pts[this.pts.length - 2]);
    this.redraw();
  }

  up() {
    const n = this.pts.length;
    // a click without a drag leaves no first side
    if (n >= 2 && this.same(this.pts[n - 1], this.pts[n - 2])) this.pts.pop();
    this.redraw();
  }

  hover(p: ToolPointer) {
    if (!this.pts.length || !this.alive) return;
    this.next = this.corner(p, this.pts[this.pts.length - 1]);
    this.redraw();
  }

  dblclick() {
    if (this.pts.length >= 2) this.finish();
  }

  private redraw() {
    const pts = this.next && !this.pressed ? [...this.pts, this.next] : this.pts;
    if (!pts.length) return;
    this.paint((ctx) => this.drawPolygon(ctx, pts));
  }

  private drawPolygon(ctx: Ctx, pts: Point[]): Rect {
    const { fill, stroke } = this.colors();
    const style = this.opts.style;
    const w = Math.max(1, this.opts.width);
    const closed = pts.length >= 3;
    if (this.pixel) {
      const px = pts.map(toPx);
      if (style !== 'stroke' && closed) {
        ctx.fillStyle = fill;
        fillSpans(ctx, polygonSpans(px));
      }
      if (style !== 'fill' || !closed) {
        ctx.fillStyle = style === 'fill' ? fill : stroke;
        plotPixels(ctx, polylinePixels(px, closed), style === 'fill' ? 1 : Math.round(w));
      }
      return boundsOf(pts, Math.ceil(w) + 1);
    }
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    if (closed) ctx.closePath();
    if (style !== 'stroke' && closed) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (style !== 'fill' || !closed) {
      ctx.strokeStyle = style === 'fill' ? fill : stroke;
      ctx.lineWidth = style === 'fill' ? 1 : w;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    return boundsOf(pts, Math.ceil(w) + 2);
  }

  private finish() {
    const pts = this.pts;
    this.next = null;
    // draw exactly the corners placed, without the pointer's
    if (pts.length >= 2) this.paint((ctx) => this.drawPolygon(ctx, pts));
    this.finishShape(pts.length >= 2);
    this.pts = [];
  }

  private reset() {
    this.pts = [];
    this.next = null;
  }

  commit() {
    if (!this.busy) return false;
    this.finish();
    return true;
  }

  cancel() {
    if (!this.busy) return false;
    this.reset();
    this.finishShape(false);
    return true;
  }

  keyDown(e: KeyboardEvent): boolean {
    if (super.keyDown(e)) return true;
    if (e.key === 'Backspace' && this.busy && !this.pressed) {
      this.pts.pop();
      if (this.pts.length) this.redraw();
      else this.cancel();
      return true;
    }
    return false;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (!this.pts.length) return;
    ctx.save();
    ctx.lineWidth = 1;
    for (const q of this.pts.slice(1)) handle(ctx, view, q, this.pixel, 4);
    // the first corner is where a click closes the shape
    handle(ctx, view, this.pts[0], this.pixel, 6, this.pts.length >= 3 ? '#fff' : '#ccc');
    ctx.restore();
  }
}

// ---------- curve ----------

/** The curve's steps: drag the line, drag to bend it, drag again to shape its second half. */
type CurvePhase = 'idle' | 'line' | 'bend?' | 'bend' | 'end?' | 'end';

export class CurveTool extends MultiShapeTool {
  readonly id = 'shape-curve';
  readonly name = 'Curve';
  readonly icon = 'shape-curve';
  hint = 'Drag a line, then drag to bend it and drag again to shape its second half. Enter applies the curve early, Esc drops it.';
  opts = toolOptions('shape-curve', { width: 1, antialias: true, opacity: 100, newLayer: false });
  private phase: CurvePhase = 'idle';
  private a: Point = { x: 0, y: 0 };
  private b: Point = { x: 0, y: 0 };
  private c1: Point = { x: 0, y: 0 };
  private c2: Point = { x: 0, y: 0 };

  options(): OptSpec[] {
    return [{ type: 'number', key: 'width', label: 'Weight', min: 1, max: 500, unit: 'px' }, OPACITY_OPT, { type: 'sep' }, AA_OPT, NEW_LAYER_OPT];
  }

  optionChanged() {
    if (this.busy) this.redraw();
  }

  get busy() {
    return this.phase !== 'idle' && this.phase !== 'line';
  }

  down(p: ToolPointer) {
    if (!this.doc) return;
    if (this.phase !== 'idle' && !this.alive) this.phase = 'idle';
    const q = this.at(p);
    if (this.phase === 'idle') {
      if (!this.start()) return;
      this.a = q;
      this.b = { ...q };
      this.c1 = { ...q };
      this.c2 = { ...q };
      this.phase = 'line';
    } else if (this.phase === 'bend?') {
      this.c1 = q;
      this.c2 = { ...q };
      this.phase = 'bend';
    } else if (this.phase === 'end?') {
      this.c2 = q;
      this.phase = 'end';
    }
    this.redraw();
  }

  move(p: ToolPointer) {
    if (!this.alive) return;
    let q = this.at(p);
    if (this.phase === 'line') {
      if (p.shift) {
        // Shift: 45° steps, or clean pixel steps (2:1, 3:1…) on pixel curves
        const dx = q.x - this.a.x;
        const dy = q.y - this.a.y;
        if (this.pixel) {
          const l = snapPixelLine(dx, dy);
          q = { x: this.a.x + l.dx, y: this.a.y + l.dy };
        } else {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          q = { x: this.a.x + Math.cos(ang) * len, y: this.a.y + Math.sin(ang) * len };
        }
      }
      this.b = q;
      this.c1 = { ...this.a };
      this.c2 = { ...q };
    } else if (this.phase === 'bend') {
      this.c1 = q;
      this.c2 = { ...q };
    } else if (this.phase === 'end') {
      this.c2 = q;
    } else return;
    this.redraw();
  }

  up() {
    if (this.phase === 'line') {
      // a click without a drag draws nothing
      if (this.a.x === this.b.x && this.a.y === this.b.y) this.cancelCurve();
      else this.phase = 'bend?';
    } else if (this.phase === 'bend') this.phase = 'end?';
    else if (this.phase === 'end') this.finish();
    this.view.requestOverlay();
  }

  private redraw() {
    if (this.phase === 'idle') return;
    this.paint((ctx) => this.drawCurve(ctx));
  }

  private drawCurve(ctx: Ctx): Rect {
    const { fill } = this.colors();
    const w = Math.max(1, this.opts.width);
    const { a, b, c1, c2 } = this;
    if (this.pixel) {
      ctx.fillStyle = fill;
      plotPixels(ctx, bezierPixels(toPx(a), toPx(c1), toPx(c2), toPx(b)), Math.round(w));
    } else {
      ctx.strokeStyle = fill;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, b.x, b.y);
      ctx.stroke();
    }
    // a Bézier stays inside the box of its four points
    return boundsOf([a, b, c1, c2], Math.ceil(w) + 2);
  }

  private finish() {
    this.phase = 'idle';
    this.finishShape(true);
  }

  private cancelCurve() {
    this.phase = 'idle';
    this.finishShape(false);
  }

  commit() {
    if (!this.busy) return false;
    this.finish();
    return true;
  }

  cancel() {
    if (this.phase === 'idle') return false;
    this.cancelCurve();
    return true;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (this.phase === 'idle' || this.phase === 'line') return;
    const px = this.pixel ? 0.5 : 0;
    const at = (p: Point) => view.toScreen(p.x + px, p.y + px);
    ctx.save();
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.beginPath();
    for (const [from, to] of [
      [this.a, this.c1],
      [this.b, this.c2],
    ] as const) {
      const s = at(from);
      const e = at(to);
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(e.x, e.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    handle(ctx, view, this.a, this.pixel, 4);
    handle(ctx, view, this.b, this.pixel, 4);
    handle(ctx, view, this.c1, this.pixel, 5, '#ffd84a');
    handle(ctx, view, this.c2, this.pixel, 5, '#ffd84a');
    ctx.restore();
  }
}

// ---------- contour ----------

export class ContourTool extends MultiShapeTool {
  readonly id = 'shape-contour';
  readonly name = 'Contour';
  readonly icon = 'shape-contour';
  hint = 'Drag around an area to fill it. The outline closes with a straight line when you let go.';
  opts = toolOptions('shape-contour', { antialias: true, opacity: 100, newLayer: false });
  protected snaps = false;
  private pts: Point[] = [];

  options(): OptSpec[] {
    return [OPACITY_OPT, { type: 'sep' }, AA_OPT, NEW_LAYER_OPT];
  }

  down(p: ToolPointer) {
    if (!this.doc || !this.start()) return;
    this.pts = [this.at(p)];
    this.redraw();
  }

  move(p: ToolPointer) {
    if (!this.alive || !this.pts.length) return;
    const q = this.at(p);
    const last = this.pts[this.pts.length - 1];
    if (this.pixel ? q.x === last.x && q.y === last.y : Math.hypot(q.x - last.x, q.y - last.y) * this.view.zoom < 1.5) return;
    this.pts.push(q);
    this.redraw();
  }

  up() {
    if (!this.pts.length) return;
    // a smooth contour needs an area; a pixel one fills at least the pixel clicked
    this.finishShape(this.pixel || this.pts.length >= 3);
    this.pts = [];
  }

  cancel() {
    if (!this.pts.length) return false;
    this.pts = [];
    this.finishShape(false);
    return true;
  }

  keyDown(e: KeyboardEvent): boolean {
    if (e.key === 'Escape' && this.pts.length) {
      this.pressed = false;
      return this.cancel();
    }
    return false;
  }

  private redraw() {
    const pts = this.pts;
    this.paint((ctx) => {
      ctx.fillStyle = this.colors().fill;
      if (this.pixel) fillSpans(ctx, fillOutline(contourOutline(pts.map(toPx))));
      else {
        ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.fill();
      }
      return boundsOf(pts, 2);
    });
  }
}
